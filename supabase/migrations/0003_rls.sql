-- ============================================================================
-- SplitMate 0003 — Row Level Security
--
-- The application's primary data path is server-side with the service-role key,
-- which BYPASSES RLS. These policies are defence-in-depth for the case where a
-- session-scoped client (anon key + user JWT) is used directly.
--
-- Deliberate choices:
--   * Every table has RLS enabled.
--   * `anon` gets NO policies at all — the public share link is served by the
--     Next.js server through the service role with an explicit column whitelist.
--   * `authenticated` gets SELECT-only policies scoped to membership. There are
--     no INSERT/UPDATE/DELETE policies: all writes go through validated server
--     actions that re-check authorisation and write audit rows.
-- ============================================================================

-- ---------- helpers (security definer so they never recurse through RLS) ----------
create or replace function public.current_profile_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select id from public.profiles where auth_user_id = auth.uid() limit 1
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select is_admin and is_active from public.profiles where auth_user_id = auth.uid() limit 1), false)
$$;

create or replace function public.is_group_member(gid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.group_members gm
    where gm.group_id = gid and gm.profile_id = public.current_profile_id() and gm.status = 'active'
  )
$$;

create or replace function public.is_plan_member(pid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.plan_members pm
    where pm.plan_id = pid and pm.profile_id = public.current_profile_id() and pm.status = 'active'
  )
$$;

create or replace function public.shares_group_with(other uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.group_members a
    join public.group_members b on b.group_id = a.group_id
    where a.profile_id = public.current_profile_id() and a.status = 'active'
      and b.profile_id = other and b.status = 'active'
  )
$$;

-- ---------- enable RLS everywhere ----------
alter table public.profiles             enable row level security;
alter table public.friendships          enable row level security;
alter table public.groups               enable row level security;
alter table public.group_members        enable row level security;
alter table public.plans                enable row level security;
alter table public.plan_members         enable row level security;
alter table public.expenses             enable row level security;
alter table public.expense_participants enable row level security;
alter table public.settlements          enable row level security;
alter table public.invites              enable row level security;
alter table public.share_links          enable row level security;
alter table public.audit_logs           enable row level security;
alter table public.notifications        enable row level security;
alter table public.app_settings         enable row level security;

-- ---------- read policies ----------
drop policy if exists profiles_read_self_or_shared on public.profiles;
create policy profiles_read_self_or_shared on public.profiles
  for select to authenticated
  using (
    id = public.current_profile_id()
    or public.shares_group_with(id)
    or public.is_admin()
    or exists (
      select 1 from public.friendships f
      where (f.requester_id = public.current_profile_id() and f.addressee_id = profiles.id)
         or (f.addressee_id = public.current_profile_id() and f.requester_id = profiles.id)
    )
  );

drop policy if exists friendships_read_own on public.friendships;
create policy friendships_read_own on public.friendships
  for select to authenticated
  using (requester_id = public.current_profile_id() or addressee_id = public.current_profile_id() or public.is_admin());

drop policy if exists groups_read_member on public.groups;
create policy groups_read_member on public.groups
  for select to authenticated
  using (public.is_group_member(id) or created_by = public.current_profile_id() or public.is_admin());

drop policy if exists group_members_read_member on public.group_members;
create policy group_members_read_member on public.group_members
  for select to authenticated
  using (public.is_group_member(group_id) or public.is_admin());

drop policy if exists plans_read_member on public.plans;
create policy plans_read_member on public.plans
  for select to authenticated
  using (public.is_plan_member(id) or (group_id is not null and public.is_group_member(group_id)) or public.is_admin());

drop policy if exists plan_members_read_member on public.plan_members;
create policy plan_members_read_member on public.plan_members
  for select to authenticated
  using (public.is_plan_member(plan_id) or public.is_admin());

drop policy if exists expenses_read_member on public.expenses;
create policy expenses_read_member on public.expenses
  for select to authenticated
  using (public.is_plan_member(plan_id) or public.is_admin());

drop policy if exists expense_participants_read_member on public.expense_participants;
create policy expense_participants_read_member on public.expense_participants
  for select to authenticated
  using (
    exists (select 1 from public.expenses e where e.id = expense_participants.expense_id and public.is_plan_member(e.plan_id))
    or public.is_admin()
  );

drop policy if exists settlements_read_member on public.settlements;
create policy settlements_read_member on public.settlements
  for select to authenticated
  using (
    (scope = 'plan' and public.is_plan_member(plan_id))
    or (scope = 'group' and public.is_group_member(group_id))
    or public.is_admin()
  );

drop policy if exists invites_read_own on public.invites;
create policy invites_read_own on public.invites
  for select to authenticated
  using (
    invited_by = public.current_profile_id()
    or public.is_admin()
    or (email is not null and email = (select email from public.profiles where id = public.current_profile_id()))
  );

drop policy if exists share_links_read_member on public.share_links;
create policy share_links_read_member on public.share_links
  for select to authenticated
  using (public.is_plan_member(plan_id) or public.is_admin());

drop policy if exists audit_logs_read_own_or_admin on public.audit_logs;
create policy audit_logs_read_own_or_admin on public.audit_logs
  for select to authenticated
  using (actor_id = public.current_profile_id() or public.is_admin());

drop policy if exists notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications
  for select to authenticated
  using (profile_id = public.current_profile_id() or public.is_admin());

drop policy if exists app_settings_read_authenticated on public.app_settings;
create policy app_settings_read_authenticated on public.app_settings
  for select to authenticated
  using (true);
