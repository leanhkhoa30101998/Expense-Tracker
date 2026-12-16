import { z } from 'zod';

import {
  colorSchema,
  currencySchema,
  hasChanges,
  iconSchema,
  idSchema,
  moneyStringSchema,
  nameSchema,
  storedMoneySchema,
  timestampSchema,
} from './common.js';

const fields = {
  name: nameSchema,
  currency: currencySchema,
  initialBalance: storedMoneySchema,
  color: colorSchema,
  icon: iconSchema.nullable().optional(),
  sortOrder: z.number().int().min(0).max(2147483647).optional(),
};
export const createWalletSchema = z.strictObject({
  ...fields,
  currency: currencySchema.default('VND'),
  initialBalance: storedMoneySchema.default('0'),
});
// PATCH uses the raw fields, so omitted initialBalance is never defaulted to zero.
export const updateWalletSchema = z
  .strictObject(fields)
  .partial()
  .refine(hasChanges, 'Cần ít nhất một thay đổi.');
export const walletReferenceSchema = z.strictObject({
  id: idSchema,
  name: nameSchema,
  color: z.string().nullable(),
  icon: z.string().nullable(),
  archivedAt: timestampSchema.nullable(),
});
export const walletSchema = walletReferenceSchema.extend({
  currency: currencySchema,
  initialBalance: storedMoneySchema,
  balance: moneyStringSchema,
  sortOrder: z.number().int().min(0),
  createdAt: timestampSchema,
});
export const archivedWalletsResponseSchema = z.strictObject({ wallets: z.array(walletSchema) });

export const walletsResponseSchema = z.strictObject({
  wallets: z.array(walletSchema),
  total: moneyStringSchema,
});

export type Wallet = z.output<typeof walletSchema>;
export type CreateWalletInput = z.output<typeof createWalletSchema>;
export type UpdateWalletInput = z.output<typeof updateWalletSchema>;
