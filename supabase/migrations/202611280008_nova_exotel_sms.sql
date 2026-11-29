create table nova_alerts.sms_consent (
  user_id uuid primary key references auth.users on delete cascade,
  phone text not null check (phone ~ '^91[6-9][0-9]{9}$'),
  enabled_at timestamptz not null default now()
);
create table nova_alerts.sms_attempts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references nova_alerts.events on delete cascade,
  recipient_id uuid not null references auth.users on delete cascade,
  phone text not null check (phone ~ '^91[6-9][0-9]{9}$'),
  attempt integer not null check (attempt between 1 and 2),
  callback_hash bytea not null,
  dispatched_at timestamptz,
  provider_id text unique,
  status text not null default 'submitting'
    check (status in ('submitting','accepted','delivered','failed','rate_limited','unknown')),
  detail text,
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id,recipient_id,attempt)
);
alter table nova_alerts.sms_consent enable row level security;
alter table nova_alerts.sms_attempts enable row level security;
revoke all on nova_alerts.sms_consent,nova_alerts.sms_attempts from public,anon,authenticated;

create function public.nova_sms_consent(enable boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
declare number text;
begin
  if actor is null then raise exception 'Sign in required'; end if;
  if enable is false then
    delete from nova_alerts.sms_consent where user_id=actor;
    return false;
  end if;
  select ltrim(phone,'+') into number from auth.users
    where id=actor and phone_confirmed_at is not null and phone ~ '^\+?91[6-9][0-9]{9}$';
  if enable is true then
    if number is null then raise exception 'Verify an Indian mobile number first'; end if;
    insert into nova_alerts.sms_consent(user_id,phone) values(actor,number)
    on conflict(user_id) do update set phone=excluded.phone,enabled_at=now()
      where nova_alerts.sms_consent.phone<>excluded.phone;
  end if;
  return exists(select 1 from nova_alerts.sms_consent where user_id=actor and phone=number);
end;
$$;
revoke all on function public.nova_sms_consent(boolean) from public,anon,authenticated;
grant execute on function public.nova_sms_consent(boolean) to authenticated;

create function public.nova_my_sms() returns jsonb
language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from (
    select s.id,s.event_id,s.attempt,s.status,s.detail,s.requested_at,s.updated_at
    from nova_alerts.sms_attempts s join nova_alerts.events e on e.id=s.event_id
    where auth.uid() in (e.owner_id,s.recipient_id)
    order by s.requested_at desc limit 30
  ) a;
$$;
revoke all on function public.nova_my_sms() from public,anon,authenticated;
grant execute on function public.nova_my_sms() to authenticated;

create function public.nova_sms_worker(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job nova_alerts.sms_attempts%rowtype;
declare candidate record;
declare capability text;
begin
  if action='claim' then
    perform pg_advisory_xact_lock(77112008);
    update nova_alerts.sms_attempts set status='unknown',updated_at=now()
      where status='submitting' and requested_at<now()-interval '2 minutes';
    if (select count(*) from nova_alerts.sms_attempts where requested_at>now()-interval '24 hours')>=8 then
      return null;
    end if;
    select e.id as event_id,a.user_id as recipient_id,rc.phone,coalesce(prev.attempt,0)+1 as attempt into candidate
    from nova_alerts.events e
    join nova_alerts.audience a on a.event_id=e.id and a.contact_id is not null
    join nova_alerts.pairings p on p.owner_id=e.owner_id and p.contact_id=a.contact_id and p.recipient_id=a.user_id
    join nova_alerts.sms_consent oc on oc.user_id=e.owner_id and oc.enabled_at<=e.missed_at
    join nova_alerts.sms_consent rc on rc.user_id=a.user_id and rc.enabled_at<=e.missed_at
    join auth.users ou on ou.id=e.owner_id and ou.phone_confirmed_at is not null and ltrim(ou.phone,'+')=oc.phone
    join auth.users ru on ru.id=a.user_id and ru.phone_confirmed_at is not null and ltrim(ru.phone,'+')=rc.phone
    join lateral (
      select x.attempt,x.status,x.outcome,x.updated_at from nova_alerts.call_attempts x
      where x.event_id=e.id and x.purpose='owner' order by x.attempt desc limit 1
    ) owner_call on true
    left join lateral (
      select x.attempt,x.status,x.updated_at from nova_alerts.sms_attempts x
      where x.event_id=e.id and x.recipient_id=a.user_id order by x.attempt desc limit 1
    ) prev on true
    where e.resolved_at is null and e.missed_at>now()-interval '20 minutes'
      and (payload->'owners') ? e.owner_id::text
      and exists(select 1 from jsonb_array_elements(e.recipients) r where r->>'id'=a.contact_id and ltrim(r->>'phone','+')=rc.phone)
      and not exists(select 1 from nova_alerts.call_attempts x where x.event_id=e.id and x.purpose='owner' and x.outcome='reported_safe')
      and (owner_call.outcome='help' or (owner_call.status in ('completed','no-answer','busy','failed','unknown')
        and (owner_call.attempt=2 or owner_call.status not in ('no-answer','busy'))
        and (owner_call.status<>'completed' or owner_call.updated_at<now()-interval '30 seconds')))
      and (prev.attempt is null or (prev.attempt=1 and prev.status='rate_limited' and prev.updated_at<now()-interval '1 minute'))
    order by e.missed_at,a.user_id limit 1 for update of e skip locked;
    if not found then return null; end if;
    capability := gen_random_uuid()::text || gen_random_uuid()::text;
    insert into nova_alerts.sms_attempts(event_id,recipient_id,phone,attempt,callback_hash)
      values(candidate.event_id,candidate.recipient_id,candidate.phone,candidate.attempt,sha256(convert_to(capability,'UTF8')))
      returning * into job;
    return jsonb_build_object('id',job.id,'phone','+'||job.phone,'capability',capability);
  elsif action='poll' then
    update nova_alerts.sms_attempts set status='unknown',detail='delivery-unconfirmed',updated_at=now()
      where status='accepted' and requested_at<=now()-interval '48 hours';
    return coalesce((select jsonb_agg(to_jsonb(x)) from (
      select id,provider_id,'+'||phone as phone from nova_alerts.sms_attempts
      where status='accepted' and requested_at>now()-interval '48 hours' order by updated_at limit 8
    ) x),'[]');
  end if;

  select * into job from nova_alerts.sms_attempts where id=(payload->>'id')::uuid for update;
  if not found then return null; end if;
  if action='dispatch' then
    if job.status<>'submitting' or job.dispatched_at is not null or job.requested_at<now()-interval '1 minute' then
      return 'false'::jsonb;
    end if;
    if not exists(
      select 1 from nova_alerts.events e
      join nova_alerts.audience a on a.event_id=e.id and a.user_id=job.recipient_id and a.contact_id is not null
      join nova_alerts.pairings p on p.owner_id=e.owner_id and p.contact_id=a.contact_id and p.recipient_id=a.user_id
      join nova_alerts.sms_consent oc on oc.user_id=e.owner_id and oc.enabled_at<=e.missed_at
      join nova_alerts.sms_consent rc on rc.user_id=a.user_id and rc.enabled_at<=e.missed_at and rc.phone=job.phone
      join auth.users ou on ou.id=e.owner_id and ou.phone_confirmed_at is not null and ltrim(ou.phone,'+')=oc.phone
      join auth.users ru on ru.id=a.user_id and ru.phone_confirmed_at is not null and ltrim(ru.phone,'+')=rc.phone
      where e.id=job.event_id and e.resolved_at is null
        and not exists(select 1 from nova_alerts.call_attempts x where x.event_id=e.id and x.purpose='owner' and x.outcome='reported_safe')
    ) then
      update nova_alerts.sms_attempts set status='failed',detail='consent-or-alert-changed',updated_at=now() where id=job.id;
      return 'false'::jsonb;
    end if;
    update nova_alerts.sms_attempts set dispatched_at=now() where id=job.id;
    return 'true'::jsonb;
  elsif action='callback' then
    if job.provider_id is null or job.provider_id is distinct from payload->>'providerId'
      or job.status<>'accepted' or job.requested_at<now()-interval '48 hours'
      or length(coalesce(payload->>'capability',''))<>72
      or job.callback_hash<>sha256(convert_to(payload->>'capability','UTF8')) then return null; end if;
    return jsonb_build_object('id',job.id,'provider_id',job.provider_id,'phone','+'||job.phone);
  elsif action='result' then
    if payload->>'status' not in ('accepted','delivered','failed','rate_limited','unknown')
      or (payload->>'providerId' is not null and payload->>'providerId' !~ '^[A-Za-z0-9_-]{1,100}$') then return null; end if;
    if (job.status='submitting' and job.dispatched_at is not null and payload->>'status' in ('accepted','failed','rate_limited','unknown')
        and (payload->>'status'<>'accepted' or payload->>'providerId' is not null))
      or (job.status='accepted' and job.provider_id=payload->>'providerId' and payload->>'status' in ('accepted','delivered','failed')) then
      update nova_alerts.sms_attempts set status=payload->>'status',
        provider_id=coalesce(job.provider_id,payload->>'providerId'),
        detail=left(regexp_replace(coalesce(payload->>'detail',''),'[^A-Za-z0-9_ -]','','g'),64),updated_at=now()
        where id=job.id;
    end if;
    return 'true'::jsonb;
  end if;
  return null;
end;
$$;
revoke all on function public.nova_sms_worker(text,jsonb) from public,anon,authenticated;
grant execute on function public.nova_sms_worker(text,jsonb) to service_role;

-- Recheck pairing and phone-bound consent during an already connected contact call.
create function public.nova_contact_call_allowed(attempt_id uuid) returns boolean
language sql security definer set search_path='' as $$
  select exists (
    select 1 from nova_alerts.call_attempts c
    join nova_alerts.events e on e.id=c.event_id and e.resolved_at is null
    join nova_alerts.audience a on a.event_id=e.id and a.user_id=c.recipient_id
    join nova_alerts.pairings p on p.owner_id=e.owner_id and p.contact_id=a.contact_id and p.recipient_id=a.user_id
    join nova_alerts.call_consent oc on oc.user_id=e.owner_id and oc.enabled_at<=e.missed_at
    join nova_alerts.call_consent rc on rc.user_id=c.recipient_id and rc.enabled_at<=e.missed_at and rc.phone=c.phone_at_reservation
    join auth.users ou on ou.id=e.owner_id and ou.phone_confirmed_at is not null and ltrim(ou.phone,'+')=oc.phone
    join auth.users ru on ru.id=c.recipient_id and ru.phone_confirmed_at is not null and ltrim(ru.phone,'+')=rc.phone
    where c.id=attempt_id and c.purpose='contact' and c.stream_started_at is not null
      and not exists(select 1 from nova_alerts.call_attempts x where x.event_id=e.id and x.purpose='owner' and x.outcome='reported_safe')
  );
$$;
revoke all on function public.nova_contact_call_allowed(uuid) from public,anon,authenticated;
grant execute on function public.nova_contact_call_allowed(uuid) to service_role;
