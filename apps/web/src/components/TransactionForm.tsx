import {
  createContext,
  useContext,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  createTransactionSchema,
  parseVnd,
  type CreateTransactionInput,
} from '@expense-tracker/shared';
import { AmountInput } from './AmountInput';
import { CategoryGrid } from './CategoryGrid';
import { Button } from './ui/button';
import { AsyncState } from './AsyncState';
import { useWallets } from '@/features/wallets/api';
import { useCategories } from '@/features/categories/api';
import { useCreateTransaction } from '@/features/transactions/api';
import { useMe } from '@/features/auth/api';
import { platform } from '@/platform';
import { vi } from '@/lib/i18n/vi';

const FormContent = createContext<ReactNode>(null);
export function TransactionFormSession({
  onSaved,
  enabled,
  children,
}: {
  onSaved: () => void;
  enabled: boolean;
  children: ReactNode;
}) {
  const content = useTransactionForm(onSaved, enabled);
  return <FormContent.Provider value={content}>{children}</FormContent.Provider>;
}
export function TransactionFormContent() {
  return useContext(FormContent);
}
export function TransactionForm({ onSaved }: { onSaved: () => void }) {
  return useTransactionForm(onSaved, true);
}
function useTransactionForm(onSaved: () => void, enabled: boolean) {
  const id = useId(),
    wallets = useWallets(enabled),
    categories = useCategories(enabled),
    me = useMe(enabled),
    create = useCreateTransaction();
  const [type, setType] = useState<CreateTransactionInput['type']>('EXPENSE');
  const [amount, setAmount] = useState(''),
    [categoryId, setCategory] = useState(''),
    [walletId, setWallet] = useState('');
  const [date, setDate] = useState(() => platform.today(me.data?.timezone)),
    [note, setNote] = useState('');
  const [errors, setErrors] = useState<Partial<Record<keyof CreateTransactionInput, string>>>({});
  const attempt = useRef<{ payload: string; key: string } | null>(null),
    busy = useRef(false);
  const activeWallets = (wallets.data?.wallets ?? []).filter((wallet) => !wallet.archivedAt);
  const activeCategories = (categories.data?.categories ?? []).filter(
    (category) => !category.archivedAt && category.type === type,
  );
  const chosenWallet = walletId || activeWallets[0]?.id || '';
  const unavailable =
    wallets.isPending ||
    categories.isPending ||
    wallets.isError ||
    categories.isError ||
    !activeWallets.length ||
    !activeCategories.length;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    // The input accepts only integer VND; foreign currency suffixes/decimal signs remain invalid.
    let money: string;
    try {
      if (!/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(amount)) throw new Error();
      money = parseVnd(amount).toString();
    } catch {
      setErrors({ amount: vi.invalidAmount });
      return;
    }
    const parsed = createTransactionSchema.safeParse({
      type,
      amount: money,
      walletId: chosenWallet,
      categoryId,
      occurredOn: date,
      note: note || null,
    });
    if (!parsed.success) {
      const next: Partial<Record<keyof CreateTransactionInput, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof CreateTransactionInput;
        next[field] = vi.checkField(field);
      }
      setErrors(next);
      return;
    }
    if (
      unavailable ||
      !activeWallets.some((wallet) => wallet.id === chosenWallet) ||
      !activeCategories.some((category) => category.id === categoryId)
    ) {
      setErrors({ categoryId: vi.chooseCategory });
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
      /* Keep the draft and key for an uncertain response. */
    } finally {
      busy.current = false;
    }
  }
  const error = (field: keyof CreateTransactionInput) =>
    errors[field] && (
      <p className="field-error" role="alert" id={`${id}-${field}-error`}>
        {errors[field]}
      </p>
    );
  return (
    <form
      className="transaction-edit-form transaction-create-form"
      noValidate
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <fieldset disabled={create.isPending} data-sheet-scroll>
        <legend className="sr-only">{vi.addEntry}</legend>
        <div className="edit-type-tabs" role="group" aria-label={vi.transactionType}>
          {(['EXPENSE', 'INCOME'] as const).map((value) => (
            <Button
              key={value}
              type="button"
              variant="outline"
              aria-pressed={type === value}
              onClick={() => {
                setType(value);
                setCategory('');
              }}
            >
              {value === 'EXPENSE' ? vi.expense : vi.income}
            </Button>
          ))}
        </div>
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
        <div className="edit-field-row">
          <div>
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
          </div>
          <div>
            <label htmlFor={`${id}-wallet`}>{vi.walletTab}</label>
            <select
              id={`${id}-wallet`}
              value={chosenWallet}
              onChange={(event) => setWallet(event.target.value)}
              disabled={wallets.isPending || wallets.isError}
              aria-invalid={!!errors.walletId}
              aria-describedby={errors.walletId ? `${id}-walletId-error` : undefined}
            >
              {!activeWallets.length && <option value="">{vi.chooseWallet}</option>}
              {activeWallets.map((wallet) => (
                <option key={wallet.id} value={wallet.id}>
                  {wallet.name}
                </option>
              ))}
            </select>
            {error('walletId')}
          </div>
        </div>
        <p className="create-category-label" id={`${id}-categories`}>
          {vi.category}
        </p>
        {wallets.isPending || categories.isPending ? (
          <AsyncState kind="loading" title={vi.loadingChoices} />
        ) : wallets.isError || categories.isError ? (
          <AsyncState
            kind="error"
            title={vi.choicesFailed}
            onRetry={() => {
              void wallets.refetch();
              void categories.refetch();
            }}
          />
        ) : !activeWallets.length ? (
          <AsyncState
            kind="empty"
            title={vi.noActiveWallets}
            description={vi.noActiveWalletsDescription}
          />
        ) : !activeCategories.length ? (
          <AsyncState kind="empty" title={vi.noCategoriesForType} />
        ) : (
          <CategoryGrid
            categories={activeCategories}
            value={categoryId}
            onChange={setCategory}
            {...(errors.categoryId ? { errorId: `${id}-categoryId-error` } : {})}
          />
        )}
        {error('categoryId')}
        <label htmlFor={`${id}-note`}>{vi.note}</label>
        <textarea
          id={`${id}-note`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={500}
          rows={2}
          aria-invalid={!!errors.note}
          aria-describedby={errors.note ? `${id}-note-error` : undefined}
        />
        {error('note')}
      </fieldset>
      {create.isError && (
        <p role="alert" className="mutation-error">
          {vi.createFailed}
        </p>
      )}
      <div className="create-actions">
        <Button type="submit" disabled={create.isPending || unavailable}>
          {create.isPending ? vi.saving : vi.saveEntry}
        </Button>
      </div>
    </form>
  );
}
