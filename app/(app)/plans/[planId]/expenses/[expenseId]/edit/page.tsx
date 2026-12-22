import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageProfile } from '@/lib/auth/guards';
import { getPlan, listPlanMembers, getExpense } from '@/lib/db/queries';
import { formatMinorPlain, toMinor } from '@/lib/domain/money';
import { PageHeader } from '@/components/domain/page-header';
import { ExpenseForm } from '@/components/domain/expense-form';

export const dynamic = 'force-dynamic';

export default async function EditExpensePage({ params }: { params: { planId: string; expenseId: string } }) {
  const profile = await requirePageProfile(`/plans/${params.planId}/expenses/${params.expenseId}/edit`);
  const [plan, expense] = await Promise.all([getPlan(params.planId), getExpense(params.expenseId)]);
  if (!plan || !expense || expense.plan_id !== plan.id) notFound();

  const members = (await listPlanMembers(plan.id)).filter((m) => m.status === 'active');
  const me = members.find((m) => m.id === profile.id);
  if (!me) notFound();

  return (
    <div>
      <PageHeader
        title="Edit expense"
        subtitle={
          <span>
            In <Link href={`/plans/${plan.id}`} className="text-primary hover:underline">{plan.name}</Link> · {plan.currency}
          </span>
        }
      />
      <ExpenseForm
        mode="edit"
        planId={plan.id}
        currency={plan.currency}
        meId={profile.id}
        members={members.map((m) => ({ id: m.id, name: m.display_name }))}
        values={{
          id: expense.id,
          description: expense.description,
          amountText: formatMinorPlain(toMinor(expense.amount_minor)),
          category: expense.category,
          splitType: expense.split_type,
          paidBy: expense.paid_by,
          expenseDate: expense.expense_date,
          notes: expense.notes ?? '',
          receiptPath: expense.receipt_path,
          participants: expense.expense_participants.map((p) => ({
            profileId: p.profile_id,
            amountText: formatMinorPlain(toMinor(p.share_amount_minor)),
            weight: p.share_weight ? String(p.share_weight) : '',
          })),
        }}
      />
    </div>
  );
}
