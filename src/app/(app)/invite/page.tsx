import type { Metadata } from 'next';
import { Card, EmptyState, LinkButton, PageHeader } from '@/ui';
import { getServices } from '@/app/_data';
import { AcceptInvite } from './AcceptInvite';

export const metadata: Metadata = { title: 'Join organisation', robots: { index: false } };

const ROLE_COPY: Record<string, string> = {
  viewer: 'View sites, issues and history. Viewers cannot change anything.',
  member: 'Triage issues, edit watchlists and notification preferences.',
  admin: 'Everything a member can do, plus manage sites, members and billing.',
};

/** Invitation landing page. A signed-out visitor is sent to log in or sign up first and returns here (next). */
export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const token = (await searchParams).token ?? '';
  const { members } = await getServices(`/invite?token=${encodeURIComponent(token)}`);
  const invite = token ? await members.preview(token) : null;
  return (
    <>
      <PageHeader title="Join organisation" />
      {invite ? (
        <Card>
          <AcceptInvite
            token={token}
            orgName={invite.orgName}
            role={invite.role}
            roleCopy={ROLE_COPY[invite.role] ?? ''}
            expiresAt={invite.expiresAt}
          />
        </Card>
      ) : (
        <Card>
          <EmptyState title="This invitation can't be used" illustration="nomatch">
            It may have expired, been revoked, or been sent to a different email address. Ask the
            person who invited you to send a new one, and make sure you are signed in with the
            address it was sent to.
            <p>
              <LinkButton href="/sites">Go to your sites</LinkButton>
            </p>
          </EmptyState>
        </Card>
      )}
    </>
  );
}
