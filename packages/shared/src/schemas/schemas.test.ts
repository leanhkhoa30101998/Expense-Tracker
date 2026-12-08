import { describe, expect, it } from 'vitest';

import { MAX_INT64, MIN_INT64 } from '../money.js';
import {
  authResponseSchema,
  devLoginSchema,
  googleLoginSchema,
  refreshSchema,
  updateMeSchema,
} from './auth.js';
import { categoryOrderSchema, createCategorySchema, updateCategorySchema } from './category.js';
import {
  dateOnlySchema,
  moneyStringSchema,
  positiveAmountSchema,
  storedMoneySchema,
} from './common.js';
import { categoryReportQuerySchema, monthlyReportQuerySchema } from './report.js';
import { calendarQuerySchema, calendarResponseSchema } from './stats.js';
import {
  createTransactionSchema,
  transactionQuerySchema,
  updateTransactionSchema,
} from './transaction.js';
import { createTransferSchema } from './transfer.js';
import { createWalletSchema, updateWalletSchema } from './wallet.js';

const transaction = {
  walletId: 'wallet-a',
  categoryId: 'category-a',
  type: 'EXPENSE',
  amount: '500',
  occurredOn: '2026-12-31',
};
const transfer = {
  fromWalletId: 'wallet-a',
  toWalletId: 'wallet-b',
  amount: '500',
  occurredOn: '2026-12-31',
};

