import type { ExportTransactionsQuery } from '@expense-tracker/shared';
import { AppError } from '../../lib/errors.js';
import type { ExportRepo } from './export.repo.js';

const headings = ['Ngày', 'Loại', 'Số tiền (VND)', 'Ví', 'Danh mục', 'Ghi chú', 'Người ghi'];
const rowLimit = 5_000;
const byteLimit = 4 * 1024 * 1024;

function tooLarge() {
  return new AppError(
    'EXPORT_TOO_LARGE',
    422,
    'Dữ liệu vượt giới hạn xuất CSV. Hãy chọn khoảng ngày ngắn hơn.',
  );
}

function cell(value: string) {
  // Quoting protects the CSV structure but cannot prevent spreadsheet formula evaluation.
  const safe = /^[\t\r\n]|^[\s\p{Cc}]*[=+\-@＝＋－＠]/u.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function createExportService(repo: ExportRepo) {
  return {
    async csv(ledgerId: string, range: ExportTransactionsQuery) {
      const rows = await repo.list(ledgerId, range, rowLimit + 1);
      if (rows.length > rowLimit) throw tooLarge();
      const lines = [
        headings.map(cell).join(','),
        ...rows.map((row) =>
          [
            row.date,
            row.type === 'INCOME' ? 'Thu' : 'Chi',
            row.amount.toString(),
            row.wallet,
            row.category,
            row.note ?? '',
            row.author ?? '',
          ]
            .map(cell)
            .join(','),
        ),
      ];
      const csv = '\uFEFF' + lines.join('\r\n') + '\r\n';
      if (Buffer.byteLength(csv, 'utf8') > byteLimit) throw tooLarge();
      return csv;
    },
  };
}
export type ExportService = ReturnType<typeof createExportService>;
