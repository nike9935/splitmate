/**
 * Small maintenance helper: `npm run tsx scripts/backfill.ts`.
 * - expires stale invites
 * - reports plans whose participant shares do not sum to the expense total
 *   (should always be zero; a non-zero count means a bug worth investigating)
 */
import { config } from 'dotenv';
import { createClient } from '@supabase/supabase-js';

config({ path: '.env.local' });
config({ path: '.env' });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Missing Supabase env vars.');
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function main() {
  const { data: expired, error } = await admin.rpc('expire_stale_invites');
  console.log(`Expired invites: ${error ? error.message : expired}`);

  const { data: expenses } = await admin
    .from('expenses')
    .select('id, amount_minor, expense_participants(share_amount_minor)')
    .eq('is_deleted', false)
    .limit(1000);

  let broken = 0;
  for (const expense of (expenses ?? []) as { id: string; amount_minor: number; expense_participants: { share_amount_minor: number }[] }[]) {
    const sum = expense.expense_participants.reduce((total, p) => total + BigInt(p.share_amount_minor), 0n);
    if (sum !== BigInt(expense.amount_minor)) {
      broken += 1;
      console.warn(`  ! ${expense.id}: shares ${sum} != total ${expense.amount_minor}`);
    }
  }
  console.log(`Expenses with mismatched shares: ${broken}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
