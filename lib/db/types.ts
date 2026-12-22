export interface ProfileLite {
  id: string;
  auth_user_id?: string | null;
  display_name: string;
  email: string | null;
  avatar_url: string | null;
  is_placeholder: boolean;
  is_active: boolean;
  is_admin: boolean;
  admin_role: 'super_admin' | 'support' | null;
  default_currency: string;
  phone?: string | null;
  is_verified?: boolean;
  created_at?: string;
  last_seen_at?: string | null;
}

export interface GroupRow {
  id: string;
  name: string;
  description: string | null;
  emoji: string | null;
  default_currency: string;
  created_by: string;
  is_archived: boolean;
  created_at: string;
}

export interface PlanRow {
  id: string;
  group_id: string | null;
  name: string;
  description: string | null;
  currency: string;
  start_date: string | null;
  end_date: string | null;
  status: 'active' | 'settled' | 'archived';
  simplify_debts: boolean;
  is_public: boolean;
  created_by: string;
  created_at: string;
}

export interface ExpenseRow {
  id: string;
  plan_id: string;
  description: string;
  amount_minor: number;
  currency: string;
  category: string;
  split_type: string;
  paid_by: string;
  expense_date: string;
  notes: string | null;
  receipt_path: string | null;
  created_by: string;
  is_deleted: boolean;
  created_at: string;
  expense_participants: { profile_id: string; share_amount_minor: number; share_weight: number | null }[];
}

export interface SettlementRow {
  id: string;
  scope: 'plan' | 'group';
  plan_id: string | null;
  group_id: string | null;
  from_profile_id: string;
  to_profile_id: string;
  amount_minor: number;
  currency: string;
  method: string;
  note: string | null;
  settled_at: string;
  recorded_by: string;
  is_deleted: boolean;
}

export interface AuditRow {
  id: number;
  actor_type: 'user' | 'admin' | 'system';
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_data: unknown;
  after_data: unknown;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}
