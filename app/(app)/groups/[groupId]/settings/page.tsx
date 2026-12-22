import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageProfile } from '@/lib/auth/guards';
import { getGroupWithMembers } from '@/lib/db/queries';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/domain/page-header';
import { ActionForm } from '@/components/domain/action-form';
import { archiveGroupAction, deleteGroupAction, updateGroupAction } from '@/lib/actions/groups';

export const dynamic = 'force-dynamic';

export default async function GroupSettingsPage({ params }: { params: { groupId: string } }) {
  const profile = await requirePageProfile(`/groups/${params.groupId}/settings`);
  const data = await getGroupWithMembers(params.groupId);
  if (!data) notFound();
  const { group, members } = data;
  const me = members.find((m) => m.id === profile.id);
  if (!me || (me.role !== 'owner' && me.role !== 'admin')) notFound();

  return (
    <div>
      <PageHeader
        title={`${group.emoji ?? ''} ${group.name} settings`}
        subtitle={<Link href={`/groups/${group.id}`} className="text-primary hover:underline">Back to the group</Link>}
      />

      <section className="max-w-xl space-y-4">
        <div className="rounded-xl border border-border p-4">
          <h2 className="mb-3 font-semibold">Details</h2>
          <ActionForm action={updateGroupAction} submitLabel="Save changes" size="sm">
            <input type="hidden" name="groupId" value={group.id} />
            <div className="space-y-1">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" defaultValue={group.name} required maxLength={100} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="emoji">Emoji</Label>
              <Input id="emoji" name="emoji" defaultValue={group.emoji ?? '🏝️'} maxLength={8} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" defaultValue={group.description ?? ''} rows={2} maxLength={500} />
            </div>
          </ActionForm>
        </div>

        <div className="rounded-xl border border-border p-4">
          <h2 className="mb-1 font-semibold">Archive</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Archiving hides the group from your dashboard but keeps every balance and expense.
          </p>
          <ActionForm action={archiveGroupAction} submitLabel={group.is_archived ? 'Restore group' : 'Archive group'} size="sm" variant="outline">
            <input type="hidden" name="groupId" value={group.id} />
            <input type="hidden" name="archive" value={group.is_archived ? 'false' : 'true'} />
          </ActionForm>
        </div>

        {me.role === 'owner' ? (
          <div className="rounded-xl border border-destructive/40 p-4">
            <h2 className="mb-1 font-semibold text-destructive">Danger zone</h2>
            <p className="mb-3 text-sm text-muted-foreground">
              Deleting removes every plan, expense and settlement in this group. It is blocked while any balance is unsettled.
              Type the group name to confirm.
            </p>
            <ActionForm action={deleteGroupAction} submitLabel="Delete this group" variant="destructive" size="sm">
              <input type="hidden" name="groupId" value={group.id} />
              <div className="space-y-1">
                <Label htmlFor="confirmation">Type &quot;{group.name}&quot;</Label>
                <Input id="confirmation" name="confirmation" required />
              </div>
            </ActionForm>
            <Button asChild variant="ghost" size="sm" className="mt-2">
              <Link href={`/groups/${group.id}`}>Cancel</Link>
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
