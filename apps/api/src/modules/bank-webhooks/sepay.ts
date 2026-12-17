import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';

const payloadSchema = z.object({
  id: z.number().int().positive(),
  gateway: z.string().trim().min(1).max(100),
  accountNumber: z.string().min(1).max(128),
  transferType: z.enum(['in', 'out']),
  transferAmount: z.number().int().positive(),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/),
  content: z.string().max(500).nullable().optional(),
});

export function verifySePay(raw: Buffer, timestamp: unknown, signature: unknown, secret: string) {
  if (
    typeof timestamp !== 'string' ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300 ||
    typeof signature !== 'string' ||
    !/^sha256=[a-f0-9]{64}$/.test(signature)
  ) {
    return false;
  }
  const expected = createHmac('sha256', secret)
    .update(timestamp + '.')
    .update(raw)
    .digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'));
}

export function parseSePay(raw: Buffer) {
  let json: unknown;
  try {
    json = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new AppError('INVALID_WEBHOOK', 400, 'Nội dung webhook không hợp lệ.');
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) throw new AppError('INVALID_WEBHOOK', 400, 'Nội dung webhook không hợp lệ.');
  const payload = parsed.data;
  return {
    sourceId: String(payload.id),
    bank: payload.gateway.toUpperCase(),
    accountNumber: payload.accountNumber,
    direction: payload.transferType,
    amount: String(payload.transferAmount),
    occurredOn: payload.transactionDate.slice(0, 10),
    note: payload.content ?? null,
  };
}
