begin;
create table nova_alerts.call_consent (
  user_id uuid primary key references auth.users on delete cascade,
  phone text not null,
  enabled_at timestamptz not null default now()
);
create table nova_alerts.call_attempts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  recipient_id uuid not null references auth.users on delete cascade,
  event_id uuid references nova_alerts.events on delete cascade,
  purpose text not null check (purpose in ('test','owner','contact')),
  attempt integer not null check (attempt between 1 and 2),
  phone_at_reservation text not null,
  dispatch_started_at timestamptz,
  requested_at timestamptz not null default now(),
  provider_id text unique,
  status text not null default 'submitting' check(status in ('submitting','queued','in-progress','completed','busy','no-answer','failed','unknown')),
  outcome text check(outcome in ('reported_safe','help','unresolved','notice_played')),
  updated_at timestamptz not null default now(),
  stream_hash bytea not null,
  stream_started_at timestamptz,
  check ((purpose='test') = (event_id is null)),
  check ((purpose='contact') = (owner_id<>recipient_id))
);
create unique index nova_call_event_once on nova_alerts.call_attempts(event_id,recipient_id,purpose,attempt) where event_id is not null;
create index nova_call_rate on nova_alerts.call_attempts(requested_at);
alter table nova_alerts.call_consent enable row level security;
alter table nova_alerts.call_attempts enable row level security;
revoke all on nova_alerts.call_consent, nova_alerts.call_attempts from public, anon, authenticated;

create function public.nova_call_consent(enable boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if enable is true then
    if not exists(select 1 from auth.users where id=actor and phone_confirmed_at is not null
      and phone ~ '^\+?91[6-9][0-9]{9}$') then raise exception 'Verified Indian mobile number required'; end if;
    insert into nova_alerts.call_consent(user_id,phone)
      select id,ltrim(phone,'+') from auth.users where id=actor
    on conflict(user_id) do update set phone=excluded.phone,enabled_at=now()
      where nova_alerts.call_consent.phone<>excluded.phone;
  elsif enable is false then
    delete from nova_alerts.call_consent where user_id=actor;
  end if;
  return exists(select 1 from nova_alerts.call_consent c join auth.users u on u.id=c.user_id
    where c.user_id=actor and u.phone_confirmed_at is not null and c.phone=ltrim(u.phone,'+'));
end;
$$;
revoke all on function public.nova_call_consent(boolean) from public, anon, authenticated;
grant execute on function public.nova_call_consent(boolean) to authenticated;

create function public.nova_my_calls() returns jsonb
language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(a) order by a.requested_at desc),'[]') from (
    select id,event_id,purpose,attempt,provider_id,status,outcome,requested_at,updated_at
    from nova_alerts.call_attempts where owner_id=auth.uid()
    order by requested_at desc limit 20
  ) a;
$$;
revoke all on function public.nova_my_calls() from public, anon, authenticated;
grant execute on function public.nova_my_calls() to authenticated;

