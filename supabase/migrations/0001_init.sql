-- ============================================================================
-- SplitMate 0001 — extensions, enums and tables
-- Forward-only. Run in order. Safe to re-run on a fresh project.
-- ============================================================================
create extension if not exists pgcrypto;
create extension if not exists citext;

-- ============ ENUMS ============
do $$ begin create type friendship_status as enum ('pending','accepted','blocked'); exception when duplicate_object then null; end $$;
do $$ begin create type member_role       as enum ('owner','admin','member'); exception when duplicate_object then null; end $$;
do $$ begin create type member_status     as enum ('active','removed'); exception when duplicate_object then null; end $$;
do $$ begin create type plan_status       as enum ('active','settled','archived'); exception when duplicate_object then null; end $$;
do $$ begin create type split_type        as enum ('equal','exact','percentage','shares','items'); exception when duplicate_object then null; end $$;
do $$ begin create type expense_category  as enum ('food','travel','stay','shopping','utilities','entertainment','health','other'); exception when duplicate_object then null; end $$;
do $$ begin create type settle_method     as enum ('cash','upi','bank','card','other'); exception when duplicate_object then null; end $$;
do $$ begin create type settle_scope      as enum ('plan','group'); exception when duplicate_object then null; end $$;
do $$ begin create type invite_type       as enum ('app','group','plan'); exception when duplicate_object then null; end $$;
do $$ begin create type invite_status     as enum ('pending','accepted','revoked','expired'); exception when duplicate_object then null; end $$;
do $$ begin create type audit_actor       as enum ('user','admin','system'); exception when duplicate_object then null; end $$;

-- ============ PEOPLE ============
-- A profile may exist without a login: that is a "placeholder person" (the friend
-- you add by name who has not signed up yet). They owe and are owed money exactly
-- like anyone else.
create table if not exists profiles (
  id             uuid primary key default gen_random_uuid(),
  auth_user_id   uuid unique references auth.users(id) on delete set null,
  display_name   text not null check (length(trim(display_name)) between 1 and 80),
  email          citext unique,
  phone          text,
  avatar_url     text,
  is_placeholder boolean not null default true,
  is_verified    boolean not null default false,
  is_active      boolean not null default true,
  is_admin       boolean not null default false,
  admin_role     text check (admin_role in ('super_admin','support')),
  default_currency char(3) not null default 'INR',
  created_by     uuid references profiles(id) on delete set null,
  claimed_at     timestamptz,
  last_seen_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists profiles_email_lower_idx on profiles (lower(email)) where email is not null;

-- ============ FRIENDSHIPS ============
create table if not exists friendships (
  id           uuid primary key default gen_random_uuid(),
  requester_id uuid not null references profiles(id) on delete cascade,
  addressee_id uuid not null references profiles(id) on delete cascade,
  status       friendship_status not null default 'pending',
  created_by   uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> addressee_id)
);
-- store each pair once, ordered, so a duplicate friendship can never exist
create unique index if not exists friendships_pair_idx
  on friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

-- ============ GROUPS ============
create table if not exists groups (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) between 1 and 100),
  description     text,
  emoji           text default '🏝️',
  default_currency char(3) not null default 'INR',
  created_by      uuid not null references profiles(id),
  is_archived     boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists group_members (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references groups(id) on delete cascade,
  profile_id  uuid not null references profiles(id) on delete cascade,
  role        member_role not null default 'member',
  status      member_status not null default 'active',
  invited_by  uuid references profiles(id),
  joined_at   timestamptz not null default now(),
  unique (group_id, profile_id)
);

