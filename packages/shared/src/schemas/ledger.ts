import { z } from 'zod';
import { idSchema, timestampSchema } from './common.js';

const emailSchema = z.email().max(254);
const invitationTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const ledgerSchema = z.strictObject({
  id: idSchema,
  viewerId: idSchema,
  requiresWriteScope: z.boolean(),
  members: z.array(
    z.strictObject({ userId: idSchema, name: z.string(), joinedAt: timestampSchema }),
  ),
});

export const ledgerInvitationSchema = z.strictObject({
  id: idSchema,
  email: emailSchema,
  expiresAt: timestampSchema,
  createdAt: timestampSchema,
});

export const createLedgerInvitationSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(emailSchema),
});
export const createdLedgerInvitationSchema = ledgerInvitationSchema.extend({
  token: invitationTokenSchema,
});
export const ledgerInvitationsSchema = z.strictObject({
  invitations: z.array(ledgerInvitationSchema),
});
export const acceptLedgerInvitationSchema = z.strictObject({ token: invitationTokenSchema });

export type Ledger = z.infer<typeof ledgerSchema>;
export type LedgerInvitation = z.infer<typeof ledgerInvitationSchema>;
