import { FileClock } from 'lucide-react';
import type { ImportBatchSummary } from '../types/finance';

interface PendingImportBannerProps {
  pending: ImportBatchSummary[];
  onReview: (batchId: number) => void;
}

export function PendingImportBanner({ pending, onReview }: PendingImportBannerProps) {
  if (pending.length === 0) return null;
  return (
    <div className="mb-4 space-y-2" data-testid="pending-import-banner">
      {pending.map((b) => (
        <div
          key={b.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
        >
          <div className="flex items-center gap-2">
            <FileClock className="h-4 w-4 shrink-0" />
            <span>
              <span className="font-semibold">Pending import ({b.row_count} uncommitted)</span>
              {' · '}
              {b.filename || 'CSV'} → {b.account_name}
            </span>
          </div>
          <button
            type="button"
            data-testid="pending-import-review"
            onClick={() => onReview(b.id)}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
          >
            Review &amp; commit
          </button>
        </div>
      ))}
    </div>
  );
}
