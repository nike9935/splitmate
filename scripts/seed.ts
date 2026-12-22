/**
 * Idempotent demo seed: `npm run seed`.
 * Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local
 * (or the environment). Safe to run twice — it looks up before it inserts.
 */
import { config } from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { randomBytes, randomUUID } from 'node:crypto';
import { computeShares } from '../lib/domain/splits';
import { toMinorNumber } from '../lib/domain/money';

config({ path: '.env.local' });
config({ path: '.env' });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy .env.example to .env.local first.');
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const token = () => randomBytes(32).toString('base64url');

interface Person {
  key: string;
  name: string;
  email: string;
  password?: string;
  isAdmin?: boolean;
  placeholder?: boolean;
}

const PEOPLE: Person[] = [
  { key: 'aisha', name: 'Aisha Khan', email: 'aisha@example.com', password: 'Password123!' },
  { key: 'ravi', name: 'Ravi Menon', email: 'ravi@example.com', password: 'Password123!' },
  { key: 'meera', name: 'Meera Iyer', email: 'meera@example.com', password: 'Password123!' },
  { key: 'admin', name: 'Admin', email: 'admin@example.com', password: 'Admin@12345', isAdmin: true },
  { key: 'kabir', name: 'Kabir Shah', email: 'kabir@example.com', placeholder: true },
  { key: 'sana', name: 'Sana', email: '', placeholder: true },
];

async function ensureProfile(person: Person): Promise<string> {
  const email = person.email || null;
  if (email) {
    const { data: existing } = await admin.from('profiles').select('id, auth_user_id').ilike('email', email).maybeSingle();
    if (existing?.auth_user_id) {
      await admin
        .from('profiles')
        .update({ display_name: person.name, is_admin: Boolean(person.isAdmin), admin_role: person.isAdmin ? 'super_admin' : null, is_verified: true })
        .eq('id', existing.id);
      return existing.id;
    }
  }

  let authUserId: string | null = null;
  if (!person.placeholder && email) {
    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      password: person.password ?? 'Password123!',
      email_confirm: true,
      user_metadata: { display_name: person.name },
    });
    if (error && !/already/i.test(error.message)) throw new Error(`createUser ${email}: ${error.message}`);
    authUserId = created?.user?.id ?? null;
    if (!authUserId) {
      const { data: list } = await admin.auth.admin.listUsers();
      authUserId = list?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id ?? null;
    }
  }

  if (authUserId) {
    const { data, error } = await admin.rpc('claim_or_create_profile', {
      p_auth_user_id: authUserId,
      p_email: email,
      p_display_name: person.name,
    });
    if (error) throw new Error(`claim_or_create_profile: ${error.message}`);
    const profileId = (data as { profile_id: string }).profile_id;
    await admin
      .from('profiles')
      .update({ is_admin: Boolean(person.isAdmin), admin_role: person.isAdmin ? 'super_admin' : null, is_verified: true })
      .eq('id', profileId);
    return profileId;
  }

  const { data, error } = await admin
    .from('profiles')
    .insert({ display_name: person.name, email, is_placeholder: true })
    .select('id')
    .single<{ id: string }>();
  if (error) throw new Error(`insert profile: ${error.message}`);
  return data.id;
}

