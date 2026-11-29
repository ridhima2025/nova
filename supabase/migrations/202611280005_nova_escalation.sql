begin;
create schema if not exists nova_alerts;
revoke all on schema nova_alerts from public, anon, authenticated;

create table nova_alerts.pairings (
  owner_id uuid not null references auth.users on delete cascade,
  contact_id text not null check (length(contact_id) between 1 and 100),
  label text not null check (length(label) between 1 and 80),
  code uuid not null unique default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '24 hours',
  recipient_id uuid references auth.users on delete cascade,
  primary key (owner_id, contact_id),
  check (owner_id <> recipient_id)
);
create table nova_alerts.devices (
  token text primary key check (token ~ '^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$' and length(token) <= 150),
  user_id uuid not null references auth.users on delete cascade,
  updated_at timestamptz not null default now()
);
create table nova_alerts.monitors (
  owner_id uuid not null references auth.users on delete cascade,
  journey_id text not null check (length(journey_id) between 1 and 100),
  creation_slot integer not null check (creation_slot between 1 and 1000),
  revision bigint not null check (revision > 0),
  eta timestamptz not null,
  grace integer not null check (grace between 1 and 120),
  timezone text not null,
  state text not null check (state in ('active','paused','missed','completed','cancelled')),
  title text not null check (length(title) between 1 and 180),
  message text not null check (length(message) <= 500),
  recipients jsonb not null check (jsonb_typeof(recipients) = 'array' and jsonb_array_length(recipients) <= 8),
  verified_phone text,
  point jsonb,
  confirmed_at timestamptz,
  primary key (owner_id, journey_id),
  unique (owner_id, creation_slot)
);
create index nova_alerts_due on nova_alerts.monitors(eta) where state = 'active';
create table nova_alerts.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  journey_id text not null,
  deadline timestamptz not null,
  missed_at timestamptz not null default now(),
  resolved_at timestamptz,
  title text not null,
  message text not null,
  point jsonb,
  verified_phone text,
  recipients jsonb not null,
  sms_status text not null default 'manual_only',
  call_status text not null default 'manual_only',
  foreign key (owner_id, journey_id) references nova_alerts.monitors on delete cascade
);
create unique index nova_alerts_open_event on nova_alerts.events(owner_id, journey_id) where resolved_at is null;
create table nova_alerts.audience (
  event_id uuid not null references nova_alerts.events on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  contact_id text,
  primary key (event_id, user_id)
);
create table nova_alerts.push (
  id bigint generated always as identity primary key,
  event_id uuid not null,
  user_id uuid not null,
  token text not null,
  kind text not null check (kind in ('missed','resolved')),
  state text not null default 'pending' check (state in ('pending','dispatching','ticket','provider_accepted','failed','unknown','cancelled')),
  attempted_at timestamptz,
  provider_id text,
  error_code text,
  foreign key (event_id, user_id) references nova_alerts.audience on delete cascade,
  unique (event_id, token, kind)
);
create table nova_alerts.worker_health (
  singleton boolean primary key default true check (singleton),
  checked_at timestamptz not null
);
alter table nova_alerts.worker_health enable row level security;
create index nova_alerts_push_work on nova_alerts.push(state, attempted_at);
alter table nova_alerts.pairings enable row level security;
alter table nova_alerts.devices enable row level security;
alter table nova_alerts.monitors enable row level security;
alter table nova_alerts.events enable row level security;
alter table nova_alerts.audience enable row level security;
alter table nova_alerts.push enable row level security;

create function nova_alerts.resolve_event(owner uuid, journey text) returns void
language plpgsql security definer set search_path = '' as $$
declare event uuid;
begin
  update nova_alerts.events set resolved_at = now()
  where owner_id = owner and journey_id = journey and resolved_at is null returning id into event;
  if event is null then return; end if;
  update nova_alerts.push set state = 'cancelled' where event_id = event and state = 'pending';
  insert into nova_alerts.push(event_id,user_id,token,kind)
  select p.event_id,p.user_id,p.token,'resolved' from nova_alerts.push p
  where p.event_id = event and p.kind = 'missed' and p.state in ('dispatching','ticket','provider_accepted','unknown')
  on conflict do nothing;
end;
$$;

revoke all on function nova_alerts.resolve_event(uuid,text) from public, anon, authenticated;

