begin;
-- Demo cap is deliberately project-wide and never resets automatically.
create table nova_alerts.voice_budget (
  channel text primary key check (channel in ('speech','recognition')),
  used integer not null check (used >= 0)
);
alter table nova_alerts.voice_budget enable row level security;
create function public.nova_claim_voice(channel text, units integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  cap integer := case channel when 'speech' then 2500 when 'recognition' then 90 end;
begin
  if cap is null or units is null or units <= 0 or units > cap then return false; end if;
  insert into nova_alerts.voice_budget as budget(channel,used) values(channel,units)
  on conflict on constraint voice_budget_pkey do update set used = budget.used + excluded.used
    where budget.used + excluded.used <= cap;
  return found;
end;
$$;
revoke all on function public.nova_claim_voice(text,integer) from public, anon, authenticated;
grant execute on function public.nova_claim_voice(text,integer) to service_role;

create table nova_alerts.voice_checks (
  event_id uuid not null references nova_alerts.events on delete cascade,
  turn_id uuid not null,
  entry_slot integer not null check (entry_slot between 1 and 12),
  outcome text not null check(outcome in ('safe_candidate','safe_confirmed','needs_help','unverified')),
  checked_at timestamptz not null default now(),
  primary key(event_id,turn_id),
  unique(event_id,entry_slot)
);
alter table nova_alerts.voice_checks enable row level security;
create function public.nova_record_voice_check(journey text, turn uuid, outcome text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  active_event uuid;
  voice_slot integer;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select id into active_event from nova_alerts.events
    where owner_id=auth.uid() and journey_id=journey and resolved_at is null
    for no key update;
  if active_event is null then return false; end if;
  -- A transcript is never authoritative for automatic telephony or identity verification.
  insert into nova_alerts.voice_checks(event_id,turn_id,entry_slot,outcome)
    select active_event,turn,s.slot,outcome from generate_series(1, 12) as s(slot)
    where not exists(select 1 from nova_alerts.voice_checks c where c.event_id=active_event and c.entry_slot=s.slot)
    order by s.slot limit 1
    on conflict do nothing;
  return found;
end;
$$;
revoke all on function public.nova_record_voice_check(text,uuid,text) from public, anon, authenticated;
grant execute on function public.nova_record_voice_check(text,uuid,text) to authenticated;
commit;
