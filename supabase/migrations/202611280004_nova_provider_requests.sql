create table public.nova_provider_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id text not null check (char_length(request_id) between 3 and 64),
  kind text not null check (kind in ('sms','voice')),
  contact_id text not null,
  provider_sid text,
  status text not null default 'submitting',
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);
alter table public.nova_provider_requests enable row level security;
revoke all on public.nova_provider_requests from public, anon, authenticated;
grant select, update on public.nova_provider_requests to service_role;
grant select on public.trusted_contacts to service_role;

create table public.nova_speech_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.nova_speech_requests (user_id, created_at);
alter table public.nova_speech_requests enable row level security;
revoke all on public.nova_speech_requests from public, anon, authenticated;

create function public.nova_claim_provider(actor uuid, request text, channel text, contact text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 7101));
  if exists(select from public.nova_provider_requests where user_id = actor and request_id = request) then return false; end if;
  if (select count(*) from public.nova_provider_requests where user_id = actor and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Alert limit reached' using errcode = 'P0001';
  end if;
  insert into public.nova_provider_requests(user_id, request_id, kind, contact_id)
  values (actor, request, channel, contact);
  return true;
end $$;
create function public.nova_claim_speech(actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 7102));
  delete from public.nova_speech_requests where user_id = actor and created_at < now() - interval '1 hour';
  if (select count(*) from public.nova_speech_requests where user_id = actor) >= 20 then return false; end if;
  insert into public.nova_speech_requests(user_id) values (actor);
  return true;
end $$;
revoke all on function public.nova_claim_provider(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.nova_claim_speech(uuid) from public, anon, authenticated;
grant execute on function public.nova_claim_provider(uuid, text, text, text) to service_role;
grant execute on function public.nova_claim_speech(uuid) to service_role;