describe('money wire schemas', () => {
  it('enforces signed BIGINT boundaries for stored values but permits larger response aggregates', () => {
    expect(storedMoneySchema.parse(MIN_INT64.toString())).toBe(MIN_INT64.toString());
    expect(positiveAmountSchema.parse(MAX_INT64.toString())).toBe(MAX_INT64.toString());
    expect(storedMoneySchema.safeParse((MIN_INT64 - 1n).toString()).success).toBe(false);
    expect(storedMoneySchema.safeParse((MAX_INT64 + 1n).toString()).success).toBe(false);
    expect(positiveAmountSchema.safeParse((MAX_INT64 + 1n).toString()).success).toBe(false);
    const total = (MAX_INT64 * 2n).toString();
    expect(moneyStringSchema.parse(total)).toBe(total);
  });

  it.each([1000, 1000n, '1.000', '1e3', '01', '+1', '-0', ' 1', '1 ', '1\n', '1.0', '', null])(
    'rejects non-canonical JSON money: %s',
    (value) => {
      expect(storedMoneySchema.safeParse(value).success).toBe(false);
      expect(moneyStringSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each(['0', '-1', '0\n', '9'.repeat(10000)])(
    'rejects non-positive or oversized write amounts: %s',
    (amount) => {
      expect(createTransactionSchema.safeParse({ ...transaction, amount }).success).toBe(false);
      expect(createTransferSchema.safeParse({ ...transfer, amount }).success).toBe(false);
    },
  );
});

describe('v1 write payloads', () => {
  it('uses creation defaults without injecting them into PATCH', () => {
    expect(createWalletSchema.parse({ name: 'Chi tiêu' })).toMatchObject({
      currency: 'VND',
      initialBalance: '0',
    });
    expect(updateWalletSchema.parse({ name: 'Ví mới' })).toEqual({ name: 'Ví mới' });
    expect(updateWalletSchema.parse({ initialBalance: '-500' })).toEqual({
      initialBalance: '-500',
    });
    expect(updateTransactionSchema.parse({ note: null })).toEqual({ note: null });
  });

  it('accepts signed initial balance but only positive transaction/transfer amounts', () => {
    expect(createWalletSchema.parse({ name: 'Nợ', initialBalance: '-500' }).initialBalance).toBe(
      '-500',
    );
    expect(createTransactionSchema.parse(transaction).amount).toBe('500');
    expect(createTransferSchema.parse(transfer).amount).toBe('500');
    expect(
      createTransferSchema.safeParse({ ...transfer, toWalletId: transfer.fromWalletId }).success,
    ).toBe(true);
  });

  it.each([
    [createWalletSchema, { name: 'Ví' }],
    [updateWalletSchema, { name: 'Ví' }],
    [createCategorySchema, { type: 'EXPENSE', name: 'Ăn', icon: 'utensils' }],
    [updateCategorySchema, { name: 'Ăn' }],
    [createTransactionSchema, transaction],
    [updateTransactionSchema, { note: 'Sửa' }],
    [createTransferSchema, transfer],
    [googleLoginSchema, { idToken: 'token' }],
    [refreshSchema, {}],
    [devLoginSchema, {}],
    [updateMeSchema, { name: 'Tên' }],
  ] as const)(
    'rejects ownerId and internal soft-delete flags in write payloads',
    (schema, payload) => {
      expect(schema.safeParse({ ...payload, ownerId: 'other-user' }).success).toBe(false);
      expect(schema.safeParse({ ...payload, archivedAt: '2026-12-08T00:00:00Z' }).success).toBe(
        false,
      );
      expect(schema.safeParse({ ...payload, deletedAt: '2026-12-08T00:00:00Z' }).success).toBe(
        false,
      );
    },
  );

  it('rejects empty patches, unsupported currency, long notes and duplicate category ordering IDs', () => {
    expect(updateWalletSchema.safeParse({}).success).toBe(false);
    expect(updateWalletSchema.safeParse({ name: undefined }).success).toBe(false);
    expect(updateCategorySchema.safeParse({}).success).toBe(false);
    expect(updateTransactionSchema.safeParse({}).success).toBe(false);
    expect(createWalletSchema.safeParse({ name: 'Ví', currency: 'USD' }).success).toBe(false);
    expect(
      createTransactionSchema.safeParse({ ...transaction, note: 'a'.repeat(501) }).success,
    ).toBe(false);
    expect(
      categoryOrderSchema.safeParse([
        { id: 'a', sortOrder: 0 },
        { id: 'a', sortOrder: 1 },
      ]).success,
    ).toBe(false);
  });

  it('validates timezone values', () => {
    expect(updateMeSchema.safeParse({ timezone: 'Asia/Ho_Chi_Minh' }).success).toBe(true);
    expect(updateMeSchema.safeParse({ timezone: 'Moon/Sea' }).success).toBe(false);
    expect(updateMeSchema.safeParse({ avatarUrl: 'https://example.com/avatar.png' }).success).toBe(
      true,
    );
    expect(updateMeSchema.safeParse({ avatarUrl: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('accepts web and native auth responses but no unknown token fields', () => {
    const user = {
      id: 'user-a',
      email: 'a@example.com',
      name: 'A',
      avatarUrl: null,
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2026-12-08T00:00:00.000Z',
    };
    expect(authResponseSchema.safeParse({ user }).success).toBe(true);
    expect(
      authResponseSchema.safeParse({ user, accessToken: 'a', refreshToken: 'r' }).success,
    ).toBe(true);
    expect(authResponseSchema.safeParse({ user, refreshTokenHash: 'h' }).success).toBe(false);
    expect(devLoginSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });
});

describe('v1 filters and calendar response', () => {
  it('normalizes HTTP query numbers and preserves absent month for whole-year reports', () => {
    expect(
      transactionQuerySchema.parse({ from: '2026-12-01', to: '2026-12-31', limit: '25' }).limit,
    ).toBe(25);
    expect(transactionQuerySchema.parse({}).limit).toBe(50);
    expect(categoryReportQuerySchema.parse({ type: 'EXPENSE', year: '2026' })).toEqual({
      type: 'EXPENSE',
      year: 2026,
    });
    expect(
      categoryReportQuerySchema.parse({ type: 'INCOME', year: '2026', month: '12' }).month,
    ).toBe(12);
    expect(monthlyReportQuerySchema.parse({ type: 'EXPENSE', year: '2026' }).year).toBe(2026);
  });

  it('rejects invalid date ranges, calendar months and query integers', () => {
    expect(transactionQuerySchema.safeParse({ from: '2026-12-31', to: '2026-12-01' }).success).toBe(
      false,
    );
    expect(transactionQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(transactionQuerySchema.safeParse({ limit: true }).success).toBe(false);
    expect(transactionQuerySchema.safeParse({ limit: '25\n' }).success).toBe(false);
    expect(calendarQuerySchema.safeParse({ month: '2026-13' }).success).toBe(false);
    expect(
      categoryReportQuerySchema.safeParse({ type: 'EXPENSE', year: '2026', month: '0' }).success,
    ).toBe(false);
    expect(categoryReportQuerySchema.safeParse({ type: 'EXPENSE', year: '0000' }).success).toBe(
      false,
    );
    expect(categoryReportQuerySchema.safeParse({ type: 'EXPENSE', year: '2026\n' }).success).toBe(
      false,
    );
    expect(dateOnlySchema.safeParse('1900-02-29').success).toBe(false);
  });

  it('accepts canonical string totals beyond BIGINT but rejects numeric amounts', () => {
    const total = (MAX_INT64 * 2n).toString();
    expect(
      calendarResponseSchema.safeParse({ days: [], totals: { expense: total, income: '0' } })
        .success,
    ).toBe(true);
    expect(
      calendarResponseSchema.safeParse({ days: [], totals: { expense: 500, income: '0' } }).success,
    ).toBe(false);
  });
});