-- ============ PLANS (the expense containers: a trip, an event, a month) ============
create table if not exists plans (
  id                uuid primary key default gen_random_uuid(),
  group_id          uuid references groups(id) on delete cascade,   -- nullable: standalone plan allowed
  name              text not null check (length(trim(name)) between 1 and 120),
  description       text,
  currency          char(3) not null default 'INR',
  start_date        date,
  end_date          date,
  status            plan_status not null default 'active',
  simplify_debts    boolean not null default true,   -- display preference, does NOT mutate data
  is_public         boolean not null default false,  -- master switch for the share link
  created_by        uuid not null references profiles(id),
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table if not exists plan_members (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references plans(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  role       member_role not null default 'member',
  status     member_status not null default 'active',
  added_by   uuid references profiles(id),
  joined_at  timestamptz not null default now(),
  unique (plan_id, profile_id)
);

-- ============ EXPENSES ============
create table if not exists expenses (
  id                  uuid primary key default gen_random_uuid(),
  plan_id             uuid not null references plans(id) on delete cascade,
  description         text not null check (length(trim(description)) between 1 and 200),
  amount_minor        bigint not null check (amount_minor > 0),
  currency            char(3) not null,
  category            expense_category not null default 'other',
  split_type          split_type not null default 'equal',
  paid_by             uuid not null references profiles(id),
  expense_date        date not null default current_date,
  notes               text,
  receipt_path        text,             -- Supabase Storage object path, never a local file
  client_generated_id uuid not null,    -- idempotency: double-submit creates one row
  created_by          uuid not null references profiles(id),
  updated_by          uuid references profiles(id),
  is_deleted          boolean not null default false,
  deleted_at          timestamptz,
  deleted_by          uuid references profiles(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (plan_id, client_generated_id)
);

create table if not exists expense_participants (
  id                 uuid primary key default gen_random_uuid(),
  expense_id         uuid not null references expenses(id) on delete cascade,
  profile_id         uuid not null references profiles(id),
  share_amount_minor bigint not null check (share_amount_minor >= 0),
  share_weight       numeric(12,4),   -- percent or share count as typed by the user
  unique (expense_id, profile_id)
);

-- ============ SETTLEMENTS (real money moving, reduces balances) ============
-- A settlement is scoped either to ONE plan (settles that plan's debts) or to a
-- WHOLE GROUP (settles the combined debt across all of that group's plans).
create table if not exists settlements (
  id             uuid primary key default gen_random_uuid(),
  scope          settle_scope not null default 'plan',
  plan_id        uuid references plans(id) on delete cascade,
  group_id       uuid references groups(id) on delete cascade,
  from_profile_id uuid not null references profiles(id),
  to_profile_id   uuid not null references profiles(id),
  amount_minor   bigint not null check (amount_minor > 0),
  currency       char(3) not null,
  method         settle_method not null default 'cash',
  note           text,
  settled_at     timestamptz not null default now(),
  recorded_by    uuid not null references profiles(id),
  is_deleted     boolean not null default false,
  client_generated_id uuid,
  created_at     timestamptz not null default now(),
  check (from_profile_id <> to_profile_id),
  check (
    (scope = 'plan'  and plan_id  is not null and group_id is null) or
    (scope = 'group' and group_id is not null and plan_id  is null)
  )
);
create unique index if not exists settlements_client_id_idx
  on settlements (coalesce(plan_id, group_id), client_generated_id)
  where client_generated_id is not null;

-- ============ INVITES (email invitations, work without the invitee having an account) ============
create table if not exists invites (
  id          uuid primary key default gen_random_uuid(),
  type        invite_type not null,
  email       citext,
  token       text not null unique,
  group_id    uuid references groups(id) on delete cascade,
  plan_id     uuid references plans(id) on delete cascade,
  invited_by  uuid not null references profiles(id),
  status      invite_status not null default 'pending',
  expires_at  timestamptz not null default now() + interval '30 days',
  accepted_by uuid references profiles(id),
  accepted_at timestamptz,
  created_at  timestamptz not null default now()
);

-- ============ PUBLIC SHARE LINKS ============
create table if not exists share_links (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references plans(id) on delete cascade,
  token      text not null unique,          -- 32+ chars, base64url from crypto.randomBytes
  created_by uuid not null references profiles(id),
  is_active  boolean not null default true,
  expires_at timestamptz,                   -- null = never
  view_count integer not null default 0,
  last_viewed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- ============ AUDIT + ACTIVITY ============
create table if not exists audit_logs (
  id            bigserial primary key,
  actor_type    audit_actor not null,
  actor_id      uuid,
  action        text not null,
  entity_type   text not null,
  entity_id     uuid,
  before_data   jsonb,
  after_data    jsonb,
  ip            inet,
  user_agent    text,
  created_at    timestamptz not null default now()
);
create index if not exists audit_logs_entity_idx on audit_logs (entity_type, entity_id, created_at desc);
create index if not exists audit_logs_created_idx on audit_logs (created_at desc);

-- ============ NOTIFICATIONS + SETTINGS ============
create table if not exists notifications (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

insert into app_settings (key, value) values
  ('signups_enabled', 'true'::jsonb),
  ('magic_link_enabled', 'true'::jsonb),
  ('public_sharing_enabled', 'true'::jsonb),
  ('maintenance_mode', 'false'::jsonb),
  ('max_members_per_plan', '50'::jsonb)
on conflict (key) do nothing;
