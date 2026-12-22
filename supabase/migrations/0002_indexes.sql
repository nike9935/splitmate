-- SplitMate 0002 — indexes for the queries the app actually makes
create index if not exists group_members_profile_idx on group_members (profile_id);
create index if not exists plan_members_profile_idx on plan_members (profile_id);
create index if not exists expenses_plan_idx on expenses (plan_id, is_deleted, expense_date desc);
create index if not exists expense_participants_profile_idx on expense_participants (profile_id);
create index if not exists settlements_plan_idx on settlements (plan_id);
create index if not exists settlements_group_idx on settlements (group_id);
create index if not exists settlements_pair_idx on settlements (from_profile_id, to_profile_id);
create index if not exists invites_token_idx on invites (token);
create index if not exists share_links_token_idx on share_links (token);
create index if not exists notifications_profile_idx on notifications (profile_id, read_at);
create index if not exists friendships_requester_idx on friendships (requester_id);
create index if not exists friendships_addressee_idx on friendships (addressee_id);
create index if not exists plans_group_idx on plans (group_id);
create index if not exists profiles_auth_user_idx on profiles (auth_user_id);
