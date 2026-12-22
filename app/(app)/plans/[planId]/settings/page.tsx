import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageProfile } from '@/lib/auth/guards';
import { getPlan, listPlanMembers, getGroupWithMembers, getShareLink, getProfileMap } from '@/lib/db/queries';
import { appUrl } from '@/lib/env';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/domain/page-header';
import { ActionForm, InlineActionForm } from '@/components/domain/action-form';
import { SharePanel } from '@/components/domain/share-panel';
import { addPlanMemberAction, deletePlanAction, removePlanMemberAction, setPlanStatusAction, updatePlanAction } from '@/lib/actions/plans';

export const dynamic = 'force-dynamic';

export default async function PlanSettingsPage({ params }: { params: { planId: string } }) {
  const profile = await requirePageProfile(`/plans/${params.planId}/settings`);
  const plan = await getPlan(params.planId);
  if (!plan) notFound();

  const [members, shareLink] = await Promise.all([listPlanMembers(plan.id), getShareLink(plan.id)]);
  const me = members.find((m) => m.id === profile.id && m.status === 'active');
  if (!me) notFound();

  const isAdmin = me.role === 'owner' || me.role === 'admin';
  const group = plan.group_id ? await getGroupWithMembers(plan.group_id) : null;
  const groupMembers = group ? group.members.filter((m) => m.status === 'active' && !members.some((pm) => pm.id === m.id)) : [];
  const profiles = await getProfileMap(members.map((m) => m.id));

  return (
    <div>
      <PageHeader
        title={`${plan.name} settings`}
        subtitle={<Link href={`/plans/${plan.id}`} className="text-primary hover:underline">Back to the plan</Link>}
      />

      <div className="max-w-xl space-y-4">
        {isAdmin ? (
          <section className="rounded-xl border border-border p-4">
            <h2 className="mb-3 font-semibold">Details</h2>
            <ActionForm action={updatePlanAction} submitLabel="Save changes" size="sm">
              <input type="hidden" name="planId" value={plan.id} />
              <div className="space-y-1">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" defaultValue={plan.name} required maxLength={120} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="description">Description</Label>
                <Textarea id="description" name="description" defaultValue={plan.description ?? ''} rows={2} maxLength={500} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="startDate">Start</Label>
                  <Input id="startDate" name="startDate" type="date" defaultValue={plan.start_date ?? ''} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="endDate">End</Label>
                  <Input id="endDate" name="endDate" type="date" defaultValue={plan.end_date ?? ''} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="simplifyDebts" defaultChecked={plan.simplify_debts} className="h-4 w-4" />
                Simplify debts by default
              </label>
            </ActionForm>
          </section>
        ) : null}

        <section id="share" className="rounded-xl border border-border p-4">
          <h2 className="mb-1 font-semibold">Public share link</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Read-only. No login needed, no emails shown, no way to edit.
          </p>
          {isAdmin ? (
            <SharePanel
              planId={plan.id}
              url={shareLink ? appUrl(`/p/${shareLink.token}`) : null}
              viewCount={shareLink?.view_count ?? 0}
              lastViewedAt={shareLink?.last_viewed_at ?? null}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Only plan admins can manage the share link.</p>
          )}
        </section>

        <section className="rounded-xl border border-border p-4">
          <h2 className="mb-3 font-semibold">Members</h2>
          <ul className="divide-y divide-border">
            {members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  {member.display_name}
                  <span className="ml-1 text-xs text-muted-foreground">({member.role}, {member.status})</span>
                </span>
                {isAdmin && member.id !== plan.created_by ? (
                  <InlineActionForm
                    action={removePlanMemberAction}
                    fields={{ planId: plan.id, profileId: member.id }}
                    label="Remove"
                    variant="ghost"
                    size="sm"
                    confirm="Remove this member from the plan?"
                  />
                ) : null}
              </li>
            ))}
          </ul>
          {isAdmin && groupMembers.length > 0 ? (
            <div className="mt-3 space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Add from the group</p>
              <ActionForm action={addPlanMemberAction} submitLabel="Add member" size="sm" variant="outline">
                <input type="hidden" name="planId" value={plan.id} />
                <Select name="profileId" aria-label="Group member">
                  {groupMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </Select>
              </ActionForm>
            </div>
          ) : null}
          <p className="mt-2 text-xs text-muted-foreground">
            {profiles.size} people have touched this plan.
          </p>
        </section>

        {isAdmin ? (
          <section className="rounded-xl border border-border p-4">
            <h2 className="mb-2 font-semibold">Status</h2>
            <div className="flex flex-wrap gap-2">
              <InlineActionForm action={setPlanStatusAction} fields={{ planId: plan.id, status: 'active' }} label="Mark active" variant="outline" size="sm" />
              <InlineActionForm action={setPlanStatusAction} fields={{ planId: plan.id, status: 'settled' }} label="Mark settled" variant="outline" size="sm" />
              <InlineActionForm action={setPlanStatusAction} fields={{ planId: plan.id, status: 'archived' }} label="Archive" variant="outline" size="sm" />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Current status: {plan.status}. Archived plans with a live debt still count in group totals.</p>
          </section>
        ) : null}

        {me.role === 'owner' ? (
          <section className="rounded-xl border border-destructive/40 p-4">
            <h2 className="mb-1 font-semibold text-destructive">Delete this plan</h2>
            <p className="mb-3 text-sm text-muted-foreground">
              Every expense and settlement in this plan is removed. Type the plan name to confirm.
            </p>
            <ActionForm action={deletePlanAction} submitLabel="Delete plan" variant="destructive" size="sm">
              <input type="hidden" name="planId" value={plan.id} />
              <div className="space-y-1">
                <Label htmlFor="confirmation">Type &quot;{plan.name}&quot;</Label>
                <Input id="confirmation" name="confirmation" required />
              </div>
            </ActionForm>
            <Button asChild variant="ghost" size="sm" className="mt-2">
              <Link href={`/plans/${plan.id}`}>Cancel</Link>
            </Button>
          </section>
        ) : null}
      </div>
    </div>
  );
}