create function public.nova_emergency(action text, payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  jid text := payload->>'id';
  target uuid;
  old nova_alerts.monitors%rowtype;
  new_eta timestamptz;
  new_grace integer;
  new_revision bigint;
  new_state text;
  recipients jsonb;
  verified text;
  sample jsonb;
  monitor_slot integer;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if action = 'device' then
    if not exists(select 1 from nova_alerts.devices where user_id = actor and token = payload->>'token')
       and (select count(*) from nova_alerts.devices where user_id = actor) >= 5 then
      raise exception 'Remove an existing device first';
    end if;
    insert into nova_alerts.devices(token,user_id) values(payload->>'token',actor)
    on conflict(token) do update set updated_at = now() where nova_alerts.devices.user_id = actor;
    if not found then raise exception 'Device already paired with another account'; end if;
    return 'true';
  elsif action = 'remove-device' then
    delete from nova_alerts.devices where user_id = actor and token = payload->>'token';
    return 'true';
  elsif action = 'invite' then
    if (select count(*) from nova_alerts.pairings where owner_id = actor) >= 32
       and not exists(select 1 from nova_alerts.pairings where owner_id = actor and contact_id = jid) then
      raise exception 'Pairing limit reached';
    end if;
    insert into nova_alerts.pairings(owner_id,contact_id,label) values(actor,jid,payload->>'label')
    on conflict(owner_id,contact_id) do update set code = gen_random_uuid(), expires_at = now() + interval '24 hours', recipient_id = null, label = excluded.label
    returning code into target;
    return to_jsonb(target);
  elsif action = 'accept' then
    update nova_alerts.pairings set recipient_id = actor
    where code = (payload->>'code')::uuid and expires_at > now() and owner_id <> actor and recipient_id is null;
    if not found then raise exception 'Invitation invalid or expired'; end if;
    return 'true';
  elsif action = 'unpair' then
    delete from nova_alerts.pairings where contact_id = jid
      and (owner_id = actor or (recipient_id = actor and owner_id = (payload->>'owner')::uuid));
    return 'true';
  elsif action = 'settings' then
    select phone into verified from auth.users where id = actor and phone_confirmed_at is not null and phone <> '';
    return jsonb_build_object('verifiedPhone', verified, 'pairs', coalesce((
      select jsonb_agg(jsonb_build_object('id',p.contact_id,'owner',p.owner_id,'label',p.label,'accepted',p.recipient_id is not null))
      from nova_alerts.pairings p where p.owner_id = actor or p.recipient_id = actor
    ),'[]'::jsonb));
  elsif action in ('inbox','detail') then
    if action = 'detail' then target := jid::uuid; end if;
    return coalesce((
      select jsonb_agg(to_jsonb(result)) from (
        select e.id,e.title,e.message,e.point,e.missed_at,e.resolved_at,a.contact_id,
          case when e.owner_id = actor then e.journey_id end as journey_id,
          case when e.owner_id = actor then (select jsonb_object_agg(t.state,t.total) from
            (select p.state,count(*) as total from nova_alerts.push p where p.event_id=e.id and p.kind='missed' group by p.state) t
          ) end as attempts
        from nova_alerts.audience a join nova_alerts.events e on e.id = a.event_id
        where a.user_id = actor and (target is null or e.id = target)
          and (a.contact_id is null or exists(select 1 from nova_alerts.pairings p
            where p.owner_id = e.owner_id and p.contact_id = a.contact_id and p.recipient_id = actor))
        order by e.missed_at desc limit 50
      ) result
    ),'[]'::jsonb);
  elsif action = 'monitors' then
    return coalesce((select jsonb_agg(to_jsonb(m)) from (
      select journey_id,title,eta,state,revision from nova_alerts.monitors
      where owner_id=actor and state in ('active','paused','missed') order by eta limit 20
    ) m),'[]'::jsonb);
  elsif action = 'stop' then
    perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
    update nova_alerts.monitors set state='cancelled',revision=revision+1,point=null
      where owner_id=actor and journey_id=jid and state in ('active','paused','missed');
    if found then perform nova_alerts.resolve_event(actor,jid); end if;
    return 'true';
  elsif action = 'status' then
    return (select jsonb_build_object('revision',revision,'state',state,'confirmedAt',confirmed_at,'workerActive',exists(
      select 1 from nova_alerts.worker_health where checked_at > now()-interval '3 minutes'))
      from nova_alerts.monitors where owner_id = actor and journey_id = jid);
  elsif action <> 'save' then
    raise exception 'Unsupported action';
  end if;

  -- Serialize writes per owner, including the first insert, and lock against deadline processing.
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
  select * into old from nova_alerts.monitors where owner_id = actor and journey_id = jid for update;
  new_revision := (payload->>'revision')::bigint;
  if old.revision >= new_revision then
    return jsonb_build_object('revision',old.revision,'state',old.state);
  end if;
  new_state := payload->>'state';
  new_eta := (payload->>'eta')::timestamptz;
  new_grace := (payload->>'grace')::integer;
  if new_state not in ('active','paused','cancelled','completed') or
     not exists(select 1 from pg_timezone_names where name = payload->>'timezone') then
    raise exception 'Invalid monitoring settings';
  end if;
  if old.state in ('completed','cancelled') then
    return jsonb_build_object('revision',old.revision,'state',old.state);
  end if;
  if new_state = 'active' and (old.revision is null or old.state = 'paused' or old.eta <> new_eta or old.grace <> new_grace)
     and (new_eta <= now() or new_eta > now() + interval '7 days') then
    raise exception 'A new or changed monitoring deadline must be in the next seven days';
  end if;
  if old.revision is null and new_state <> 'active' then return 'null'; end if;
  if old.revision is null and (select count(*) from nova_alerts.monitors where owner_id = actor and state in ('active','paused','missed')) >= 5 then
    raise exception 'Monitoring limit reached';
  end if;
  -- Terminal monitors keep their slots. The unique constraint also protects
  -- against concurrent inserts that cannot see each other's snapshots.
  monitor_slot := old.creation_slot;
  if monitor_slot is null then
    select s.slot into monitor_slot from generate_series(1, 1000) as s(slot)
    where not exists (select 1 from nova_alerts.monitors m where m.owner_id = actor and m.creation_slot = s.slot)
    order by s.slot limit 1;
    if monitor_slot is null then
      raise exception 'Account monitor creation limit reached' using errcode = '54000';
    end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r->>'id','phone',r->>'phone')),'[]'::jsonb) into recipients
    from jsonb_array_elements(payload->'recipients') r
    where length(r->>'id') between 1 and 100 and r->>'phone' ~ '^\+?[0-9]{7,15}$';
  if jsonb_array_length(recipients) > 8 then raise exception 'Use at most eight contacts'; end if;
  select phone into verified from auth.users where id = actor and phone_confirmed_at is not null and phone <> '';
  sample := null;
  if payload->'point'->>'recordedAt' is not null and new_state = 'active'
     and (payload->'point'->>'latitude')::numeric between -90 and 90
     and (payload->'point'->>'longitude')::numeric between -180 and 180
     and (payload->'point'->>'recordedAt')::timestamptz between now() - interval '15 minutes' and now() + interval '1 minute'
     and (old.point is null or (payload->'point'->>'recordedAt')::timestamptz >= (old.point->>'recordedAt')::timestamptz) then
    sample := jsonb_build_object('latitude',(payload->'point'->>'latitude')::numeric,
      'longitude',(payload->'point'->>'longitude')::numeric,'recordedAt',payload->'point'->>'recordedAt');
  end if;
  if old.state = 'missed' then
    if new_state = 'active' and old.eta = new_eta and old.grace = new_grace then new_state := 'missed';
    else perform nova_alerts.resolve_event(actor,jid); end if;
  end if;
  insert into nova_alerts.monitors(owner_id,journey_id,creation_slot,revision,eta,grace,timezone,state,title,message,recipients,verified_phone,point,confirmed_at)
  values(actor,jid,monitor_slot,new_revision,new_eta,new_grace,payload->>'timezone',new_state,payload->>'title',coalesce(payload->>'message',''),
    recipients,verified,case when payload->>'shareLocation' = 'true' then coalesce(sample,old.point) end,case when new_state = 'completed' then now() end)
  on conflict(owner_id,journey_id) do update set revision=excluded.revision,eta=excluded.eta,grace=excluded.grace,
    timezone=excluded.timezone,state=excluded.state,title=excluded.title,message=excluded.message,
    recipients=excluded.recipients,verified_phone=excluded.verified_phone,point=excluded.point,confirmed_at=excluded.confirmed_at;
  return jsonb_build_object('revision',new_revision,'state',new_state);