create function public.nova_call_worker(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  job nova_alerts.call_attempts%rowtype;
  candidate record;
  actor uuid;
  capability text;
  number text;
begin
  if action in ('test','next') then
    -- Serialize attempts and enforce a rolling project-wide ceiling before calling the provider.
    perform pg_advisory_xact_lock(77112007);
    if (select count(*) from nova_alerts.call_attempts where requested_at > now()-interval '24 hours') >= 8 then
      return null;
    end if;
    if action='test' then
      actor := (payload->>'userId')::uuid;
      if exists(select 1 from nova_alerts.call_attempts where owner_id=actor and purpose='test'
        and requested_at > now()-interval '24 hours') then return null; end if;
      select phone into number from auth.users where id=actor and phone_confirmed_at is not null and phone ~ '^\+?91[6-9][0-9]{9}$';
      if number is null then return null; end if;
      select actor as owner_id, actor as recipient_id, null::uuid as event_id, 'test' as purpose, 1 as attempt into candidate;
    else
      select e.owner_id, e.owner_id as recipient_id, e.id as event_id,'owner' as purpose,
        coalesce(prev.attempt,0)+1 as attempt into candidate
      from nova_alerts.events e
      join nova_alerts.call_consent consent on consent.user_id=e.owner_id and consent.enabled_at<=e.missed_at
      join auth.users u on u.id=e.owner_id and consent.phone=ltrim(u.phone,'+') and u.phone_confirmed_at is not null and u.phone ~ '^\+?91[6-9][0-9]{9}$'
      left join lateral(select a.attempt,a.status,a.outcome,a.updated_at from nova_alerts.call_attempts a
        where a.event_id=e.id and a.purpose='owner' order by a.attempt desc limit 1) prev on true
      where e.resolved_at is null and e.missed_at>now()-interval '20 minutes' and (payload->'owners') ? e.owner_id::text
        and (prev.attempt is null or (prev.attempt=1 and prev.status in ('no-answer','busy')
          and prev.outcome is null and prev.updated_at<now()-interval '1 minute'))
      order by e.missed_at limit 1 for update of e skip locked;

      if not found then
        select e.owner_id, a.user_id as recipient_id,e.id as event_id,'contact' as purpose,1 as attempt into candidate
        from nova_alerts.events e join nova_alerts.audience a on a.event_id=e.id and a.contact_id is not null
        join nova_alerts.call_consent oc on oc.user_id=e.owner_id and oc.enabled_at<=e.missed_at
        join nova_alerts.call_consent rc on rc.user_id=a.user_id and rc.enabled_at<=e.missed_at
        join nova_alerts.pairings p on p.owner_id=e.owner_id and p.contact_id=a.contact_id and p.recipient_id=a.user_id
        join auth.users ou on ou.id=e.owner_id and ou.phone_confirmed_at is not null and oc.phone=ltrim(ou.phone,'+')
        join auth.users u on u.id=a.user_id and rc.phone=ltrim(u.phone,'+') and u.phone_confirmed_at is not null and u.phone ~ '^\+?91[6-9][0-9]{9}$'
        join lateral(select x.status,x.outcome,x.attempt,x.updated_at from nova_alerts.call_attempts x
          where x.event_id=e.id and x.purpose='owner' order by x.attempt desc limit 1) prev on true
        where e.resolved_at is null and e.missed_at>now()-interval '20 minutes' and (payload->'owners') ? e.owner_id::text
          and exists(select 1 from jsonb_array_elements(e.recipients) r where r->>'id'=a.contact_id and ltrim(r->>'phone','+')=rc.phone)
          and (prev.outcome='help' or (prev.status in ('completed','no-answer','busy','failed','unknown')
            and prev.outcome is distinct from 'reported_safe'
            and (prev.status<>'completed' or prev.updated_at<now()-interval '30 seconds')
            and (prev.attempt=2 or prev.status not in ('no-answer','busy'))))
          and not exists(select 1 from nova_alerts.call_attempts x where x.event_id=e.id and x.recipient_id=a.user_id)
        order by e.missed_at,a.user_id limit 1 for update of e skip locked;
      end if;
      if not found then return null; end if;
      select phone into number from auth.users where id=candidate.recipient_id and phone_confirmed_at is not null
        and phone ~ '^\+?91[6-9][0-9]{9}$';
      if number is null then return null; end if;
    end if;
    capability := gen_random_uuid()::text || gen_random_uuid()::text;
    insert into nova_alerts.call_attempts(owner_id,recipient_id,event_id,purpose,attempt,phone_at_reservation,stream_hash)
    values(candidate.owner_id,candidate.recipient_id,candidate.event_id,candidate.purpose,candidate.attempt,ltrim(number,'+'),sha256(convert_to(capability,'UTF8')))
    returning * into job;
    return jsonb_build_object('id',job.id,'phone','+'||ltrim(number,'+'),'capability',capability);
  elsif action='poll' then
    update nova_alerts.call_attempts set status='unknown',updated_at=now()
    where status in ('submitting','queued','in-progress') and requested_at<now()-interval '3 minutes';
    return coalesce((select jsonb_agg(to_jsonb(a)) from (select id,provider_id from nova_alerts.call_attempts
      where provider_id is not null and status in ('queued','in-progress') order by updated_at limit 8) a),'[]');
  end if;

  select * into job from nova_alerts.call_attempts where id=(payload->>'id')::uuid for update;
  if not found then return null; end if;
  if action='dispatch' then
    if job.status<>'submitting' or job.dispatch_started_at is not null
      or job.requested_at<now()-interval '1 minute'
      or not exists(select 1 from auth.users where id=job.recipient_id and phone_confirmed_at is not null
        and ltrim(phone,'+')=job.phone_at_reservation) then return 'false'::jsonb; end if;
    if job.event_id is not null and not exists(
      select 1 from nova_alerts.events e join nova_alerts.call_consent oc on oc.user_id=e.owner_id
      join auth.users ou on ou.id=oc.user_id and ou.phone_confirmed_at is not null and ltrim(ou.phone,'+')=oc.phone
      join nova_alerts.call_consent rc on rc.user_id=job.recipient_id and rc.phone=job.phone_at_reservation
      where e.id=job.event_id and e.resolved_at is null and oc.enabled_at<=e.missed_at and rc.enabled_at<=e.missed_at
        and (job.purpose='owner' or exists(select 1 from nova_alerts.audience a join nova_alerts.pairings p
          on p.owner_id=e.owner_id and p.recipient_id=a.user_id and p.contact_id=a.contact_id
          where a.event_id=e.id and a.user_id=job.recipient_id))
    ) then return 'false'::jsonb; end if;
    update nova_alerts.call_attempts set dispatch_started_at=now() where id=job.id;
    return 'true'::jsonb;
  elsif action='status' then
    if job.status in ('submitting','queued','in-progress') and payload->>'status' in
      ('queued','in-progress','completed','busy','no-answer','failed','unknown')
      and (job.provider_id is null or job.provider_id=payload->>'providerId') then
      update nova_alerts.call_attempts set status=payload->>'status',
        provider_id=coalesce(job.provider_id,payload->>'providerId'),updated_at=now() where id=job.id;
    end if;
    return 'true'::jsonb;
  elsif action in ('preflight','stream','outcome') then
    if length(coalesce(payload->>'capability',''))<>72
      or job.stream_hash<>sha256(convert_to(payload->>'capability','UTF8'))
      or job.requested_at<now()-interval '3 minutes' then return null; end if;
    if action='preflight' then
      return to_jsonb(job.dispatch_started_at is not null and job.stream_started_at is null and job.status in ('submitting','queued','in-progress'));
    elsif action='stream' then
      if job.stream_started_at is not null or job.provider_id is null or job.provider_id<>payload->>'providerId'
        or job.status not in ('queued','in-progress') then return null; end if;
      if job.event_id is not null and not exists(select 1 from nova_alerts.events where id=job.event_id and resolved_at is null) then return null; end if;
      if job.purpose<>'test' and (not exists(select 1 from nova_alerts.call_consent c join auth.users u on u.id=c.user_id where c.user_id=job.owner_id
        and u.phone_confirmed_at is not null and c.phone=ltrim(u.phone,'+'))
        or not exists(select 1 from nova_alerts.call_consent c join auth.users u on u.id=c.user_id where c.user_id=job.recipient_id
        and u.phone_confirmed_at is not null and c.phone=ltrim(u.phone,'+'))) then return null; end if;
      update nova_alerts.call_attempts set stream_started_at=now() where id=job.id;
      return jsonb_build_object('purpose',job.purpose);
    elsif job.stream_started_at is not null and job.outcome is null
      and payload->>'outcome' in ('reported_safe','help','unresolved','notice_played') then
      update nova_alerts.call_attempts set outcome=payload->>'outcome',updated_at=now() where id=job.id;
      return 'true'::jsonb;
    end if;
    return null;
  end if;
  raise exception 'Unsupported call action';
end;
$$;
revoke all on function public.nova_call_worker(text,jsonb) from public, anon, authenticated;
grant execute on function public.nova_call_worker(text,jsonb) to service_role;
commit;
