import { useMutation } from '@tanstack/react-query';
import type { ExportTransactionsQuery } from '@expense-tracker/shared';
import { z } from 'zod';
import { useFinancialScope } from '@/features/ledger/scope';
import { platform } from '@/platform';

const csvBlobSchema = z.instanceof(Blob).refine((blob) => /^text\/csv(?:;|$)/i.test(blob.type));

export function useExportTransactions() {
  const scope = useFinancialScope();
  return useMutation({
    mutationFn: async ({ from, to }: ExportTransactionsQuery) => {
      const query = new URLSearchParams({ from, to });
      const csv = await scope.request(`/export.csv?${query.toString()}`, {
        schema: csvBlobSchema,
        responseType: 'blob',
        notify: false,
      });
      await platform.saveFile(`giao-dich-${from}-${to}.csv`, csv);
    },
  });
}
