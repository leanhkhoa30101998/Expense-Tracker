import { useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, LoaderCircle, Trash2 } from 'lucide-react';
import { formatVnd, type CalendarResponse, type Transaction } from '@expense-tracker/shared';
import { AsyncState } from './AsyncState';
import { Button } from './ui/button';
import { ResponsiveSheet } from './layout/ResponsiveSheet';
import { EditTransaction } from './EditTransaction';
import { useDayTransactions, useDeleteTransaction } from '@/features/transactions/api';
import { useLedgerContext } from '@/features/ledger/context';
import { ledgerVi, vi } from '@/lib/i18n/vi';

function DeleteConfirmation({
  transaction,
  onCancel,
  onDeleted,
}: {
  transaction: Transaction;
  onCancel: () => void;
  onDeleted: () => void;
}) {
  const deletion = useDeleteTransaction();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);
  return (
    <div className="delete-confirmation">
      <div className="delete-confirm-icon">
        <Trash2 aria-hidden="true" />
      </div>
      <p>
        {vi.deleteConfirmationBody(
          transaction.category.name,
          formatVnd(BigInt(transaction.amount)),
        )}
      </p>
      <p className="delete-note">{vi.deleteKeepsHistory}</p>
      {deletion.isError && (
        <p role="alert" className="mutation-error">
          {vi.deleteFailed}
        </p>
      )}
      <div className="confirm-actions">
        <Button
          type="button"
          variant="outline"
          ref={cancel}
          disabled={deletion.isPending}
          onClick={onCancel}
        >
          {vi.cancel}
        </Button>
        <Button
          type="button"
          className="confirm-delete"
          disabled={deletion.isPending}
          onClick={() => {
            void deletion
              .mutateAsync(transaction.id)
              .then(onDeleted)
              .catch(() => {});
          }}
        >
          {deletion.isPending ? vi.deleting : vi.confirmDelete}
        </Button>
      </div>
    </div>
  );
}
export function DayTransactions({
  date,
  totals,
  createdById,
}: {
  date: string;
  createdById?: string;
  totals?: CalendarResponse['totals'];
}) {
  const ledger = useLedgerContext()?.ledger;
  const query = useDayTransactions(date, createdById);
  const authorLabel = (authorId: string) =>
    authorId === ledger?.viewerId
      ? ledgerVi.me
      : (ledger?.members.find((member) => member.userId === authorId)?.name ??
        ledgerVi.formerMember);
  const displayedDate = query.data?.pages[0]?.date;
  const stale = !!displayedDate && displayedDate !== date;
  const rows = query.data?.pages.flatMap((page) => page.response.transactions) ?? [];
  const [editing, setEditing] = useState<Transaction | null>(null),
    [confirming, setConfirming] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null),
    heading = useRef<HTMLHeadingElement>(null);
  const generation = useRef(0);
  const instance = generation.current;
  const close = (focusHeading = false) => {
    generation.current++;
    if (focusHeading || !returnFocus.current?.isConnected) returnFocus.current = heading.current;
    setEditing(null);
    setConfirming(false);
  };
  return (
    <div className="day-transactions">
      <div className="day-list-heading">
        <h3 ref={heading} tabIndex={-1}>
          {vi.selectedDayTitle(date)}
        </h3>
        {totals && (
          <div className="day-mini-totals" aria-label={vi.selectedDayTotals}>
            <span className="expense-amount">
              {BigInt(totals.expense) > 0n ? '−' : ''}
              {formatVnd(BigInt(totals.expense))}
            </span>
            <span className="income-amount">
              {BigInt(totals.income) > 0n ? '+' : ''}
              {formatVnd(BigInt(totals.income))}
            </span>
          </div>
        )}
      </div>
      {query.isFetching && !query.isFetchingNextPage && (
        <p className="day-list-status" role="status">
          <LoaderCircle aria-hidden="true" className="animate-spin" size={14} />
          {vi.loadingTransactionsFor(date)}
        </p>
      )}
      {stale && (
        <p className="day-list-status retained-month">{vi.showingTransactionsFor(displayedDate)}</p>
      )}
      {query.isPending && !query.data ? (
        <AsyncState kind="loading" title={vi.loadingTransactions} />
      ) : query.isError && !query.data ? (
        <AsyncState
          kind="error"
          title={vi.transactionsFailed}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <>
          {rows.length === 0 && !stale ? (
            <AsyncState
              kind="empty"
              title={vi.emptyJournal}
              description={vi.emptyTransactionsDescription}
            />
          ) : (
            <ul className="transaction-list" aria-busy={query.isFetching}>
              {rows.map((transaction) => (
                <li key={transaction.id}>
                  <button
                    type="button"
                    className="transaction-row"
                    disabled={stale}
                    onClick={(event) => {
                      generation.current++;
                      returnFocus.current = event.currentTarget;
                      setEditing(transaction);
                      setConfirming(false);
                    }}
                  >
                    <span className="sr-only">{vi.editEntry} </span>
                    <span
                      className={`transaction-type-icon ${transaction.type === 'EXPENSE' ? 'expense' : 'income'}`}
                    >
                      {transaction.type === 'EXPENSE' ? (
                        <ArrowUpRight aria-hidden="true" size={18} />
                      ) : (
                        <ArrowDownLeft aria-hidden="true" size={18} />
                      )}
                    </span>
                    <span className="transaction-copy">
                      <strong>{transaction.category.name}</strong>
                      <span>{transaction.note || transaction.wallet.name}</span>
                      <small>
                        {transaction.wallet.name}
                        {transaction.wallet.archivedAt ? vi.archivedSuffix : ''}
                        {ledger && transaction.createdById
                          ? ` · ${authorLabel(transaction.createdById)}`
                          : ''}
                      </small>
                    </span>
                    <span
                      className={`transaction-value ${transaction.type === 'EXPENSE' ? 'expense-amount' : 'income-amount'}`}
                    >
                      {transaction.type === 'EXPENSE' ? '−' : '+'}
                      {formatVnd(BigInt(transaction.amount))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.isError && query.data && (
            <div className="day-list-error" role="alert">
              <p>
                {query.isFetchNextPageError ? vi.moreTransactionsFailed : vi.transactionsFailed}
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch());
                }}
              >
                {vi.retry}
              </Button>
            </div>
          )}
          {query.hasNextPage && !stale && (
            <Button
              variant="ghost"
              className="load-more-transactions"
              disabled={query.isFetchingNextPage}
              onClick={() => {
                void query.fetchNextPage();
              }}
            >
              {query.isFetchingNextPage ? vi.loadingMore : vi.loadMore}
            </Button>
          )}
        </>
      )}
      <ResponsiveSheet
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        returnFocusRef={returnFocus}
        title={confirming ? vi.deleteEntryTitle : vi.editEntry}
        description={confirming ? vi.deleteEntryDescription : vi.editEntryDescription}
      >
        {editing && (
          <>
            <div hidden={confirming}>
              <EditTransaction
                key={editing.id}
                transaction={editing}
                active={!confirming}
                onSaved={(saved) => {
                  if (generation.current === instance) close(saved.occurredOn !== date);
                }}
                {...(!ledger || editing.createdById === ledger.viewerId
                  ? { onDelete: () => setConfirming(true) }
                  : {})}
              />
            </div>
            {confirming && (
              <DeleteConfirmation
                transaction={editing}
                onCancel={() => setConfirming(false)}
                onDeleted={() => {
                  if (generation.current === instance) close(true);
                }}
              />
            )}
          </>
        )}
      </ResponsiveSheet>
    </div>
  );
}
