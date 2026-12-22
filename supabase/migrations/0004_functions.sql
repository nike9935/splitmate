-- ============================================================================
-- SplitMate 0004 — transactional RPCs
-- Anything that touches more than one table goes through one of these so the
-- expense and its participants (or the profiles being merged) can never diverge.
-- ============================================================================

-- ---------- create_expense ----------
create or replace function public.create_expense(
  p_plan_id uuid,
  p_description text,
  p_amount_minor bigint,
  p_currency char(3),
  p_category expense_category,
  p_split_type split_type,
  p_paid_by uuid,
  p_expense_date date,
  p_notes text,
  p_receipt_path text,
  p_client_generated_id uuid,
  p_created_by uuid,
  p_participants jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_expense public.expenses;
  v_sum bigint;
  v_count integer;
  v_plan public.plans;
begin
  -- idempotency: a double submit returns the original row
  select * into v_expense
  from public.expenses
  where plan_id = p_plan_id and client_generated_id = p_client_generated_id;
  if found then
    return jsonb_build_object('expense_id', v_expense.id, 'idempotent', true);
  end if;

  select * into v_plan from public.plans where id = p_plan_id;
  if not found then
    raise exception 'plan not found' using errcode = 'P0002';
  end if;
  if v_plan.status <> 'active' then
    raise exception 'plan is not active' using errcode = '22023';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'amount must be greater than zero' using errcode = '22023';
  end if;
  if p_amount_minor > 10000000000 then
    raise exception 'amount exceeds the per-expense limit' using errcode = '22023';
  end if;

  select coalesce(sum((x->>'share_amount_minor')::bigint), 0), count(*)
    into v_sum, v_count
  from jsonb_array_elements(p_participants) x;

  if v_count = 0 then
    raise exception 'at least one participant is required' using errcode = '22023';
  end if;
  if v_sum <> p_amount_minor then
    raise exception 'shares must add up to the expense total' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.plan_members m
    where m.plan_id = p_plan_id and m.profile_id = p_paid_by and m.status = 'active'
  ) then
    raise exception 'payer is not an active plan member' using errcode = '42501';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_participants) x
    where not exists (
      select 1 from public.plan_members m
      where m.plan_id = p_plan_id and m.profile_id = (x->>'profile_id')::uuid and m.status = 'active'
    )
  ) then
    raise exception 'a participant is not an active plan member' using errcode = '42501';
  end if;

  insert into public.expenses (
    plan_id, description, amount_minor, currency, category, split_type, paid_by,
    expense_date, notes, receipt_path, client_generated_id, created_by, updated_by
  ) values (
    p_plan_id, p_description, p_amount_minor, p_currency, p_category, p_split_type, p_paid_by,
    coalesce(p_expense_date, current_date), p_notes, p_receipt_path, p_client_generated_id, p_created_by, p_created_by
  ) returning * into v_expense;

  insert into public.expense_participants (expense_id, profile_id, share_amount_minor, share_weight)
  select v_expense.id,
         (x->>'profile_id')::uuid,
         (x->>'share_amount_minor')::bigint,
         nullif(x->>'share_weight', '')::numeric
  from jsonb_array_elements(p_participants) x;

  return jsonb_build_object('expense_id', v_expense.id, 'idempotent', false);
end $$;

-- ---------- update_expense ----------
-- Participants are recomputed wholesale inside the transaction.
create or replace function public.update_expense(
  p_expense_id uuid,
  p_description text,
  p_amount_minor bigint,
  p_category expense_category,
  p_split_type split_type,
  p_paid_by uuid,
  p_expense_date date,
  p_notes text,
  p_receipt_path text,
  p_updated_by uuid,
  p_participants jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_expense public.expenses;
  v_sum bigint;
  v_count integer;
begin
  select * into v_expense from public.expenses where id = p_expense_id for update;
  if not found then
    raise exception 'expense not found' using errcode = 'P0002';
  end if;

  select coalesce(sum((x->>'share_amount_minor')::bigint), 0), count(*)
    into v_sum, v_count
  from jsonb_array_elements(p_participants) x;

  if v_count = 0 then
    raise exception 'at least one participant is required' using errcode = '22023';
  end if;
  if v_sum <> p_amount_minor then
    raise exception 'shares must add up to the expense total' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.plan_members m
    where m.plan_id = v_expense.plan_id and m.profile_id = p_paid_by and m.status = 'active'
  ) then
    raise exception 'payer is not an active plan member' using errcode = '42501';
  end if;

  update public.expenses set
    description = p_description,
    amount_minor = p_amount_minor,
    category = p_category,
    split_type = p_split_type,
    paid_by = p_paid_by,
    expense_date = coalesce(p_expense_date, expense_date),
    notes = p_notes,
    receipt_path = coalesce(p_receipt_path, receipt_path),
    updated_by = p_updated_by,
    updated_at = now()
  where id = p_expense_id;

  delete from public.expense_participants where expense_id = p_expense_id;
  insert into public.expense_participants (expense_id, profile_id, share_amount_minor, share_weight)
  select p_expense_id,
         (x->>'profile_id')::uuid,
         (x->>'share_amount_minor')::bigint,
         nullif(x->>'share_weight', '')::numeric
  from jsonb_array_elements(p_participants) x;

  return jsonb_build_object('expense_id', p_expense_id, 'idempotent', false);
end $$;

