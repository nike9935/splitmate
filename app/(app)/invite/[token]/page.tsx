import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageProfile } from '@/lib/auth/guards';
import { getInviteByToken, acceptInviteAction } from '@/lib/actions/invites';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ActionForm } from '@/components/domain/action-form';
import { PageHeader } from '@/components/domain/page-header';

export const dynamic = 'force-dynamic';

export default async function InvitePage({ params }: { params: { token: string } }) {
  const profile = await requirePageProfile(`/invite/${params.token}`);
  const invite = await getInviteByToken(params.token);
  if (!invite) notFound();

  const emailMismatch = Boolean(invite.email && profile.email && invite.email.toLowerCase() !== profile.email.toLowerCase());

  return (
    <div className="mx-auto max-w-lg">
      <PageHeader
        title={`You are invited to ${invite.targetName}`}
        subtitle={`Invited by ${invite.invitedBy ? 'a member' : 'someone'} · ${invite.memberNames.length} people already in`}
      />

      <div className="rounded-xl border border-border p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Badge tone={invite.status === 'pending' ? 'accent' : 'warning'}>{invite.status}</Badge>
          {invite.email ? <Badge tone="neutral">for {invite.email}</Badge> : null}
          {invite.groupId ? <Badge tone="neutral">group</Badge> : null}
          {invite.planId ? <Badge tone="neutral">plan</Badge> : null}
        </div>

        {invite.memberNames.length > 0 ? (
          <p className="mb-4 text-sm text-muted-foreground">Already in: {invite.memberNames.join(', ')}</p>
        ) : null}

        {invite.status !== 'pending' ? (
          <p className="text-sm text-muted-foreground">This invite is {invite.status}, so it can no longer be accepted.</p>
        ) : emailMismatch ? (
          <div className="space-y-3 text-sm">
            <p>
              This invite was sent to <span className="font-medium">{invite.email}</span>, but you are logged in as{' '}
              <span className="font-medium">{profile.email}</span>.
            </p>
            <p className="text-muted-foreground">
              Log in with the invited email to accept it. An admin can also attach this invite to your account if you own both addresses.
            </p>
          </div>
        ) : (
          <ActionForm action={acceptInviteAction} submitLabel="Join now" size="sm">
            <input type="hidden" name="token" value={params.token} />
          </ActionForm>
        )}
      </div>

      <div className="mt-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/dashboard">Back to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
