-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║  NudgePeek backend schema — the entire database side of the app.            ║
-- ║                                                                             ║
-- ║  Apply with `npm run db:setup` (see SUPABASE_SETUP.md), or paste this whole ║
-- ║  file into the Supabase SQL Editor. Safe to re-run: every statement is      ║
-- ║  idempotent, so running it on a partially-set-up project won't error.       ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

-- pg_cron powers the daily cleanup job at the bottom of this file. On Supabase
-- the extension is preloaded; this just makes it available in the database.
create extension if not exists pg_cron;


-- ── profiles ────────────────────────────────────────────────────────────────
-- One row per signed-up user. Holds per-user crypto material (X25519 keypair).
-- A profile is project-wide; group membership lives in `group_members`.
create table if not exists public.profiles (
  id                    uuid primary key references auth.users(id) on delete cascade,
  display_name          text not null default '',
  public_key            text,
  encrypted_private_key text,
  private_key_nonce     text,
  kdf_salt              text,
  created_at            timestamptz not null default now()
);

-- Auto-create a profile row whenever a new auth user is inserted.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();


-- ── groups ──────────────────────────────────────────────────────────────────
-- One row per group. invite_code is a short shareable string; the owner can
-- rotate it via regenerate_invite_code(). Group creator is the owner.
create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  invite_code text not null unique check (char_length(invite_code) between 4 and 32),
  created_by  uuid not null references public.profiles(id),
  created_at  timestamptz not null default now()
);
create index if not exists groups_invite_code_idx on public.groups (invite_code);


-- ── group_members ───────────────────────────────────────────────────────────
-- One row per (user, group) tying a user to a group with a role and approval
-- state. A pending join request is a row with approved=false.
do $$ begin
  create type public.group_role as enum ('owner', 'admin', 'member');
exception when duplicate_object then null;
end $$;

create table if not exists public.group_members (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  group_id   uuid not null references public.groups(id)   on delete cascade,
  role       public.group_role not null default 'member',
  approved   boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, group_id)
);
create index if not exists group_members_group_approved_idx
  on public.group_members (group_id, approved);


