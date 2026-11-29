-- Shared publishing is separate from the private Circle backup tables.
create table public.nova_community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  body text not null check (char_length(body) between 1 and 1500),
  support boolean not null default false,
  image_data text check (char_length(image_data) <= 160023 and image_data ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}$'),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.nova_community_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.nova_community_posts(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  body text not null check (char_length(body) between 1 and 500),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.nova_community_reactions (
  post_id uuid not null references public.nova_community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (post_id, user_id)
);
create table public.nova_community_reports (
  post_id uuid not null references public.nova_community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table public.nova_community_blocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  check (user_id <> blocked_id),
  primary key (user_id, blocked_id)
);
create index on public.nova_community_posts(created_at desc, id);
create index on public.nova_community_posts(author_id, created_at);
create index on public.nova_community_comments(post_id, created_at);
create index on public.nova_community_comments(author_id, created_at);
create index on public.nova_community_blocks(blocked_id, user_id);
create index on public.nova_community_reports(user_id, created_at);

do $$
declare name text;
begin
  foreach name in array array['posts','comments','reactions','reports','blocks'] loop
    execute format('alter table public.%I enable row level security', 'nova_community_' || name);
    execute format('revoke all on public.%I from public, anon, authenticated', 'nova_community_' || name);
  end loop;
end $$;

create function public.nova_community(action text, payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target uuid;
  author uuid;
  label text := trim(payload->>'name');
  content text := trim(payload->>'body');
  result jsonb;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if payload is null or jsonb_typeof(payload) <> 'object'
     or octet_length(payload::text) > (case when action = 'publish' then 166000 else 12000 end) then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  if action = 'feed' then
    select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id), '[]'::jsonb) into result
    from (
      select p.id, p.author_id, p.display_name, p.body, p.support, p.created_at, (p.image_data is not null) as has_image,
        exists (select from public.nova_community_reactions r where r.post_id = p.id and r.user_id = actor) as reacted,
        (select count(*) from public.nova_community_reactions r where r.post_id = p.id and not exists (
          select from public.nova_community_blocks b where (b.user_id = actor and b.blocked_id = r.user_id)
            or (b.blocked_id = actor and b.user_id = r.user_id)
        )) as reactions,
        (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at, c.id), '[]'::jsonb)
          from (select c.id, c.display_name, c.body, c.created_at
            from public.nova_community_comments c where c.post_id = p.id and not c.hidden
            and not exists (select from public.nova_community_blocks b
              where (b.user_id = actor and b.blocked_id = c.author_id)
                 or (b.blocked_id = actor and b.user_id = c.author_id))
            order by c.created_at desc, c.id limit 30) c) as comments
      from public.nova_community_posts p where not p.hidden
      and not exists (select from public.nova_community_blocks b
        where (b.user_id = actor and b.blocked_id = p.author_id)
           or (b.blocked_id = actor and b.user_id = p.author_id))
      order by p.created_at desc, p.id limit 30
    ) p;
    return result;
  end if;

  -- Prevent concurrent requests from exceeding per-account write limits.
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 3125));
  if action = 'publish' then
    if (select count(*) from public.nova_community_posts where author_id = actor and created_at > now() - interval '10 minutes') >= 5 then
      raise exception 'Post limit reached' using errcode = 'P0001';
    end if;
    insert into public.nova_community_posts(author_id, display_name, body, support, image_data)
      values (actor, label, content, coalesce((payload->>'support')::boolean, false), payload->>'image');
    return 'true'::jsonb;
  end if;
  if action = 'blocks' then
    return (select coalesce(jsonb_agg(blocked_id), '[]'::jsonb) from public.nova_community_blocks where user_id = actor);
  elsif action = 'unblock' then
    delete from public.nova_community_blocks where user_id = actor and blocked_id = (payload->>'user')::uuid;
    return 'true'::jsonb;
  end if;
  target := (payload->>'post')::uuid;
  select p.author_id into author from public.nova_community_posts p
    where p.id = target and not p.hidden and not exists (select from public.nova_community_blocks b
      where (b.user_id = actor and b.blocked_id = p.author_id) or (b.blocked_id = actor and b.user_id = p.author_id));
  if author is null then raise exception 'Post unavailable' using errcode = '42501'; end if;
  case action
    when 'image' then
      return (select coalesce(to_jsonb(image_data), 'null'::jsonb) from public.nova_community_posts where id = target);
    when 'comment' then
      if (select count(*) from public.nova_community_comments where author_id = actor and created_at > now() - interval '10 minutes') >= 20 then
        raise exception 'Comment limit reached' using errcode = 'P0001';
      end if;
      insert into public.nova_community_comments(post_id, author_id, display_name, body) values (target, actor, label, content);
    when 'react' then
      if (payload->>'active')::boolean then
        insert into public.nova_community_reactions values (target, actor) on conflict do nothing;
      else
        delete from public.nova_community_reactions where post_id = target and user_id = actor;
      end if;
    when 'report' then
      if (select count(*) from public.nova_community_reports where user_id = actor and created_at > now() - interval '1 hour') >= 20 then
        raise exception 'Report limit reached' using errcode = 'P0001';
      end if;
      insert into public.nova_community_reports(post_id, user_id) values (target, actor) on conflict do nothing;
    when 'block' then
      insert into public.nova_community_blocks values (actor, author) on conflict do nothing;
    when 'delete' then
      -- Hide instead of deleting immediately so users cannot evade posting limits.
      update public.nova_community_posts set hidden = true where id = target and author_id = actor;
      if not found then raise exception 'Not your post' using errcode = '42501'; end if;
    else raise exception 'Unknown action' using errcode = '22023';
  end case;
  return 'true'::jsonb;
end $$;
revoke all on function public.nova_community(text, jsonb) from public, anon, authenticated;
grant execute on function public.nova_community(text, jsonb) to authenticated;
