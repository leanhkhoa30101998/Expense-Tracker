import { useId, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { exportTransactionsQuerySchema } from '@expense-tracker/shared';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/api';
import { ApiError } from '@/lib/api-client';
import { exportVi } from '@/lib/i18n/vi';
import { useToday } from '@/platform/today';
import { useExportTransactions } from './api';

export function ExportTransactions() {
  const id = useId();
  const { data: user } = useMe();
  const today = useToday(user?.timezone);
  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today);
  const [invalid, setInvalid] = useState(false);
  const download = useExportTransactions();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (download.isPending) return;
    const parsed = exportTransactionsQuerySchema.safeParse({ from, to });
    setInvalid(!parsed.success);
    if (parsed.success) download.mutate(parsed.data);
  };
  const changeDate = (setter: (value: string) => void, value: string) => {
    setter(value);
    setInvalid(false);
    download.reset();
  };
  return (
    <section className="settings-card space-y-3" aria-labelledby={id}>
      <h2 id={id}>{exportVi.title}</h2>
      <p>{exportVi.description}</p>
      <form className="grid gap-3" onSubmit={submit}>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1">
            {exportVi.from}
            <input
              className="min-h-11 min-w-0 rounded-md border px-3"
              type="date"
              required
              value={from}
              disabled={download.isPending}
              onChange={(event) => changeDate(setFrom, event.target.value)}
            />
          </label>
          <label className="grid min-w-0 gap-1">
            {exportVi.to}
            <input
              className="min-h-11 min-w-0 rounded-md border px-3"
              type="date"
              required
              value={to}
              disabled={download.isPending}
              aria-invalid={invalid}
              aria-describedby={invalid ? `${id}-error` : undefined}
              onChange={(event) => changeDate(setTo, event.target.value)}
            />
          </label>
        </div>
        {invalid && (
          <p id={`${id}-error`} role="alert">
            {exportVi.invalidRange}
          </p>
        )}
        {download.isError && (
          <p role="alert">
            {download.error instanceof ApiError ? download.error.message : exportVi.saveFailed}
          </p>
        )}
        {download.isSuccess && <p role="status">{exportVi.saved}</p>}
        <Button type="submit" disabled={download.isPending} className="justify-self-start">
          <Download aria-hidden="true" size={18} />
          {download.isPending ? exportVi.saving : exportVi.save}
        </Button>
      </form>
    </section>
  );
}