-- ── photos ──────────────────────────────────────────────────────────────────
-- group_id scopes every photo to exactly one group. storage_path layout is
-- `{group_id}/{sender_id}/{uuid}.bin`; storage RLS parses the first segment
-- to enforce group isolation at the bucket level too.
create table if not exists public.photos (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references public.profiles(id) on delete cascade,
  group_id      uuid not null references public.groups(id)   on delete cascade,
  storage_path  text not null,
  hidden        boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists photos_group_created_at_idx
  on public.photos (group_id, created_at desc);


-- ── comments ────────────────────────────────────────────────────────────────
-- No group_id column; a comment inherits its group via photos.group_id.
-- RLS does the join.
create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  photo_id    uuid not null references public.photos(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  body        text not null check (length(btrim(body)) > 0 and length(body) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz
);

create index if not exists comments_photo_id_created_at_idx
  on public.comments (photo_id, created_at);


-- ── vault_grants ────────────────────────────────────────────────────────────
-- One row per (user, group) holding that group's symmetric key sealed to the
-- member's X25519 public key (libsodium crypto_box_seal). Owner/admin writes
-- a member's row at approval time via approve_group_member().
create table if not exists public.vault_grants (
  user_id          uuid not null references public.profiles(id) on delete cascade,
  group_id         uuid not null references public.groups(id)   on delete cascade,
  sealed_group_key text not null,
  granted_by       uuid not null references public.profiles(id),
  created_at       timestamptz not null default now(),
  primary key (user_id, group_id)
);


-- ── photo_reads ─────────────────────────────────────────────────────────────
-- Per-user "I've seen this photo" marker. Cascading FK on photo_id means the
-- daily cleanup cron sweeps these too.
create table if not exists public.photo_reads (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  photo_id  uuid not null references public.photos(id)   on delete cascade,
  read_at   timestamptz not null default now(),
  primary key (user_id, photo_id)
);

-- Auto-mark the sender's own photo as read on insert.
create or replace function public.auto_ack_own_photo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.photo_reads (user_id, photo_id)
  values (new.sender_id, new.id)
  on conflict do nothing;
  return new;
end;
$$;

create or replace trigger photos_auto_ack
  after insert on public.photos
  for each row execute procedure public.auto_ack_own_photo();


-- ── helpers ─────────────────────────────────────────────────────────────────
-- security definer to avoid recursing through group_members RLS.
create or replace function public.is_group_member(p_group uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.group_members
     where user_id = auth.uid() and group_id = p_group and approved
  );
$$;

grant execute on function public.is_group_member(uuid) to authenticated;

create or replace function public.is_group_admin(p_group uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.group_members
     where user_id = auth.uid() and group_id = p_group
       and approved and role in ('owner','admin')
  );
$$;

grant execute on function public.is_group_admin(uuid) to authenticated;

create or replace function public.is_group_owner(p_group uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.group_members
     where user_id = auth.uid() and group_id = p_group
       and approved and role = 'owner'
  );
$$;

grant execute on function public.is_group_owner(uuid) to authenticated;


-- ── RPCs ────────────────────────────────────────────────────────────────────

-- Create a new group. Caller becomes the owner; the client mints a fresh
-- symmetric group key, seals it to themselves, and passes the sealed bytes.
create or replace function public.create_group(
  p_name        text,
  p_invite_code text,
  p_sealed_self text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Must be signed in';
  end if;
  if char_length(p_name) < 1 or char_length(p_name) > 60 then
    raise exception 'Group name must be 1-60 characters';
  end if;
  if char_length(p_invite_code) < 4 or char_length(p_invite_code) > 32 then
    raise exception 'Invite code must be 4-32 characters';
  end if;

  insert into public.groups (name, invite_code, created_by)
       values (p_name, p_invite_code, auth.uid())
    returning id into v_group_id;

  insert into public.group_members (user_id, group_id, role, approved)
       values (auth.uid(), v_group_id, 'owner', true);

  insert into public.vault_grants (user_id, group_id, sealed_group_key, granted_by)
       values (auth.uid(), v_group_id, p_sealed_self, auth.uid());

  return v_group_id;
end;
$$;

grant execute on function public.create_group(text, text, text) to authenticated;


-- Request to join a group via its invite code. Inserts a pending
-- group_members row; owner/admin sees it and approves via the app.
create or replace function public.join_group_by_code(p_code text)
returns table (group_id uuid, group_name text)
language plpgsql
security definer
set search_path = public
as $$
-- `group_id`/`group_name` are also OUT columns (RETURNS TABLE), so bare
-- references collide with table columns. use_column resolves them to the
-- table column, fixing "column reference group_id is ambiguous".
#variable_conflict use_column
declare
  v_group public.groups%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Must be signed in';
  end if;

  select * into v_group from public.groups where invite_code = p_code;
  if not found then
    raise exception 'Invite code not found';
  end if;

  insert into public.group_members (user_id, group_id, role, approved)
       values (auth.uid(), v_group.id, 'member', false)
  on conflict (user_id, group_id) do nothing;

  return query select v_group.id, v_group.name;
end;
$$;

grant execute on function public.join_group_by_code(text) to authenticated;


-- Approve a pending member. Caller must be owner/admin of the group. The
-- client has already sealed the group key to the new member's public key.
create or replace function public.approve_group_member(
  p_group             uuid,
  p_user              uuid,
  p_sealed_group_key  text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_group_admin(p_group) then
    raise exception 'Only group owner/admin can approve members';
  end if;

  insert into public.vault_grants (user_id, group_id, sealed_group_key, granted_by)
       values (p_user, p_group, p_sealed_group_key, auth.uid())
  on conflict (user_id, group_id) do update
       set sealed_group_key = excluded.sealed_group_key,
           granted_by       = excluded.granted_by;

  update public.group_members
     set approved = true
   where user_id = p_user and group_id = p_group;
end;
$$;

grant execute on function public.approve_group_member(uuid, uuid, text) to authenticated;


-- Reject a pending (not-yet-approved) member. Drops the group_members row.
create or replace function public.reject_group_member(p_group uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_group_admin(p_group) then
    raise exception 'Only group owner/admin can reject members';
  end if;
  delete from public.group_members
   where user_id = p_user and group_id = p_group and not approved;
end;
$$;

grant execute on function public.reject_group_member(uuid, uuid) to authenticated;


-- Owner-only: promote an approved member to admin.
create or replace function public.promote_group_admin(p_group uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_group_owner(p_group) then
    raise exception 'Only group owner can promote admins';
  end if;
  update public.group_members
     set role = 'admin'
   where user_id = p_user and group_id = p_group and approved and role = 'member';
end;
$$;

grant execute on function public.promote_group_admin(uuid, uuid) to authenticated;


-- Owner-only: demote an admin back to member.
create or replace function public.demote_group_admin(p_group uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_group_owner(p_group) then
    raise exception 'Only group owner can demote admins';
  end if;
  update public.group_members
     set role = 'member'
   where user_id = p_user and group_id = p_group and approved and role = 'admin';
end;
$$;

grant execute on function public.demote_group_admin(uuid, uuid) to authenticated;


-- Owner-only: rotate the invite code. Past joiners are unaffected; new
-- joiners with the old code get rejected.
create or replace function public.regenerate_invite_code(p_group uuid, p_new_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_group_owner(p_group) then
    raise exception 'Only group owner can regenerate invite code';
  end if;
  if char_length(p_new_code) < 4 or char_length(p_new_code) > 32 then
    raise exception 'Invite code must be 4-32 characters';
  end if;
  update public.groups set invite_code = p_new_code where id = p_group;
end;
$$;

grant execute on function public.regenerate_invite_code(uuid, text) to authenticated;


-- Return the caller's unread photos (oldest first) across ALL groups they're
-- a member of, joined with sender + group display info. security invoker so
-- the photos RLS does the per-group filtering implicitly.
create or replace function public.list_unread_photos(p_limit int default 50)
returns table (
  id           uuid,
  sender_id    uuid,
  group_id     uuid,
  storage_path text,
  hidden       boolean,
  created_at   timestamptz,
  sender_name  text,
  group_name   text
)
language sql
security invoker
stable
set search_path = public
as $$
  select p.id, p.sender_id, p.group_id, p.storage_path, p.hidden, p.created_at,
         coalesce(pr.display_name, 'Unknown') as sender_name,
         coalesce(g.name, '')                 as group_name
    from public.photos   p
    left join public.profiles pr on pr.id = p.sender_id
    left join public.groups   g  on g.id  = p.group_id
   where not exists (
     select 1 from public.photo_reads r
      where r.photo_id = p.id and r.user_id = auth.uid()
   )
   order by p.created_at asc
   limit p_limit;
$$;

grant execute on function public.list_unread_photos(int) to authenticated;


-- Daily cleanup: drop photos (and their files + cascading comments + reads)
-- older than 3 days. Runs as the function owner so it can bypass RLS.
create or replace function public.delete_old_photos()
returns void
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  old_paths text[];
begin
  select array_agg(storage_path) into old_paths
    from public.photos
   where created_at < now() - interval '3 days';

  if old_paths is null or array_length(old_paths, 1) = 0 then
    return;
  end if;

  delete from storage.objects
   where bucket_id = 'photos' and name = any(old_paths);

  delete from public.photos
   where created_at < now() - interval '3 days';
end;
$$;


-- ── RLS: profiles ───────────────────────────────────────────────────────────
alter table public.profiles enable row level security;

drop policy if exists "profiles: read by authenticated" on public.profiles;
create policy "profiles: read by authenticated"
  on public.profiles for select
  using (auth.role() = 'authenticated');

drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own"
  on public.profiles for update
  using (auth.uid() = id);


-- ── RLS: groups ─────────────────────────────────────────────────────────────
alter table public.groups enable row level security;

-- Members can read the groups they belong to.
drop policy if exists "groups: read by member" on public.groups;
create policy "groups: read by member"
  on public.groups for select
  using (public.is_group_member(id));

-- Writes only via RPCs (create_group, regenerate_invite_code). No direct
-- insert/update/delete policy — RPCs are SECURITY DEFINER and bypass RLS.


-- ── RLS: group_members ──────────────────────────────────────────────────────
alter table public.group_members enable row level security;

-- Own rows always readable.
drop policy if exists "group_members: read own" on public.group_members;
create policy "group_members: read own"
  on public.group_members for select
  using (user_id = auth.uid());

-- Owner/admin can read every row in their group (for the admin panel).
drop policy if exists "group_members: read by admin" on public.group_members;
create policy "group_members: read by admin"
  on public.group_members for select
  using (public.is_group_admin(group_id));

-- Writes only via RPCs.


-- ── RLS: photos ─────────────────────────────────────────────────────────────
alter table public.photos enable row level security;

drop policy if exists "photos: read by group member" on public.photos;
create policy "photos: read by group member"
  on public.photos for select
  using (public.is_group_member(group_id));

drop policy if exists "photos: insert own group" on public.photos;
create policy "photos: insert own group"
  on public.photos for insert
  with check (
    auth.uid() = sender_id
    and public.is_group_member(group_id)
  );


-- ── RLS: comments ───────────────────────────────────────────────────────────
alter table public.comments enable row level security;

drop policy if exists "comments: read by group member" on public.comments;
create policy "comments: read by group member"
  on public.comments for select
  using (
    exists (
      select 1 from public.photos p
       where p.id = comments.photo_id
         and public.is_group_member(p.group_id)
    )
  );

drop policy if exists "comments: insert own" on public.comments;
create policy "comments: insert own"
  on public.comments for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.photos p
       where p.id = comments.photo_id
         and public.is_group_member(p.group_id)
    )
  );

drop policy if exists "comments: update own" on public.comments;
create policy "comments: update own"
  on public.comments for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "comments: delete own" on public.comments;
create policy "comments: delete own"
  on public.comments for delete
  using (auth.uid() = user_id);


-- ── RLS: vault_grants ───────────────────────────────────────────────────────
alter table public.vault_grants enable row level security;

-- Members read only their own grants (one per group).
drop policy if exists "vault_grants: read own" on public.vault_grants;
create policy "vault_grants: read own"
  on public.vault_grants for select
  using (auth.uid() = user_id);

-- Writes only via RPCs (create_group, approve_group_member).


-- ── RLS: photo_reads ────────────────────────────────────────────────────────
alter table public.photo_reads enable row level security;

drop policy if exists "photo_reads: read own" on public.photo_reads;
create policy "photo_reads: read own"
  on public.photo_reads for select
  using (auth.uid() = user_id);

drop policy if exists "photo_reads: insert own" on public.photo_reads;
create policy "photo_reads: insert own"
  on public.photo_reads for insert
  with check (auth.uid() = user_id);


-- ── Realtime ────────────────────────────────────────────────────────────────
-- Wrapped so re-running doesn't error if the table is already published.
do $$ begin
  alter publication supabase_realtime add table public.photos;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.comments;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.group_members;
exception when duplicate_object then null;
end $$;


-- ── Storage bucket ──────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

-- Path layout: {group_id}/{sender_id}/{uuid}.bin
-- Storage RLS parses the first folder segment as the group id and the
-- second as the sender id.
drop policy if exists "storage photos: read by group member" on storage.objects;
create policy "storage photos: read by group member"
  on storage.objects for select
  using (
    bucket_id = 'photos'
    and auth.role() = 'authenticated'
    and public.is_group_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "storage photos: insert own group folder" on storage.objects;
create policy "storage photos: insert own group folder"
  on storage.objects for insert
  with check (
    bucket_id = 'photos'
    and auth.role() = 'authenticated'
    and public.is_group_member(((storage.foldername(name))[1])::uuid)
    and (storage.foldername(name))[2] = auth.uid()::text
  );


-- ── Cron: daily cleanup at 03:15 UTC ────────────────────────────────────────
-- cron.schedule upserts by job name, so re-running just updates the schedule.
select cron.schedule(
  'delete-old-photos',
  '15 3 * * *',
  $$ select public.delete_old_photos(); $$
);
