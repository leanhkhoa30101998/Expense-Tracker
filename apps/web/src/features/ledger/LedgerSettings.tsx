import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ResponsiveSheet } from '@/components/layout/ResponsiveSheet';
import { ApiError } from '@/lib/api-client';
import { ledgerVi, vi } from '@/lib/i18n/vi';
import { platform } from '@/platform';
import { useLedgerInvitations, useLeaveLedger, useRemoveLedgerMember } from './api';
import { useLedgerContext } from './context';

export function LedgerSettings() {
  const active = useLedgerContext();
  const invitations = useLedgerInvitations();
  const leave = useLeaveLedger();
  const remove = useRemoveLedgerMember();
  const [removeTarget, setRemoveTarget] = useState<{ userId: string; name: string }>();
  const removeButton = useRef<HTMLButtonElement>(null);
  const [email, setEmail] = useState('');
  const [link, setLink] = useState<{ id: string; url: string }>();
  const [copyStatus, setCopyStatus] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const leaveButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  if (!active) return null;
  const ownerId = active.ledger.members[0]?.userId;
  const isOwner = ownerId === active.ledger.viewerId;
  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (invitations.create.isPending) return;
    setCopyStatus('');
    setLink(undefined);
    try {
      const created = await invitations.create.mutateAsync(email);
      setLink({ id: created.id, url: platform.invitationLink(created.token) });
      setEmail('');
    } catch {
      // Keep the email editable and show the server message.
    }
  };
  const copyLink = async () => {
    if (!link) return;
    try {
      await platform.copyText(link.url);
      setCopyStatus(ledgerVi.copied);
    } catch {
      setCopyStatus(ledgerVi.copyFailed);
    }
  };
  const issue = invitations.create.error ?? invitations.revoke.error;
  return (
    <section className="settings-card space-y-3" aria-labelledby={id}>
      <h2 id={id}>{ledgerVi.members}</h2>
      <ul className="space-y-1">
        {active.ledger.members.map((member) => (
          <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {member.name}
              {member.userId === active.ledger.viewerId ? ` (${ledgerVi.me})` : ''}
              {member.userId === ownerId ? ' · Chủ sổ' : ''}
            </span>
            {isOwner && member.userId !== ownerId && (
              <Button
                type="button"
                variant="outline"
                aria-label={`Mời ${member.name} rời sổ`}
                onClick={(event) => {
                  removeButton.current = event.currentTarget;
                  remove.reset();
                  setRemoveTarget(member);
                }}
              >
                Mời rời sổ
              </Button>
            )}
          </li>
        ))}
      </ul>
      <form className="grid gap-2" onSubmit={(event) => void invite(event)}>
        <label htmlFor={`${id}-email`}>{ledgerVi.inviteEmail}</label>
        <input
          className="min-h-11 min-w-0 rounded-md border px-3"
          id={`${id}-email`}
          type="email"
          required
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button type="submit" disabled={invitations.create.isPending}>
          {ledgerVi.createInvite}
        </Button>
      </form>
      {link && (
        <div className="grid gap-2">
          <label htmlFor={`${id}-link`}>{ledgerVi.invitationLink}</label>
          <input
            className="min-h-11 min-w-0 rounded-md border px-3"
            id={`${id}-link`}
            readOnly
            value={link.url}
          />
          <Button type="button" variant="outline" onClick={() => void copyLink()}>
            {ledgerVi.copyLink}
          </Button>
          {copyStatus && <p role="status">{copyStatus}</p>}
        </div>
      )}
      {invitations.query.isError && <p role="alert">{ledgerVi.invitationActionFailed}</p>}
      <ul className="space-y-2">
        {invitations.query.data?.invitations.map((invitation) => (
          <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-all">{invitation.email}</span>
            <Button
              type="button"
              variant="outline"
              disabled={invitations.revoke.isPending}
              onClick={() => {
                void invitations.revoke
                  .mutateAsync(invitation.id)
                  .then(() => {
                    if (link?.id === invitation.id) setLink(undefined);
                  })
                  .catch(() => {});
              }}
            >
              {ledgerVi.revoke}
            </Button>
          </li>
        ))}
      </ul>
      {issue && (
        <p role="alert">
          {issue instanceof ApiError ? issue.message : ledgerVi.invitationActionFailed}
        </p>
      )}
      {active.ledger.members.length > 1 && (
        <Button
          type="button"
          variant="outline"
          ref={leaveButton}
          onClick={() => setConfirmLeave(true)}
        >
          {ledgerVi.leave}
        </Button>
      )}
      <ResponsiveSheet
        open={removeTarget !== undefined}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setRemoveTarget(undefined);
        }}
        returnFocusRef={removeButton}
        title={`Mời ${removeTarget?.name ?? ''} rời sổ`}
        description="Thành viên này sẽ giữ các khoản họ đã ghi. Họ sẽ mất quyền xem và sửa các khoản còn lại trong sổ."
      >
        <div className="grid gap-3">
          {remove.isError && (
            <p role="alert">
              {remove.error instanceof ApiError
                ? remove.error.message
                : ledgerVi.invitationActionFailed}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={remove.isPending}
            onClick={() => setRemoveTarget(undefined)}
          >
            {vi.cancel}
          </Button>
          <Button
            type="button"
            disabled={remove.isPending}
            onClick={() => {
              if (removeTarget)
                remove.mutate(removeTarget.userId, { onSuccess: () => setRemoveTarget(undefined) });
            }}
          >
            Xác nhận
          </Button>
        </div>
      </ResponsiveSheet>
      <ResponsiveSheet
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        returnFocusRef={leaveButton}
        title={ledgerVi.leave}
        description={ledgerVi.leaveDescription}
      >
        <div className="grid gap-3">
          {leave.isError && (
            <p role="alert">
              {leave.error instanceof ApiError
                ? leave.error.message
                : ledgerVi.invitationActionFailed}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={leave.isPending}
            onClick={() => setConfirmLeave(false)}
          >
            {vi.cancel}
          </Button>
          <Button type="button" disabled={leave.isPending} onClick={() => leave.mutate()}>
            {ledgerVi.confirmLeave}
          </Button>
        </div>
      </ResponsiveSheet>
    </section>
  );
}
