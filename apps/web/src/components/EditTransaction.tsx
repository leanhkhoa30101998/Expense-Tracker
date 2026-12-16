import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  formatVnd,
  parseVnd,
  updateTransactionSchema,
  type Transaction,
  type UpdateTransactionInput,
} from '@expense-tracker/shared';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWallets } from '@/features/wallets/api';
import { useCategories } from '@/features/categories/api';
import { useUpdateTransaction } from '@/features/transactions/api';
import { vi } from '@/lib/i18n/vi';

export function EditTransaction({
  transaction,
  active,
  onSaved,
  onDelete,
}: {
  transaction: Transaction;
  active: boolean;
  onSaved: (transaction: Transaction) => void;
  onDelete?: () => void;
}) {
  const id = useId();
  const wallets = useWallets(),
    categories = useCategories(),
    update = useUpdateTransaction();
  const [amount, setAmount] = useState(formatVnd(BigInt(transaction.amount)).replace(' ₫', ''));
  const [type, setType] = useState(transaction.type),
    [walletId, setWallet] = useState(transaction.walletId),
    [categoryId, setCategory] = useState(transaction.categoryId),
    [date, setDate] = useState(transaction.occurredOn),
    [note, setNote] = useState(transaction.note ?? '');
  const [errors, setErrors] = useState<Partial<Record<keyof UpdateTransactionInput, string>>>({});
  const deleteButton = useRef<HTMLButtonElement>(null),
    wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) deleteButton.current?.focus();
    wasActive.current = active;
  }, [active]);
  const walletOptions = wallets.data?.wallets ?? [];
  const categoryOptions = (categories.data?.categories ?? []).filter(
    (category) => category.type === type,
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (update.isPending) return;
    let value: string;
    try {
      value = parseVnd(amount).toString();
    } catch {
      setErrors({ amount: vi.invalidAmount });
      return;
    }
    const parsed = updateTransactionSchema.safeParse({
      amount: value,
      type,
      walletId,
      categoryId,
      occurredOn: date,
      note: note === '' ? null : note,
    });
    if (!parsed.success) {
      const next: Partial<Record<keyof UpdateTransactionInput, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof UpdateTransactionInput;
        next[field] = vi.checkField(field);
      }
      setErrors(next);
      return;
    }
    if (
      categoryId !== transaction.categoryId &&
      !categoryOptions.some((category) => category.id === categoryId)
    ) {
      setErrors({ categoryId: vi.chooseCategory });
      return;
    }
    setErrors({});
    try {
      const saved = await update.mutateAsync({ id: transaction.id, input: parsed.data });
      onSaved(saved);
    } catch {
      /* Error remains in the form for retry; no cache is changed on failure. */
    }
  }
  const fieldError = (field: keyof UpdateTransactionInput) =>
    errors[field] && (
      <p role="alert" id={`${id}-${field}-error`} className="field-error">
        {errors[field]}
      </p>
    );
  return (
    <form
      className="transaction-edit-form"
      onSubmit={(event) => {
        void submit(event);
      }}
      noValidate
    >
      <fieldset disabled={update.isPending}>
        <legend className="sr-only">{vi.editEntry}</legend>
        <div className="edit-type-tabs" role="group" aria-label={vi.transactionType}>
          {(['EXPENSE', 'INCOME'] as const).map((value) => (
            <Button
              key={value}
              type="button"
              variant="outline"
              aria-pressed={type === value}
              onClick={() => {
                setType(value);
                setCategory(value === transaction.type ? transaction.categoryId : '');
              }}
            >
              {value === 'EXPENSE' ? vi.expense : vi.income}
            </Button>
          ))}
        </div>
        <label htmlFor={`${id}-amount`}>{vi.amount}</label>
        <div className="edit-amount-field">
          <input
            id={`${id}-amount`}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={!!errors.amount}
            aria-describedby={errors.amount ? `${id}-amount-error` : undefined}
          />
          <span>₫</span>
        </div>
        {fieldError('amount')}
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
            {fieldError('occurredOn')}
          </div>
          <div>
            <label htmlFor={`${id}-wallet`}>{vi.walletTab}</label>
            <select
              id={`${id}-wallet`}
              value={walletId}
              onChange={(event) => setWallet(event.target.value)}
              aria-invalid={!!errors.walletId}
              aria-describedby={errors.walletId ? `${id}-walletId-error` : undefined}
            >
              {!walletOptions.some((wallet) => wallet.id === transaction.walletId) && (
                <option
                  value={transaction.walletId}
                  disabled={transaction.wallet.archivedAt !== null}
                >
                  {transaction.wallet.name}
                  {transaction.wallet.archivedAt ? vi.archivedSuffix : ''}
                </option>
              )}
              {walletOptions.map((wallet) => (
                <option value={wallet.id} key={wallet.id}>
                  {wallet.name}
                </option>
              ))}
            </select>
            {fieldError('walletId')}
          </div>
        </div>
        <label htmlFor={`${id}-category`}>{vi.category}</label>
        <select
          id={`${id}-category`}
          value={categoryId}
          onChange={(event) => setCategory(event.target.value)}
          aria-invalid={!!errors.categoryId}
          aria-describedby={errors.categoryId ? `${id}-categoryId-error` : undefined}
        >
          <option value="">{vi.chooseCategory}</option>
          {transaction.category.type === type &&
            !categoryOptions.some((category) => category.id === transaction.categoryId) && (
              <option
                value={transaction.categoryId}
                disabled={transaction.category.archivedAt !== null}
              >
                {transaction.category.name}
                {transaction.category.archivedAt ? vi.archivedSuffix : ''}
              </option>
            )}
          {categoryOptions.map((category) => (
            <option value={category.id} key={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        {fieldError('categoryId')}
        {(transaction.wallet.archivedAt || transaction.category.archivedAt) && (
          <p className="edit-reference-note">{vi.keepArchivedReference}</p>
        )}
        {(wallets.isPending || categories.isPending) && (
          <p className="edit-reference-note" role="status">
            {vi.loadingChoices}
          </p>
        )}
        {(wallets.isError || categories.isError) && (
          <div className="edit-options-error" role="alert">
            <p>{vi.choicesFailed}</p>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                void wallets.refetch();
                void categories.refetch();
              }}
            >
              {vi.retry}
            </Button>
          </div>
        )}
        <label htmlFor={`${id}-note`}>{vi.note}</label>
        <textarea
          id={`${id}-note`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={500}
          rows={3}
          aria-invalid={!!errors.note}
          aria-describedby={errors.note ? `${id}-note-error` : undefined}
        />
        {fieldError('note')}
      </fieldset>
      {update.isError && (
        <p role="alert" className="mutation-error">
          {vi.editFailed}
        </p>
      )}
      <div className="edit-actions">
        {onDelete && (
          <Button
            type="button"
            variant="ghost"
            ref={deleteButton}
            className="delete-entry-action"
            disabled={update.isPending}
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" size={18} />
            {vi.deleteEntry}
          </Button>
        )}
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? vi.saving : vi.saveChanges}
        </Button>
      </div>
    </form>
  );
}
