import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuickEntryRow } from './QuickEntryRow';
import type { Account, Category, ExchangeRate } from '../types/finance';

const ACCOUNTS: Account[] = [
  {
    id: 1,
    name: 'Checking',
    currency: 'CAD',
    profile_id: null,
    running_total: 100,
    running_total_with_exclusions: 100,
    running_total_with_exclusions_cad: 100,
    missing_fx_count: 0,
  },
  {
    id: 2,
    name: 'US Card',
    currency: 'USD',
    profile_id: null,
    running_total: 0,
    running_total_with_exclusions: 0,
    running_total_with_exclusions_cad: 0,
    missing_fx_count: 0,
  },
];

const CATEGORIES: Category[] = [
  { id: 8, name: 'Groceries', monthly_limit: 800, current_month_spent_cad: 0, transaction_count: 0 },
  { id: 53, name: 'Salary', monthly_limit: null, current_month_spent_cad: 0, transaction_count: 0 },
];

const RATES: ExchangeRate[] = [
  { date_currency: '2026-12-19USD', date: '2026-12-19', currency: 'USD', price_for_1_cad: 0.7 },
];

describe('QuickEntryRow', () => {
  it('submits expense/income with absolute amount on Enter and keeps Date & Account sticky', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(
      <QuickEntryRow
        accounts={ACCOUNTS}
        categories={CATEGORIES}
        rates={RATES}
        defaultDate="2026-12-19"
        onSubmit={onSubmit}
      />,
    );

    const dateInput = screen.getByTestId('qe-date');
    const amountInput = screen.getByTestId('qe-amount');
    const receiverInput = screen.getByTestId('qe-receiver');

    await user.clear(dateInput);
    await user.type(dateInput, '2026-12-18');
    await user.type(amountInput, '45.25');
    await user.type(receiverInput, 'Metro{Enter}');

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        account_id: 1,
        amount: -45.25,
        timestamp: '2026-12-18 12:00:00',
        category_id: 8,
        receiver: 'Metro',
      }),
    );

    // Date stays sticky; amount & receiver reset
    expect(dateInput).toHaveValue('2026-12-18');
    expect(amountInput).toHaveValue('');
    expect(receiverInput).toHaveValue('');

    // Toggle to Income via '+' prefix and submit
    await user.type(amountInput, '+1200{Enter}');
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        account_id: 1,
        amount: 1200,
        timestamp: '2026-12-18 12:00:00',
      }),
    );
  });

  it('shows strict missing FX warning for non-CAD account without exact-day rate', async () => {
    const user = userEvent.setup();
    render(
      <QuickEntryRow
        accounts={ACCOUNTS}
        categories={CATEGORIES}
        rates={RATES}
        defaultDate="2026-12-20"
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const acctInput = screen.getByTestId('qe-account');
    await user.click(acctInput);
    await user.clear(acctInput);
    await user.type(acctInput, 'US Card');
    await user.tab();

    expect(screen.getByText(/No USD rate for 2026-12-20/)).toBeInTheDocument();
  });
});