async function main() {
  console.log('Seeding SplitMate demo data…');
  const ids = new Map<string, string>();
  for (const person of PEOPLE) {
    ids.set(person.key, await ensureProfile(person));
    console.log(`  · ${person.name}`);
  }

  const aisha = ids.get('aisha')!;
  const ravi = ids.get('ravi')!;
  const meera = ids.get('meera')!;
  const kabir = ids.get('kabir')!;
  const sana = ids.get('sana')!;

  // friendships (both directions of the demo circle)
  const pairs: [string, string][] = [
    [aisha, ravi],
    [aisha, meera],
    [ravi, meera],
    [aisha, kabir],
    [aisha, sana],
  ];
  for (const [a, b] of pairs) {
    const [x, y] = [a, b].sort();
    await admin.from('friendships').upsert(
      { requester_id: x, addressee_id: y, status: 'accepted', created_by: aisha, responded_at: new Date().toISOString() },
      { onConflict: 'requester_id,addressee_id' },
    );
  }

  // group
  let { data: group } = await admin.from('groups').select('id').eq('name', 'Goa Trip').maybeSingle<{ id: string }>();
  if (!group) {
    const { data, error } = await admin
      .from('groups')
      .insert({ name: 'Goa Trip', description: 'Five days in the sun, one shared wallet.', emoji: '🏝️', default_currency: 'INR', created_by: aisha })
      .select('id')
      .single<{ id: string }>();
    if (error) throw new Error(error.message);
    group = data;
  }
  const groupId = group.id;

  for (const [profileId, role] of [
    [aisha, 'owner'],
    [ravi, 'member'],
    [meera, 'member'],
    [kabir, 'member'],
    [sana, 'member'],
  ] as [string, 'owner' | 'member'][]) {
    await admin.from('group_members').upsert({ group_id: groupId, profile_id: profileId, role, status: 'active', invited_by: aisha }, { onConflict: 'group_id,profile_id' });
  }

  // plan
  let { data: plan } = await admin.from('plans').select('id').eq('group_id', groupId).eq('name', 'Goa Dec 2026').maybeSingle<{ id: string }>();
  if (!plan) {
    const { data, error } = await admin
      .from('plans')
      .insert({
        group_id: groupId,
        name: 'Goa Dec 2026',
        description: 'Beach, food, scooters.',
        currency: 'INR',
        start_date: '2026-12-18',
        end_date: '2026-12-23',
        created_by: aisha,
      })
      .select('id')
      .single<{ id: string }>();
    if (error) throw new Error(error.message);
    plan = data;
  }
  const planId = plan.id;

  for (const [profileId, role] of [
    [aisha, 'owner'],
    [ravi, 'member'],
    [meera, 'member'],
    [kabir, 'member'],
    [sana, 'member'],
  ] as [string, 'owner' | 'member'][]) {
    await admin.from('plan_members').upsert({ plan_id: planId, profile_id: profileId, role, status: 'active', added_by: aisha }, { onConflict: 'plan_id,profile_id' });
  }

  const members = [aisha, ravi, meera, kabir, sana];
  const addExpense = async (params: {
    description: string;
    amount: string;
    paidBy: string;
    category: string;
    date: string;
    split:
      | { type: 'equal'; ids: string[] }
      | { type: 'exact'; entries: { profileId: string; amountMinor: bigint }[] }
      | { type: 'percentage'; entries: { profileId: string; weight: string }[] }
      | { type: 'shares'; entries: { profileId: string; weight: number }[] }
      | { type: 'items'; items: { label: string; amountMinor: bigint; participantIds: string[] }[] };
  }) => {
    const { data: existing } = await admin.from('expenses').select('id').eq('plan_id', planId).eq('description', params.description).maybeSingle();
    if (existing) return;

    const totalMinor = BigInt(Math.round(Number(params.amount) * 100));
    const shares = computeShares(
      params.split.type === 'equal'
        ? { type: 'equal', totalMinor, participantIds: params.split.ids }
        : params.split.type === 'exact'
          ? { type: 'exact', totalMinor, entries: params.split.entries }
          : params.split.type === 'percentage'
            ? { type: 'percentage', totalMinor, entries: params.split.entries }
            : params.split.type === 'shares'
              ? { type: 'shares', totalMinor, entries: params.split.entries }
              : { type: 'items', totalMinor, items: params.split.items },
    );

    const participants = [...shares.entries()].map(([profileId, shareMinor]) => ({
      profile_id: profileId,
      share_amount_minor: toMinorNumber(shareMinor),
      share_weight: null,
    }));

    const { error } = await admin.rpc('create_expense', {
      p_plan_id: planId,
      p_description: params.description,
      p_amount_minor: toMinorNumber(totalMinor),
      p_currency: 'INR',
      p_category: params.category,
      p_split_type: params.split.type,
      p_paid_by: params.paidBy,
      p_expense_date: params.date,
      p_notes: null,
      p_receipt_path: null,
      p_client_generated_id: randomUUID(),
      p_created_by: params.paidBy,
      p_participants: participants,
    });
    if (error) console.warn(`  ! ${params.description}: ${error.message}`);
  };

  await addExpense({ description: 'Beach shack dinner', amount: '4800', paidBy: aisha, category: 'food', date: '2026-12-18', split: { type: 'equal', ids: members } });
  await addExpense({ description: 'Cab from airport', amount: '2400', paidBy: ravi, category: 'travel', date: '2026-12-18', split: { type: 'equal', ids: [aisha, ravi, meera] } });
  await addExpense({ description: 'Villa booking', amount: '36000', paidBy: meera, category: 'stay', date: '2026-12-18', split: { type: 'shares', entries: [{ profileId: aisha, weight: 1 }, { profileId: ravi, weight: 1 }, { profileId: meera, weight: 2 }, { profileId: kabir, weight: 1 }] } });
  await addExpense({ description: 'Scooter rentals', amount: '3600', paidBy: kabir, category: 'travel', date: '2026-12-19', split: { type: 'exact', entries: [{ profileId: aisha, amountMinor: 90000n }, { profileId: ravi, amountMinor: 90000n }, { profileId: meera, amountMinor: 90000n }, { profileId: kabir, amountMinor: 90000n }] } });
  await addExpense({ description: 'Groceries', amount: '2275', paidBy: sana, category: 'food', date: '2026-12-19', split: { type: 'equal', ids: [aisha, ravi, meera, sana] } });
  await addExpense({ description: 'Sunset cruise', amount: '9000', paidBy: aisha, category: 'entertainment', date: '2026-12-20', split: { type: 'percentage', entries: [{ profileId: aisha, weight: '40' }, { profileId: ravi, weight: '30' }, { profileId: meera, weight: '30' }] } });
  await addExpense({
    description: 'Sunday brunch (itemised)',
    amount: '3180',
    paidBy: ravi,
    category: 'food',
    date: '2026-12-21',
    split: {
      type: 'items',
      items: [
        { label: 'Pancakes', amountMinor: 120000n, participantIds: [ravi, meera] },
        { label: 'Coffee', amountMinor: 48000n, participantIds: [aisha, ravi, meera] },
        { label: 'Tax + tip', amountMinor: 150000n, participantIds: [aisha, ravi, meera] },
      ],
    },
  });
  await addExpense({ description: 'Souvenirs', amount: '1500', paidBy: meera, category: 'shopping', date: '2026-12-21', split: { type: 'equal', ids: [meera, kabir] } });

  // one plan-level settlement
  const { data: existingSettlement } = await admin.from('settlements').select('id').eq('plan_id', planId).limit(1).maybeSingle();
  if (!existingSettlement) {
    await admin.from('settlements').insert({
      scope: 'plan',
      plan_id: planId,
      from_profile_id: kabir,
      to_profile_id: aisha,
      amount_minor: 50000,
      currency: 'INR',
      method: 'upi',
      note: 'Part payment for the villa',
      recorded_by: aisha,
    });
  }

  // public share link
  const { data: existingLink } = await admin.from('share_links').select('token').eq('plan_id', planId).eq('is_active', true).maybeSingle<{ token: string }>();
  let shareToken = existingLink?.token;
  if (!shareToken) {
    shareToken = token();
    await admin.from('share_links').insert({ plan_id: planId, token: shareToken, created_by: aisha });
    await admin.from('plans').update({ is_public: true }).eq('id', planId);
  }

  // a few activity rows
  const { count } = await admin.from('audit_logs').select('id', { count: 'exact', head: true });
  if ((count ?? 0) < 5) {
    for (const [action, entityType, entityId, actor] of [
      ['group.create', 'group', groupId, aisha],
      ['plan.create', 'plan', planId, aisha],
      ['expense.create', 'expense', planId, aisha],
      ['settlement.create', 'settlement', planId, aisha],
      ['share.create', 'plan', planId, aisha],
    ] as [string, string, string, string][]) {
      await admin.from('audit_logs').insert({ actor_type: 'user', actor_id: actor, action, entity_type: entityType, entity_id: entityId });
    }
  }

  console.log('\nDone. Demo logins:');
  console.log('  aisha@example.com / Password123!');
  console.log('  ravi@example.com  / Password123!');
  console.log('  meera@example.com / Password123!');
  console.log('  admin@example.com / Admin@12345  (admin panel at /admin)');
  console.log(`\n  Group:  ${appUrl}/groups/${groupId}`);
  console.log(`  Plan:   ${appUrl}/plans/${planId}`);
  console.log(`  Public: ${appUrl}/p/${shareToken}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
