import { createHash, randomBytes } from 'node:crypto';

import type { LedgerInvitation } from '@expense-tracker/shared';

import { AppError } from '../../lib/errors.js';
import { lockLedger } from '../../plugins/ledger-scope.js';
import {
  activeMembership,
  createInvitation,
  createLedger,
  createMembership,
  findInvitation,
  findInvitationByToken,
  findInvitations,
  findInvitedUser,
  ledgerDto,
  loadInvitation,
  loadInvitedUser,
  lockMembership,
  mergeLedgers,
  splitLedger,
  updateInvitation,
  updateInvitations,
  updateLedger,
  updateMembership,
  type LedgerRepo,
} from './ledger.repo.js';

const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function invitationMissing() {
  return new AppError('INVITATION_NOT_FOUND', 404, 'Không tìm thấy lời mời còn hiệu lực.');
}

function scopeChanged() {
  return new AppError('LEDGER_SCOPE_CHANGED', 409, 'Sổ đang dùng đã thay đổi. Vui lòng tải lại.');
}

function invitationDto(row: {
  id: string;
  email: string;
  createdAt: Date;
  expiresAt: Date;
}): LedgerInvitation {
  return {
    id: row.id,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

function verifyScope(expected: string | string[] | undefined, id: string, required: boolean) {
  if (expected !== id && (expected !== undefined || required)) throw scopeChanged();
}

export function createLedgerService(repo: LedgerRepo) {
  return {
    read(userId: string) {
      return repo.transaction(async (tx) => {
        const membership = await lockMembership(tx, userId, false);
        return ledgerDto(tx, membership.ledgerId, userId);
      });
    },
    listInvitations(userId: string) {
      return repo.transaction(async (tx) => {
        const membership = await lockMembership(tx, userId, false);
        const rows = await findInvitations(tx, {
          where: {
            issuerMembershipId: membership.id,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        });
        return { invitations: rows.map(invitationDto) };
      });
    },
    invite(userId: string, expected: string | string[] | undefined, email: string) {
      return repo.transaction(async (tx) => {
        const membership = await lockMembership(tx, userId, true);
        const ledger = await ledgerDto(tx, membership.ledgerId, userId);
        verifyScope(expected, ledger.id, ledger.requiresWriteScope);
        const invitedUser = await findInvitedUser(tx, {
          where: { email: { equals: email, mode: 'insensitive' } },
        });
        if (invitedUser && ledger.members.some((member) => member.userId === invitedUser.id)) {
          throw new AppError('ALREADY_MEMBER', 409, 'Người này đã ở trong sổ.');
        }
        const now = new Date();
        const duplicate = await findInvitation(tx, {
          where: {
            issuerMembershipId: membership.id,
            email,
            expiresAt: { gt: now },
            acceptedAt: null,
            revokedAt: null,
          },
          select: { id: true },
        });
        if (duplicate) throw new AppError('INVITATION_EXISTS', 409, 'Đã có lời mời còn hiệu lực.');
        const token = randomBytes(32).toString('base64url');
        const row = await createInvitation(tx, {
          data: {
            ledgerId: ledger.id,
            issuerMembershipId: membership.id,
            email,
            tokenHash: hashToken(token),
            expiresAt: new Date(now.getTime() + invitationLifetimeMs),
          },
        });
        return { ...invitationDto(row), token };
      });
    },
    revoke(userId: string, expected: string | string[] | undefined, id: string) {
      return repo.transaction(async (tx) => {
        const membership = await lockMembership(tx, userId, true);
        const ledger = await ledgerDto(tx, membership.ledgerId, userId);
        verifyScope(expected, ledger.id, ledger.requiresWriteScope);
        const result = await updateInvitations(tx, {
          where: { id, issuerMembershipId: membership.id, acceptedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (!result.count) throw invitationMissing();
      });
    },
    accept(userId: string, expected: string | string[] | undefined, token: string) {
      return repo.transaction(async (tx) => {
        const tokenHash = hashToken(token);
        const before = await activeMembership(tx, userId);
        const found = await findInvitationByToken(tx, { where: { tokenHash } });
        if (!found) throw invitationMissing();
        for (const id of [...new Set([before.ledgerId, found.ledgerId])].sort())
          await lockLedger(tx, id, true);
        const current = await activeMembership(tx, userId);
        const invite = await loadInvitation(tx, {
          where: { tokenHash },
          include: { issuer: true },
        });
        const account = await loadInvitedUser(tx, {
          where: { id: userId },
          select: { email: true },
        });
        if (invite.email !== account.email.trim().toLowerCase()) throw invitationMissing();
        if (invite.acceptedMembershipId === current.id && current.ledgerId === invite.ledgerId) {
          return ledgerDto(tx, current.ledgerId, userId);
        }
        if (current.id !== before.id || current.ledgerId !== before.ledgerId) throw scopeChanged();
        const source = await ledgerDto(tx, current.ledgerId, userId);
        verifyScope(expected, source.id, source.requiresWriteScope);
        const now = new Date();
        if (
          invite.acceptedAt ||
          invite.revokedAt ||
          invite.expiresAt <= now ||
          invite.issuer.leftAt ||
          invite.issuer.ledgerId !== invite.ledgerId
        )
          throw invitationMissing();
        if (source.id === invite.ledgerId)
          throw new AppError('ALREADY_MEMBER', 409, 'Bạn đã ở trong sổ.');
        if (source.members.length !== 1) {
          throw new AppError(
            'LEDGER_NOT_SOLO',
            409,
            'Bạn cần rời nhóm hiện tại trước khi tham gia.',
          );
        }
        await mergeLedgers(tx, source.id, invite.ledgerId);
        await updateMembership(tx, { where: { id: current.id }, data: { leftAt: now } });
        const next = await createMembership(tx, { data: { userId, ledgerId: invite.ledgerId } });
        await updateLedger(tx, {
          where: { id: invite.ledgerId },
          data: { requiresWriteScope: true },
        });
        await updateInvitation(tx, {
          where: { id: invite.id },
          data: { acceptedAt: now, acceptedMembershipId: next.id },
        });
        return ledgerDto(tx, invite.ledgerId, userId);
      });
    },
    leave(userId: string, expected: string | string[] | undefined) {
      return repo.transaction(async (tx) => {
        const membership = await lockMembership(tx, userId, true);
        const source = await ledgerDto(tx, membership.ledgerId, userId);
        verifyScope(expected, source.id, source.requiresWriteScope);
        if (source.members.length < 2)
          throw new AppError('LEDGER_ALREADY_SOLO', 409, 'Bạn đang dùng sổ một mình.');
        const now = new Date();
        const target = await createLedger(tx, { data: { requiresWriteScope: true } });
        await splitLedger(tx, source.id, target.id, userId, now);
        await updateMembership(tx, { where: { id: membership.id }, data: { leftAt: now } });
        await createMembership(tx, { data: { userId, ledgerId: target.id } });
        return ledgerDto(tx, target.id, userId);
      });
    },
  };
}

export type LedgerService = ReturnType<typeof createLedgerService>;
