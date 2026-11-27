-- auth.users owns credentials. This row is created lazily on the first sync.
create table public.nova_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0 check (revision >= 0)
);

-- Documents retain NOVA's existing client IDs and record format. Child tables
-- keep independently editable records and enforce same-owner relationships.
do $migration$
declare t text;
begin
  foreach t in array array[
    'profiles','preferences','trusted_contacts','journeys','check_ins','trips',
    'travel_checklist','saved_travel_info','circle_posts','circle_comments',
    'circle_reactions','circle_reports','circle_blocks'
  ] loop
    execute format('create table public.%I (
      user_id uuid not null references public.nova_users(user_id) on delete cascade,
      id text not null check (char_length(id) between 1 and 256),
      document jsonb not null check (jsonb_typeof(document) = ''object''),
      parent_id text generated always as (document->>''parentId'') stored,
      primary key (user_id, id)
    )', t);
  end loop;

  foreach t in array array[
    'nova_users','profiles','preferences','trusted_contacts','journeys','check_ins',
    'trips','travel_checklist','saved_travel_info','circle_posts','circle_comments',
    'circle_reactions','circle_reports','circle_blocks'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated
      using (user_id = (select auth.uid()))', t);
  end loop;
end
$migration$;

alter table public.profiles add check (id = 'profile' and not (document ? 'photo'));
alter table public.preferences add check (id = 'preferences');
alter table public.journeys add check (not (document ? 'location') and not (document ? 'checkIns'));
alter table public.saved_travel_info add check (not (document ? 'file'));
alter table public.circle_posts add check (not (document ?| array['photo','comments','liked','reported']));

alter table public.check_ins alter column parent_id set not null;
alter table public.check_ins add foreign key (user_id, parent_id)
  references public.journeys(user_id, id) on delete cascade;

do $migration$
declare t text;
begin
  foreach t in array array['circle_comments','circle_reactions','circle_reports'] loop
    execute format('alter table public.%I alter column parent_id set not null', t);
    execute format('alter table public.%I add foreign key (user_id, parent_id)
      references public.circle_posts(user_id, id) on delete cascade', t);
  end loop;
end
$migration$;

-- The RPCs are the sole authenticated write interface. Every query is scoped
-- to auth.uid(), and the table allowlist never comes from an RPC argument.
create function public.nova_pull() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  result jsonb := '{}'::jsonb;
  rows jsonb;
  rev bigint;
  t text;
begin
  if owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  insert into public.nova_users(user_id) values (owner) on conflict do nothing;
  select revision into rev from public.nova_users where user_id = owner for share;
  foreach t in array array[
    'profiles','preferences','trusted_contacts','journeys','check_ins','trips',
    'travel_checklist','saved_travel_info','circle_posts','circle_comments',
    'circle_reactions','circle_reports','circle_blocks'
  ] loop
    execute format('select coalesce(jsonb_object_agg(id, document), ''{}''::jsonb)
      from public.%I where user_id = $1', t) into rows using owner;
    result := result || jsonb_build_object(t, rows);
  end loop;
  return jsonb_build_object('revision', coalesce(rev, 0), 'records', result);
end;
$$;

create function public.nova_apply(expected_revision bigint, changes jsonb) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  tables constant text[] := array[
    'profiles','preferences','trusted_contacts','journeys','trips','travel_checklist',
    'saved_travel_info','circle_posts','circle_blocks','check_ins','circle_comments',
    'circle_reactions','circle_reports'
  ];
  rev bigint;
  t text;
  entry record;
  i integer;
begin
  if owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if expected_revision is null or expected_revision < 0 or changes is null or
     jsonb_typeof(changes) <> 'object' or octet_length(changes::text) > 8388608 then
    raise exception 'Invalid sync request' using errcode = '22023';
  end if;
  for t in select jsonb_object_keys(changes) loop
    if not (t = any(tables)) or jsonb_typeof(changes->t) <> 'object' then
      raise exception 'Invalid sync collection' using errcode = '22023';
    end if;
  end loop;
  insert into public.nova_users(user_id) values (owner) on conflict do nothing;
  select revision into strict rev from public.nova_users where user_id = owner for update;
  if rev <> expected_revision then
    raise exception 'Sync revision changed' using errcode = '40001';
  end if;
  if changes = '{}'::jsonb then return rev; end if;

  -- Insert parents before children; remove children before parents.
  foreach t in array tables loop
    for entry in select key, value from jsonb_each(coalesce(changes->t, '{}'::jsonb))
      where value <> 'null'::jsonb loop
      execute format('insert into public.%I(user_id, id, document) values ($1, $2, $3)
        on conflict (user_id, id) do update set document = excluded.document', t)
        using owner, entry.key, entry.value;
    end loop;
  end loop;
  for i in reverse cardinality(tables)..1 loop
    t := tables[i];
    for entry in select key from jsonb_each(coalesce(changes->t, '{}'::jsonb))
      where value = 'null'::jsonb loop
      execute format('delete from public.%I where user_id = $1 and id = $2', t) using owner, entry.key;
    end loop;
  end loop;
  update public.nova_users set revision = revision + 1 where user_id = owner returning revision into rev;
  return rev;
end;
$$;

revoke all on function public.nova_pull() from public, anon, authenticated;
revoke all on function public.nova_apply(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.nova_pull() to authenticated;
grant execute on function public.nova_apply(bigint, jsonb) to authenticated;
