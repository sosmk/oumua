-- Accounts, saved projects and published apps for the website.
-- Run it once: Supabase → SQL Editor → New query → paste → Run. Running it again is safe and keeps data.
--
-- The website talks to this database with a public key, so these rules are the security:
--   * your saved projects are visible to you alone
--   * published apps are visible to everyone, and only their owner can change them
--   * usernames come from GitHub, never from what a visitor types
begin;

create schema if not exists private;  -- not reachable from the website's API

create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null unique check (username ~ '^[a-z0-9_-]{1,60}$'),
  blocked    boolean not null default false,  -- set to true in the Table Editor to take someone's apps down
  created_at timestamptz not null default now()
);

create table if not exists public.projects (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 60),
  code       text not null check (octet_length(code) <= 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_owner on public.projects (owner, updated_at desc);

create table if not exists public.apps (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  slug       text not null check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  title      text not null check (char_length(btrim(title)) between 1 and 60),
  code       text not null check (octet_length(code) between 1 and 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner, slug)
);

-- ---------- helpers ----------
create or replace function private.is_blocked(person uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$ select coalesce((select p.blocked from public.profiles p where p.id = person), true) $$;

create or replace function private.before_write() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare n integer;
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended(new.owner::text, 0));  -- so two tabs can't both slip under a limit
    if tg_table_name = 'projects' then
      select count(*) into n from public.projects p where p.owner = new.owner;
      if n >= 50 then raise exception 'You can save up to 50 projects. Delete one first.'; end if;
    else
      select count(*) into n from public.apps a where a.owner = new.owner and a.slug <> new.slug;
      if n >= 20 then raise exception 'You can publish up to 20 apps. Unpublish one first.'; end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end
$$;
create or replace trigger projects_before_write before insert or update on public.projects for each row execute function private.before_write();
create or replace trigger apps_before_write before insert or update on public.apps for each row execute function private.before_write();

-- Called after every sign-in. Takes the username from the identity GitHub confirmed.
create or replace function public.sync_profile() returns text
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := auth.uid(); name text;
begin
  select lower(coalesce(i.identity_data ->> 'user_name', i.identity_data ->> 'preferred_username')) into name
    from auth.identities i where i.user_id = me and i.provider = 'github';
  if me is null or name is null then raise exception 'Sign in with GitHub first.'; end if;
  -- GitHub names can change hands; whoever holds the name on GitHub now gets it here.
  update public.profiles p set username = 'former-' || p.id::text where p.username = name and p.id <> me;
  insert into public.profiles as p (id, username) values (me, name)
    on conflict (id) do update set username = excluded.username where p.username <> excluded.username;
  return name;
end
$$;

-- Deletes the signed-in person's account; their projects and apps go with it.
create or replace function public.delete_account() returns void
  language sql security definer set search_path = '' as
$$ delete from auth.users u where u.id = auth.uid() $$;

-- ---------- who may do what ----------
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.apps     enable row level security;

revoke all on public.profiles, public.projects, public.apps from public, anon, authenticated;
grant select (id, username) on public.profiles to anon, authenticated;
grant select, delete on public.projects to authenticated;
grant insert (title, code), update (title, code) on public.projects to authenticated;
grant select on public.apps to anon, authenticated;
grant delete on public.apps to authenticated;
grant insert (slug, title, code), update (slug, title, code) on public.apps to authenticated;

revoke all on schema private from public;
grant usage on schema private to anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_blocked(uuid) to anon, authenticated;
revoke all on function public.sync_profile(), public.delete_account() from public, anon;
grant execute on function public.sync_profile(), public.delete_account() to authenticated;

drop policy if exists "names are public" on public.profiles;
create policy "names are public" on public.profiles for select to anon, authenticated using (true);

drop policy if exists "own projects only" on public.projects;
create policy "own projects only" on public.projects for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

drop policy if exists "apps are public" on public.apps;
create policy "apps are public" on public.apps for select to anon, authenticated using (not private.is_blocked(owner));
drop policy if exists "publish own" on public.apps;
create policy "publish own" on public.apps for insert to authenticated
  with check (owner = (select auth.uid()) and not private.is_blocked(owner));
drop policy if exists "update own" on public.apps;
create policy "update own" on public.apps for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()) and not private.is_blocked(owner));
drop policy if exists "unpublish own" on public.apps;
create policy "unpublish own" on public.apps for delete to authenticated using (owner = (select auth.uid()));

commit;
notify pgrst, 'reload schema';