-- ---------- claim_or_create_profile ----------
-- On signup: link a placeholder profile with this email (keeping all its history)
-- or create a fresh registered profile.
create or replace function public.claim_or_create_profile(
  p_auth_user_id uuid,
  p_email citext,
  p_display_name text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_profile public.profiles;
  v_claimed boolean := false;
begin
  if p_email is not null then
    select * into v_profile from public.profiles where lower(email) = lower(p_email) for update;
  end if;

  if found then
    if v_profile.auth_user_id is not null and v_profile.auth_user_id <> p_auth_user_id then
      raise exception 'an account already exists for this email' using errcode = '23505';
    end if;
    update public.profiles set
      auth_user_id = p_auth_user_id,
      is_placeholder = false,
      claimed_at = coalesce(claimed_at, now()),
      display_name = case when length(trim(coalesce(v_profile.display_name, ''))) = 0 then p_display_name else v_profile.display_name end,
      last_seen_at = now(),
      updated_at = now()
    where id = v_profile.id
    returning * into v_profile;
    v_claimed := true;
  else
    insert into public.profiles (auth_user_id, display_name, email, is_placeholder, claimed_at, last_seen_at)
    values (p_auth_user_id, coalesce(nullif(trim(p_display_name), ''), 'Someone'), p_email, false, now(), now())
    returning * into v_profile;
  end if;

  return jsonb_build_object('profile_id', v_profile.id, 'claimed_placeholder', v_claimed);
end $$;

-- ---------- merge_profiles ----------
-- Admin action: move every reference from the loser to the survivor, then
-- deactivate the loser. Wrapped in one transaction by definition.
create or replace function public.merge_profiles(p_loser uuid, p_survivor uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_moved jsonb := '{}'::jsonb;
begin
  if p_loser = p_survivor then
    raise exception 'cannot merge a profile into itself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_loser) then
    raise exception 'loser profile not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_survivor) then
    raise exception 'survivor profile not found' using errcode = 'P0002';
  end if;

  update public.friendships set requester_id = p_survivor where requester_id = p_loser;
  update public.friendships set addressee_id = p_survivor where addressee_id = p_loser;
  delete from public.friendships a
    using public.friendships b
    where a.id <> b.id
      and least(a.requester_id, a.addressee_id) = least(b.requester_id, b.addressee_id)
      and greatest(a.requester_id, a.addressee_id) = greatest(b.requester_id, b.addressee_id);

  delete from public.group_members g
    where g.profile_id = p_loser
      and exists (select 1 from public.group_members s where s.group_id = g.group_id and s.profile_id = p_survivor);
  update public.group_members set profile_id = p_survivor where profile_id = p_loser;

  delete from public.plan_members m
    where m.profile_id = p_loser
      and exists (select 1 from public.plan_members s where s.plan_id = m.plan_id and s.profile_id = p_survivor);
  update public.plan_members set profile_id = p_survivor where profile_id = p_loser;

  update public.expenses set paid_by = p_survivor where paid_by = p_loser;
  update public.expenses set created_by = p_survivor where created_by = p_loser;
  update public.expenses set updated_by = p_survivor where updated_by = p_loser;

  delete from public.expense_participants ep
    where ep.profile_id = p_loser
      and exists (select 1 from public.expense_participants s where s.expense_id = ep.expense_id and s.profile_id = p_survivor);
  update public.expense_participants set profile_id = p_survivor where profile_id = p_loser;

  update public.settlements set from_profile_id = p_survivor where from_profile_id = p_loser;
  update public.settlements set to_profile_id = p_survivor where to_profile_id = p_loser;
  update public.settlements set recorded_by = p_survivor where recorded_by = p_loser;

  update public.plans set created_by = p_survivor where created_by = p_loser;
  update public.groups set created_by = p_survivor where created_by = p_loser;
  update public.invites set invited_by = p_survivor where invited_by = p_loser;
  update public.share_links set created_by = p_survivor where created_by = p_loser;
  update public.notifications set profile_id = p_survivor where profile_id = p_loser;

  update public.profiles set
    is_active = false,
    is_placeholder = true,
    auth_user_id = null,
    email = null,
    updated_at = now()
  where id = p_loser;

  v_moved := jsonb_build_object('merged_into', p_survivor, 'loser', p_loser);
  return v_moved;
end $$;

-- ---------- plan balance ledger ----------
-- Returns the raw ledger a plan needs; the balance maths itself lives in
-- TypeScript (lib/domain/balances.ts) so it is unit-tested and shared by the
-- plan, group and dashboard views.
create or replace function public.plan_ledger(p_plan_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'plan', (select to_jsonb(p) from public.plans p where p.id = p_plan_id),
    'members', coalesce((select jsonb_agg(pm.profile_id) from public.plan_members pm where pm.plan_id = p_plan_id and pm.status = 'active'), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'amount_minor', e.amount_minor, 'paid_by', e.paid_by,
        'shares', coalesce((select jsonb_agg(jsonb_build_object('profile_id', ep.profile_id, 'share_amount_minor', ep.share_amount_minor)) from public.expense_participants ep where ep.expense_id = e.id), '[]'::jsonb)
      ))
      from public.expenses e where e.plan_id = p_plan_id and e.is_deleted = false
    ), '[]'::jsonb),
    'settlements', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'from_profile_id', s.from_profile_id, 'to_profile_id', s.to_profile_id, 'amount_minor', s.amount_minor))
      from public.settlements s where s.plan_id = p_plan_id and s.is_deleted = false
    ), '[]'::jsonb)
  )
$$;

-- ---------- share link view counter ----------
create or replace function public.register_share_view(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_link public.share_links;
begin
  update public.share_links
     set view_count = view_count + 1, last_viewed_at = now()
   where token = p_token
     and is_active
     and revoked_at is null
     and (expires_at is null or expires_at > now())
  returning * into v_link;

  if not found then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true, 'plan_id', v_link.plan_id, 'view_count', v_link.view_count);
end $$;
