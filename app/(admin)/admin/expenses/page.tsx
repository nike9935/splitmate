import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ActionForm } from '@/components/domain/action-form';
import { adminUpdateExpenseAction } from '@/lib/actions/admin';
import { formatMinor, formatMinorPlain, toMinor } from '@/lib/domain/money';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminExpensesPage({ searchParams }: { searchParams: { q?: string } }) {
  await requirePageAdmin();
  const admin = adminClient();
  let query = admin
    .from('expenses')
    .select('id, plan_id, description, amount_minor, currency, category, is_deleted, expense_date, plans(name)')
    .order('created_at', { ascending: false })
    .limit(50);

  if (searchParams.q) query = query.ilike('description', `%${searchParams.q}%`);
  const { data } = await query;

  const rows = (data ?? []) as unknown as {
    id: string;
    plan_id: string;
    description: string;
    amount_minor: number;
    currency: string;
    category: string;
    is_deleted: boolean;
    expense_date: string;
    plans: { name: string } | null;
  }[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Expenses</h1>
      <form action="/admin/expenses" className="flex gap-2">
        <Input name="q" defaultValue={searchParams.q ?? ''} placeholder="Search description" className="max-w-xs" />
        <button type="submit" className="rounded-lg border border-border px-3 text-sm">Search</button>
      </form>

      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-border p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium">{row.description}</p>
                <p className="text-xs text-muted-foreground">
                  {row.plans?.name ?? 'plan'} · {row.category} · {formatDate(row.expense_date)}
                  {row.is_deleted ? ' · deleted' : ''}
                </p>
              </div>
              <p className="tabular font-semibold">{formatMinor(toMinor(row.amount_minor), row.currency)}</p>
            </div>
            <ActionForm action={adminUpdateExpenseAction} submitLabel="Save and log" size="sm" variant="outline">
              <input type="hidden" name="expenseId" value={row.id} />
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor={`desc-${row.id}`}>Description</Label>
                  <Input id={`desc-${row.id}`} name="description" defaultValue={row.description} required maxLength={200} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`amount-${row.id}`}>Amount</Label>
                  <Input id={`amount-${row.id}`} name="amountText" defaultValue={formatMinorPlain(toMinor(row.amount_minor))} required inputMode="decimal" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`cat-${row.id}`}>Category</Label>
                  <Select id={`cat-${row.id}`} name="category" defaultValue={row.category}>
                    {['food', 'travel', 'stay', 'shopping', 'utilities', 'entertainment', 'health', 'other'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </Select>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Changing the amount rescales every participant share proportionally so the total still matches exactly.
              </p>
            </ActionForm>
          </li>
        ))}
        {rows.length === 0 ? <li className="py-8 text-center text-sm text-muted-foreground">No expenses match.</li> : null}
      </ul>
    </div>
  );
}