end;
$$;
revoke all on function public.nova_emergency(text,jsonb) from public, anon, authenticated;
grant execute on function public.nova_emergency(text,jsonb) to authenticated;

create function public.nova_emergency_worker(action text, payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m nova_alerts.monitors%rowtype;
  event uuid;
  token_value text;
  claimed_jobs jsonb;
begin
  if action = 'claim' then
    insert into nova_alerts.worker_health(singleton,checked_at) values(true,now())
      on conflict(singleton) do update set checked_at=excluded.checked_at;
    for m in select * from nova_alerts.monitors
      where state = 'active' and eta + make_interval(mins => grace) <= now()
      order by eta limit 100 for update skip locked
    loop
      update nova_alerts.monitors set state='missed' where owner_id=m.owner_id and journey_id=m.journey_id;
      insert into nova_alerts.events(owner_id,journey_id,deadline,title,message,point,verified_phone,recipients)
        values(m.owner_id,m.journey_id,m.eta+make_interval(mins=>m.grace),m.title,m.message,m.point,
          (select phone from auth.users where id=m.owner_id and phone_confirmed_at is not null and phone <> ''),m.recipients)
        returning id into event;
      insert into nova_alerts.audience(event_id,user_id,contact_id) values(event,m.owner_id,null);
      insert into nova_alerts.audience(event_id,user_id,contact_id)
        select distinct on (p.recipient_id) event,p.recipient_id,p.contact_id from nova_alerts.pairings p
        where p.owner_id=m.owner_id and p.recipient_id is not null
          and exists(select 1 from jsonb_array_elements(m.recipients) r where r->>'id'=p.contact_id)
        order by p.recipient_id,p.contact_id on conflict do nothing;
      insert into nova_alerts.push(event_id,user_id,token,kind)
        select event,a.user_id,d.token,'missed' from nova_alerts.audience a join nova_alerts.devices d on d.user_id=a.user_id
        where a.event_id=event on conflict do nothing;
    end loop;
    update nova_alerts.push set state='unknown',error_code='InterruptedDispatch'
      where state='dispatching' and attempted_at < now()-interval '5 minutes';
    update nova_alerts.push set state='unknown',error_code='ReceiptUnavailable'
      where state='ticket' and attempted_at < now()-interval '24 hours';
    update nova_alerts.push p set state='cancelled' where state='pending' and not exists (
      select 1 from nova_alerts.devices d join nova_alerts.audience a on a.user_id=d.user_id
      join nova_alerts.events e on e.id=a.event_id
      where d.token=p.token and a.event_id=p.event_id and a.user_id=p.user_id
        and (a.contact_id is null or exists(select 1 from nova_alerts.pairings c
          where c.owner_id=e.owner_id and c.contact_id=a.contact_id and c.recipient_id=a.user_id))
    );
    with batch as (select id from nova_alerts.push where state='pending' order by id limit 40 for update skip locked),
    claimed as (update nova_alerts.push p set state='dispatching',attempted_at=now() from batch
      where p.id=batch.id returning p.id,p.token,p.event_id,p.kind)
    select coalesce(jsonb_agg(to_jsonb(claimed)),'[]'::jsonb) into claimed_jobs from claimed;
    return jsonb_build_object('send',claimed_jobs,'receipts',coalesce((
      select jsonb_agg(to_jsonb(r)) from (select id,provider_id from nova_alerts.push where state='ticket'
        and attempted_at<=now()-interval '15 minutes' order by attempted_at limit 300) r
    ),'[]'::jsonb));
  elsif action = 'result' then
    if payload->>'state' not in ('ticket','provider_accepted','failed','unknown') then raise exception 'Invalid result'; end if;
    update nova_alerts.push set state=payload->>'state',provider_id=coalesce(payload->>'providerId',provider_id),
      error_code=left(payload->>'error',80) where id=(payload->>'id')::bigint and state in ('dispatching','ticket')
      returning token into token_value;
    if payload->>'error'='DeviceNotRegistered' and token_value is not null then
      delete from nova_alerts.devices d using nova_alerts.push p
        where p.id=(payload->>'id')::bigint and d.token=token_value and d.user_id=p.user_id and d.updated_at<=p.attempted_at;
    end if;
    return 'true';
  end if;
  raise exception 'Unsupported action';
end;
$$;
revoke all on function public.nova_emergency_worker(text,jsonb) from public, anon, authenticated;
grant execute on function public.nova_emergency_worker(text,jsonb) to service_role;
commit;
