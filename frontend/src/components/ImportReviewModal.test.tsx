import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category, ImportBatch, ImportRow } from '../types/finance';

vi.mock('../api/client', () => ({
  api: {
    getImport: vi.fn(),
    updateImportRow: vi.fn(),
    updateImportRows: vi.fn(),
    discardImportRow: vi.fn(),
    discardImport: vi.fn(),
    commitImport: vi.fn(),
  },
}));

import { api } from '../api/client';
import { ImportReviewModal } from './ImportReviewModal';

const CATEGORIES: Category[] = [
  { id: 8, name: 'Groceries', monthly_limit: 800, current_month_spent_cad: 0, transaction_count: 0 },
  { id: 53, name: 'Salary', monthly_limit: null, current_month_spent_cad: 0, transaction_count: 0 },
];

function row(id: number, desc: string, amount: number, extra: Partial<ImportRow> = {}): ImportRow {
  return {
    id,
    line_number: id,
    src_date: '2026-12-01',
    src_description: desc,
    src_amount: amount,
    src_balance: 100,
    timestamp: '2026-12-01 00:00:00',
    amount,
    category_id: null,
    receiver: desc,
    note: '',
    include: true,
    duplicate_of: null,
    suggested_category_id: null,
    suggested_receiver: null,
    ...extra,
  };
}

function batch(rows: ImportRow[]): ImportBatch {
  return {
    id: 1,
    account_id: 1,
    account_name: 'Chequing',
    bank_format: 'out_in_balance',
    filename: 'dec.csv',
    created_at: '2026-12-20 12:00:00',
    row_count: rows.length,
    duplicate_count: rows.filter((r) => r.duplicate_of !== null).length,
    rows,
  };
}

const mocked = vi.mocked(api);

describe('ImportReviewModal', () => {
  beforeEach(() => vi.resetAllMocks());

  it('blocks commit while rows are uncategorized and filters them', async () => {
    mocked.getImport.mockResolvedValue(
      batch([
        row(1, 'GROCERY MART', -10, { category_id: 8 }),
        row(2, 'PAYROLL', 2500),
        row(3, 'COFFEE', -5, { duplicate_of: 77, include: false }),
      ]),
    );
    render(<ImportReviewModal batchId={1} categories={CATEGORIES} onClose={vi.fn()} onChanged={vi.fn()} />);
    await screen.findByText('PAYROLL');
    expect(screen.getByTestId('duplicate-flag')).toHaveTextContent('#77');
    expect(screen.getByTestId('import-commit')).toBeDisabled();
    expect(screen.getByTestId('import-summary')).toHaveTextContent('1 still need a category');

    await userEvent.click(screen.getByTestId('import-filter-uncategorized'));
    // Excluded duplicate is uncategorized too, so both show up
    expect(screen.getAllByTestId('import-row')).toHaveLength(2);
  });

  it('applies suggestions and "apply to similar" via the API', async () => {
    const initial = batch([
      row(1, 'GROCERY MART', -10, { suggested_category_id: 8 }),
      row(2, 'Grocery Mart', -20),
    ]);
    mocked.getImport.mockResolvedValue(initial);
    const categorized = batch([
      row(1, 'GROCERY MART', -10, { category_id: 8, receiver: 'Grocery Mart' }),
      row(2, 'Grocery Mart', -20),
    ]);
    mocked.updateImportRow.mockResolvedValue(categorized);
    mocked.updateImportRows.mockResolvedValue(
      batch([
        row(1, 'GROCERY MART', -10, { category_id: 8, receiver: 'Grocery Mart' }),
        row(2, 'Grocery Mart', -20, { category_id: 8, receiver: 'Grocery Mart' }),
      ]),
    );
    mocked.commitImport.mockResolvedValue({ committed_count: 2, skipped_count: 0 });
    const onClose = vi.fn();
    const onChanged = vi.fn().mockResolvedValue(undefined);

    render(<ImportReviewModal batchId={1} categories={CATEGORIES} onClose={onClose} onChanged={onChanged} />);
    await userEvent.click(await screen.findByTestId('suggest-category'));
    expect(mocked.updateImportRow).toHaveBeenCalledWith(1, 1, { category_id: 8 });

    await userEvent.click(await screen.findByTestId('apply-similar'));
    expect(mocked.updateImportRows).toHaveBeenCalledWith(1, [2], {
      category_id: 8,
      receiver: 'Grocery Mart',
    });

    await waitFor(() => expect(screen.getByTestId('import-commit')).toBeEnabled());
    await userEvent.click(screen.getByTestId('import-commit'));
    expect(mocked.commitImport).toHaveBeenCalledWith(1);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onChanged).toHaveBeenCalled();
  });
});
