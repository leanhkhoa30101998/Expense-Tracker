import { useId, useRef, useState, type RefObject } from 'react';
import { ArrowDownUp, ArrowRight } from 'lucide-react';
import {
  createTransferSchema,
  parseVnd,
  formatVnd,
  type CreateTransferInput,
} from '@expense-tracker/shared';
import { useWallets } from '@/features/wallets/api';
import { useMe } from '@/features/auth/api';
import { useCreateTransfer } from '@/features/transfers/api';
import { platform } from '@/platform';
import { vi } from '@/lib/i18n/vi';
import { AmountInput } from './AmountInput';
import { AsyncState } from './AsyncState';
import { ResponsiveSheet } from './layout/ResponsiveSheet';
import { Button } from './ui/button';

/** State and mutation intentionally live above the Drawer/Dialog branch. */
export function TransferForm({
  open,
  onClose,
  onSaved,
  returnFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  const id = useId(),
    query = useWallets(open),
    me = useMe(open),
    create = useCreateTransfer();
  const wallets = (query.data?.wallets ?? []).filter((wallet) => !wallet.archivedAt);
  const [fromId, setFrom] = useState(''),
    [toId, setTo] = useState(''),
    [amount, setAmount] = useState(''),
    [note, setNote] = useState(''),
    [date, setDate] = useState(() => platform.today(me.data?.timezone));
  const from = fromId || wallets[0]?.id || '',
    to = toId || wallets[1]?.id || '';
  const source = wallets.find((wallet) => wallet.id === from),
    destination = wallets.find((wallet) => wallet.id === to);
  const [errors, setErrors] = useState<Partial<Record<keyof CreateTransferInput, string>>>({});
  const attempt = useRef<{ payload: string; key: string } | null>(null),
    busy = useRef(false);
  const unavailable = query.isPending || query.isError || wallets.length < 2;
  async function submit() {
    if (busy.current) return;
    let money: string;
    try {
      if (!/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(amount)) throw new Error();
      money = parseVnd(amount).toString();
    } catch {
      setErrors({ amount: vi.invalidAmount });
      return;
    }
    const parsed = createTransferSchema.safeParse({
      fromWalletId: from,
      toWalletId: to,
      amount: money,
      occurredOn: date,
      note: note || null,
    });
    if (!parsed.success) {
      const next: Partial<Record<keyof CreateTransferInput, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof CreateTransferInput;
        next[field] =
          field === 'amount'
            ? vi.invalidAmount
            : field === 'occurredOn' || field === 'note'
              ? vi.checkField(field)
              : vi.transferChooseWallet;
      }
      setErrors(next);
      return;
    }
    if (from === to) {
      setErrors({ toWalletId: vi.transferSameWallet });
      return;
    }
    if (unavailable || !source || !destination) {
      setErrors({ fromWalletId: vi.transferChooseWallet });
      return;
    }
    setErrors({});
    busy.current = true;
    try {
      const payload = JSON.stringify(parsed.data);
      if (attempt.current?.payload !== payload)
        attempt.current = { payload, key: platform.createIdempotencyKey() };
      await create.mutateAsync({ input: parsed.data, key: attempt.current.key });
      attempt.current = null;
      onSaved();
    } catch {
      /* Keep the exact draft and key for an uncertain response. */
    } finally {
      busy.current = false;
    }
  }
  const error = (field: keyof CreateTransferInput) =>
    errors[field] && (
      <p role="alert" id={`${id}-${field}-error`} className="field-error">
        {errors[field]}
      </p>
    );
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
      returnFocusRef={returnFocusRef}
      title={vi.transferWallets}
      description={vi.transferDescription}
    >
      <form
        className="transaction-edit-form transfer-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={create.isPending}>
          {query.isPending ? (
            <AsyncState kind="loading" title={vi.loadingWallets} />
          ) : query.isError ? (
            <AsyncState
              kind="error"
              title={vi.walletsFailed}
              onRetry={() => {
                void query.refetch();
              }}
            />
          ) : wallets.length < 2 ? (
            <AsyncState
              kind="empty"
              title={vi.transferNeedsWallets}
              description={vi.transferNeedsWalletsDescription}
            />
          ) : (
            <>
              <div className="transfer-wallets">
                <div>
                  <label htmlFor={`${id}-from`}>{vi.transferFrom}</label>
                  <select
                    id={`${id}-from`}
                    value={from}
                    onChange={(event) => setFrom(event.target.value)}
                    aria-invalid={!!errors.fromWalletId}
                    aria-describedby={`${id}-from-balance${errors.fromWalletId ? ` ${id}-fromWalletId-error` : ''}`}
                  >
                    {!source && <option value={from}>{vi.transferChooseWallet}</option>}
                    {wallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>
                        {wallet.name}
                      </option>
                    ))}
                  </select>
                  {source && (
                    <p className="transfer-current-balance" id={`${id}-from-balance`}>
                      {vi.currentBalance}
                      <strong className={BigInt(source.balance) < 0n ? 'negative-balance' : ''}>
                        {formatVnd(BigInt(source.balance))}
                      </strong>
                    </p>
                  )}
                  {error('fromWalletId')}
                </div>
                <Button
                  type="button"
                  className="transfer-swap"
                  variant="outline"
                  aria-label={vi.transferSwap}
                  onClick={() => {
                    setFrom(to);
                    setTo(from);
                  }}
                >
                  <ArrowDownUp aria-hidden="true" size={19} />
                </Button>
                <div>
                  <label htmlFor={`${id}-to`}>{vi.transferTo}</label>
                  <select
                    id={`${id}-to`}
                    value={to}
                    onChange={(event) => setTo(event.target.value)}
                    aria-invalid={!!errors.toWalletId}
                    aria-describedby={`${id}-to-balance${errors.toWalletId ? ` ${id}-toWalletId-error` : ''}`}
                  >
                    {!destination && <option value={to}>{vi.transferChooseWallet}</option>}
                    {wallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>
                        {wallet.name}
                      </option>
                    ))}
                  </select>
                  {destination && (
                    <p className="transfer-current-balance" id={`${id}-to-balance`}>
                      {vi.currentBalance}
                      <strong
                        className={BigInt(destination.balance) < 0n ? 'negative-balance' : ''}
                      >
                        {formatVnd(BigInt(destination.balance))}
                      </strong>
                    </p>
                  )}
                  {error('toWalletId')}
                </div>
              </div>
              <div className="transfer-explanation">
                <ArrowRight aria-hidden="true" size={17} />
                <p>{vi.transferPreservesTotals}</p>
              </div>
            </>
          )}
          <label htmlFor={`${id}-amount`}>{vi.amount}</label>
          <AmountInput
            id={`${id}-amount`}
            value={amount}
            onValueChange={setAmount}
            placeholder="0"
            aria-invalid={!!errors.amount}
            aria-describedby={errors.amount ? `${id}-amount-error` : undefined}
          />
          {error('amount')}
          <label htmlFor={`${id}-date`}>{vi.transactionDate}</label>
          <input
            id={`${id}-date`}
            type="date"
            min="0001-01-01"
            max="9999-12-31"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            aria-invalid={!!errors.occurredOn}
            aria-describedby={errors.occurredOn ? `${id}-occurredOn-error` : undefined}
          />
          {error('occurredOn')}
          <label htmlFor={`${id}-note`}>{vi.note}</label>
          <textarea
            id={`${id}-note`}
            rows={2}
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            aria-invalid={!!errors.note}
            aria-describedby={errors.note ? `${id}-note-error` : undefined}
          />
          {error('note')}
        </fieldset>
        {create.isError && (
          <p className="mutation-error" role="alert">
            {vi.transferFailed}
          </p>
        )}
        <div className="create-actions">
          <Button type="submit" disabled={create.isPending || unavailable}>
            {create.isPending ? vi.saving : vi.transferSubmit}
          </Button>
        </div>
      </form>
    </ResponsiveSheet>
  );
}
