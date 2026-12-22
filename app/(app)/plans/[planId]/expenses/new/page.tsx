import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageProfile } from '@/lib/auth/guards';
import { getPlan, listPlanMembers, getExpense } from '@/lib/db/queries';
import { formatMinorPlain, toMinor } from '@/lib/domain/money';
import { PageHeader } from '@/components/domain/page-header';
import { ExpenseForm } from '@/components/domain/expense-form';

export const dynamic = 'force-dynamic';

export default async function NewExpensePage({
  params,
  searchParams,
}: {
  params: { planId: string };
  searchParams: { from?: string };
}) {
  const profile = await requirePageProfile(`/plans/${params.planId}/expenses/new`);
  const plan = await getPlan(params.planId);
  if (!plan) notFound();

  const members = (await listPlanMembers(plan.id)).filter((m) => m.status === 'active');
  if (!members.some((m) => m.id === profile.id)) notFound();
  if (plan.status !== 'active') {
    return (
      <div>
        <PageHeader title="Plan is not active" subtitle={`"${plan.name}" is ${plan.status}, so no new expenses can be added.`} />
        <Link href={`/plans/${plan.id}`} className="text-primary hover:underline">
          Back to the plan
        </Link>
      </div>
    );
  }

  const duplicate = searchParams.from ? await getExpense(searchParams.from) : null;

  return (
    <div>
      <PageHeader
        title="Add an expense"
        subtitle={
          <span>
            In <Link href={`/plans/${plan.id}`} className="text-primary hover:underline">{plan.name}</Link> · {plan.currency}
          </span>
        }
      />
      <ExpenseForm
        mode="create"
        planId={plan.id}
        currency={plan.currency}
        meId={profile.id}
        members={members.map((m) => ({ id: m.id, name: m.display_name }))}
        values={
          duplicate
            ? {
                description: duplicate.description,
                amountText: formatMinorPlain(toMinor(duplicate.amount_minor)),
                category: duplicate.category,
                splitType: duplicate.split_type,
                paidBy: duplicate.paid_by,
                expenseDate: new Date().toISOString().slice(0, 10),
                notes: duplicate.notes ?? '',
                receiptPath: null,
                participants: duplicate.expense_participants.map((p) => ({
                  profileId: p.profile_id,
                  amountText: formatMinorPlain(toMinor(p.share_amount_minor)),
                  weight: p.share_weight ? String(p.share_weight) : '',
                })),
              }
            : undefined
        }
      />
    </div>
  );
}
