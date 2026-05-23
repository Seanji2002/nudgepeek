-- ┌─────────────────────────────────────────────────────────────────────────┐
-- │  FULL RESET — drops every NudgePeek object in this project (db side).     │
-- │  Run via `npm run db:reset`, which applies this and then re-runs          │
-- │  schema.sql. Emptying the `photos` storage bucket's objects is still a    │
-- │  dashboard step (Supabase blocks SQL deletes on storage.objects).         │
-- └─────────────────────────────────────────────────────────────────────────┘

-- 1. Stop the cleanup cron so it can't fire mid-wipe.
do $$
begin
  perform cron.unschedule('delete-old-photos');
exception when others then null;
end $$;

-- 2. Drop the storage bucket's leftover policies.
drop policy if exists "storage photos: read by group member"     on storage.objects;
drop policy if exists "storage photos: insert own group folder"  on storage.objects;

-- 3. Drop tables. CASCADE drops their RLS policies, indexes, triggers,
--    and removes them from realtime publications.
drop table if exists public.photo_reads    cascade;
drop table if exists public.vault_grants   cascade;
drop table if exists public.comments       cascade;
drop table if exists public.photos         cascade;
drop table if exists public.group_members  cascade;
drop table if exists public.groups         cascade;
drop table if exists public.profiles       cascade;

-- 4. Drop the enum type used by group_members.role.
drop type if exists public.group_role;

-- 5. Drop helper functions and the auto-profile trigger.
drop function if exists public.handle_new_user()                    cascade;
drop function if exists public.is_group_member(uuid)                cascade;
drop function if exists public.is_group_admin(uuid)                 cascade;
drop function if exists public.is_group_owner(uuid)                 cascade;
drop function if exists public.create_group(text, text, text)       cascade;
drop function if exists public.join_group_by_code(text)             cascade;
drop function if exists public.approve_group_member(uuid, uuid, text) cascade;
drop function if exists public.reject_group_member(uuid, uuid)      cascade;
drop function if exists public.promote_group_admin(uuid, uuid)      cascade;
drop function if exists public.demote_group_admin(uuid, uuid)       cascade;
drop function if exists public.regenerate_invite_code(uuid, text)   cascade;
drop function if exists public.list_unread_photos(int)              cascade;
drop function if exists public.auto_ack_own_photo()                 cascade;
drop function if exists public.delete_old_photos()                  cascade;

-- 6. Delete every auth user. The SQL editor's role can touch auth.users.
delete from auth.users;
