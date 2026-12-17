import { createHash } from 'node:crypto';
import { createTransactionSchema } from '@expense-tracker/shared';
import type { Env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { lockLedger } from '../../plugins/ledger-scope.js';
import type { Database } from '../../plugins/prisma.js';
import { createTransactionsRepo } from '../transactions/transactions.repo.js';
import { createTransactionsService } from '../transactions/transactions.service.js';

export type BankConnection = NonNullable<Env['SEPAY_LOCAL_CONNECTION']>;

export interface BankEvent {
  sourceId: string;
  bank: string;
  accountNumber: string;
  direction: 'in' | 'out';
  amount: string;
  occurredOn: string;
  note: string | null;
}

export async function importBankEvent(
  db: Database,
  provider: string,
  connection: BankConnection,
  event: BankEvent,
) {
  if (event.bank !== connection.bank || event.accountNumber !== connection.accountNumber)
    throw new AppError('NOT_FOUND', 404, 'Không tìm thấy kết nối ngân hàng.');
  if (event.direction !== 'out') return;

  const parsed = createTransactionSchema.safeParse({
    walletId: connection.walletId,
    categoryId: connection.categoryId,
    type: 'EXPENSE',
    amount: event.amount,
    occurredOn: event.occurredOn,
    note: event.note,
  });
  if (!parsed.success) throw new AppError('INVALID_WEBHOOK', 400, 'Nội dung webhook không hợp lệ.');

  const key = createHash('sha256')
    .update(JSON.stringify([provider, event.bank, event.accountNumber, event.sourceId]))
    .digest('hex');
  const { ledgerId, actorId } = connection;
  await db.$transaction(async (tx) => {
    await lockLedger(tx, ledgerId);
    const active = await tx.membership.findFirst({
      where: { ledgerId, userId: actorId, leftAt: null },
      select: { id: true },
    });
    if (!active) throw new AppError('NOT_FOUND', 404, 'Không tìm thấy sổ của kết nối.');
    await createTransactionsService(createTransactionsRepo(tx)).create(
      ledgerId,
      actorId,
      key,
      parsed.data,
      'BANK_OUTGOING_WEBHOOK',
    );
  });
}
