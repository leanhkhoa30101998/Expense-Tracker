import { useId, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, Search } from 'lucide-react';
import { formatVnd, transactionNoteSearchSchema } from '@expense-tracker/shared';
import { AsyncState } from '@/components/AsyncState';
import { Button } from '@/components/ui/button';
import { useTransactionSearch } from '@/features/transactions/api';
import { searchVi, vi } from '@/lib/i18n/vi';

export function SearchTransactions() {
  const id = useId();
  const [input, setInput] = useState('');
  const [phrase, setPhrase] = useState('');
  const [invalid, setInvalid] = useState(false);
  const query = useTransactionSearch(phrase);
  const results = query.data?.pages.flatMap((page) => page.transactions) ?? [];
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = transactionNoteSearchSchema.safeParse(input);
    setInvalid(!parsed.success);
    if (!parsed.success) return;
    if (parsed.data === phrase) void query.refetch();
    else setPhrase(parsed.data);
  };
  return (
    <section className="settings-card space-y-4">
      <Button asChild variant="ghost" className="min-h-11">
        <Link to="/">
          <ArrowLeft aria-hidden="true" size={18} />
          {vi.backHome}
        </Link>
      </Button>
      <form className="grid gap-2" onSubmit={submit}>
        <label htmlFor={`${id}-note`}>{searchVi.input}</label>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <input
            id={`${id}-note`}
            type="search"
            maxLength={500}
            autoComplete="off"
            className="min-h-11 min-w-0 rounded-md border px-3"
            value={input}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${id}-error` : undefined}
            onChange={(event) => {
              setInput(event.target.value);
              setInvalid(false);
            }}
          />
          <Button type="submit" className="min-h-11">
            <Search aria-hidden="true" size={18} />
            {searchVi.search}
          </Button>
        </div>
        {invalid && (
          <p id={`${id}-error`} role="alert">
            {searchVi.invalid}
          </p>
        )}
      </form>
      {phrase && query.isPending && <AsyncState kind="loading" title={searchVi.searching} />}
      {phrase && query.isError && (
        <AsyncState
          kind="error"
          title={searchVi.failed}
          onRetry={() => {
            if (query.isFetchNextPageError) void query.fetchNextPage();
            else void query.refetch();
          }}
        />
      )}
      {phrase && query.isSuccess && !results.length && (
        <AsyncState kind="empty" title={searchVi.empty} />
      )}
      {results.length > 0 && <p role="status">{searchVi.loaded(results.length)}</p>}
      {results.length > 0 && (
        <ul className="divide-y">
          {results.map((transaction) => (
            <li key={transaction.id} className="grid gap-1 py-3 sm:grid-cols-[1fr_auto]">
              <div className="min-w-0">
                <p className="whitespace-pre-wrap break-words">{transaction.note}</p>
                <p>
                  {vi.selectedDayTitle(transaction.occurredOn)} · {transaction.wallet.name} ·{' '}
                  {transaction.category.name}
                </p>
              </div>
              <p className={transaction.type === 'EXPENSE' ? 'expense-amount' : 'income-amount'}>
                {transaction.type === 'EXPENSE' ? '−' : '+'}
                {formatVnd(BigInt(transaction.amount))}
              </p>
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && !query.isFetchNextPageError && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={query.isFetching}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? searchVi.searching : searchVi.more}
        </Button>
      )}
    </section>
  );
}
