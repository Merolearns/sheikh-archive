-- Sheikh archive: Terms and Privacy acceptance on sign-up profiles.
-- Run this once in the Supabase dashboard (SQL Editor, project
-- sheikh-archive, id jhzejvhwvaoawgccthas), after src/admin-profiles.sql.
-- Safe to run more than once: columns are added only when missing and
-- policies are dropped and recreated by name.
-- Until this is run, sign-up still works: the site keeps the acceptance
-- record on the visitor device and writes it to the account at the next
-- sign-in after these columns exist.
alter table public.profiles
  add column if not exists terms_accepted_at timestamptz;
alter table public.profiles
  add column if not exists terms_version text;
-- A signed-in user may update only their own row, so the acceptance
-- record (and a later re-agreement to a new version) can be written.
-- The plain insert-own rule from admin-profiles.sql stays in place.
drop policy if exists "profiles_no_update" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
-- A signed-in user may read only their own row, so the site can see an
-- acceptance recorded on another device. The admin read rule from
-- admin-profiles.sql stays in place.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);
