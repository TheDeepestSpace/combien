import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './world.ts';

async function postJson(baseUrl: string, endpoint: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'e2e' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`POST ${endpoint} failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as Record<string, unknown>;
}

async function putJson(baseUrl: string, endpoint: string, body: unknown): Promise<void> {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'e2e' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`PUT ${endpoint} failed: ${res.status} ${await res.text()}`);
  }
}

export async function seedDeterministicDemoData(baseUrl: string): Promise<void> {
  const checking = await postJson(baseUrl, '/api/accounts', {
    name: 'Checking',
    currency: 'CAD',
    profile_id: 'main-01',
  });
  const savings = await postJson(baseUrl, '/api/accounts', {
    name: 'Savings',
    currency: 'CAD',
    profile_id: 'main-01',
  });
  const usCard = await postJson(baseUrl, '/api/accounts', {
    name: 'US Travel Card',
    currency: 'USD',
    profile_id: 'travel',
  });

  const groceries = await postJson(baseUrl, '/api/categories', {
    name: 'Groceries',
    monthly_limit: 800,
  });
  const restaurants = await postJson(baseUrl, '/api/categories', {
    name: 'Restaurants',
    monthly_limit: 300,
  });
  const rent = await postJson(baseUrl, '/api/categories', { name: 'Rentals' });
  const utilities = await postJson(baseUrl, '/api/categories', { name: 'Bills & Utilities' });
  const salary = await postJson(baseUrl, '/api/categories', { name: 'Salary' });
  const transfer = await postJson(baseUrl, '/api/categories', { name: 'Saving' });

  // Manual FX rates (strict day match)
  await putJson(baseUrl, '/api/currencies', {
    date: '2026-12-17',
    currency: 'USD',
    price_for_1_cad: 0.72,
  });
  await putJson(baseUrl, '/api/currencies', {
    date: '2026-11-18',
    currency: 'USD',
    price_for_1_cad: 0.71,
  });

  const txs = [
    // Initial balances
    { account_id: savings.id, amount: 18500.0, timestamp: '2026-06-01 09:00:00', category_id: transfer.id, receiver: 'Opening', note: 'Initial Balance', exclude_from_report: true },
    { account_id: checking.id, amount: 2400.0, timestamp: '2026-06-01 09:00:00', category_id: transfer.id, receiver: 'Opening', note: 'Initial Balance', exclude_from_report: true },

    // October 2026
    { account_id: checking.id, amount: 4200.0, timestamp: '2026-10-01 08:30:00', category_id: salary.id, receiver: 'Acme Corp', note: 'October Pay' },
    { account_id: checking.id, amount: -1650.0, timestamp: '2026-10-02 10:00:00', category_id: rent.id, receiver: 'Landlord', note: 'Oct Rent' },
    { account_id: checking.id, amount: -520.4, timestamp: '2026-10-14 17:45:12', category_id: groceries.id, receiver: 'Metro', note: 'Monthly shop' },
    { account_id: checking.id, amount: -185.0, timestamp: '2026-10-22 20:10:05', category_id: restaurants.id, receiver: 'Bistro', note: 'Dinner' },

    // November 2026 (Last Month)
    { account_id: checking.id, amount: 4200.0, timestamp: '2026-11-01 08:30:00', category_id: salary.id, receiver: 'Acme Corp', note: 'November Pay' },
    { account_id: checking.id, amount: -1650.0, timestamp: '2026-11-02 09:15:00', category_id: rent.id, receiver: 'Landlord', note: 'Nov Rent' },
    { account_id: checking.id, amount: -120.5, timestamp: '2026-11-08 11:20:30', category_id: utilities.id, receiver: 'Hydro', note: 'Electricity' },
    { account_id: checking.id, amount: -610.25, timestamp: '2026-11-15 16:40:00', category_id: groceries.id, receiver: 'IGA', note: 'Groceries' },
    { account_id: usCard.id, amount: -106.5, timestamp: '2026-11-18 19:22:11', category_id: restaurants.id, receiver: 'NYC Grill', note: 'Trip dinner' },

    // December 2026 (This Month; fixed today = Sunday 2026-12-20, week starts Mon 2026-12-14)
    { account_id: checking.id, amount: 4400.0, timestamp: '2026-12-01 08:30:00', category_id: salary.id, receiver: 'Acme Corp', note: 'December Pay' },
    { account_id: checking.id, amount: -1650.0, timestamp: '2026-12-02 09:00:00', category_id: rent.id, receiver: 'Landlord', note: 'Dec Rent' },
    { account_id: checking.id, amount: -215.8, timestamp: '2026-12-06 13:12:44', category_id: groceries.id, receiver: 'Metro', note: 'Week 1 groceries' },
    { account_id: checking.id, amount: -135.0, timestamp: '2026-12-10 10:05:00', category_id: utilities.id, receiver: 'Hydro', note: 'Winter hydro' },
    { account_id: checking.id, amount: -184.2, timestamp: '2026-12-15 18:20:15', category_id: groceries.id, receiver: 'IGA', note: 'Week 3 groceries' },
    { account_id: usCard.id, amount: -72.0, timestamp: '2026-12-17 19:45:00', category_id: restaurants.id, receiver: 'Burlington Cafe', note: 'Dinner USD' },
    { account_id: checking.id, amount: -140.0, timestamp: '2026-12-19 14:10:09', category_id: groceries.id, receiver: 'Costco', note: 'Pantry restock' },
    // Transfer excluded from report
    { account_id: checking.id, amount: -500.0, timestamp: '2026-12-18 12:00:00', category_id: transfer.id, receiver: 'Savings', note: 'Transferred to Savings', exclude_from_report: true },
    { account_id: savings.id, amount: 500.0, timestamp: '2026-12-18 12:00:00', category_id: transfer.id, receiver: 'Checking', note: 'Received from Checking', exclude_from_report: true },
  ];

  for (const tx of txs) {
    await postJson(baseUrl, '/api/transactions', tx);
  }
}

export function createSampleWorkbookFixture(destPath: string): string {
  const venvPy = path.join(REPO_ROOT, 'backend', '.venv', 'bin', 'python');
  const py = fs.existsSync(venvPy) ? venvPy : 'python3';
  const script = `
from datetime import datetime
from openpyxl import Workbook
wb = Workbook()
ws_a = wb.active
ws_a.title = "Accounts"
ws_a.append(["ID", "Name", "Currency", "Profile ID"])
ws_a.append([1, "Imported Checking", "CAD", "legacy-p1"])
ws_a.append([2, "Imported USD", "USD", None])
ws_a.append(["Total", None, None, None])

ws_c = wb.create_sheet("Categories")
ws_c.append(["ID", "Name", "Monthly limit"])
ws_c.append([8, "Groceries", 750])
ws_c.append([53, "Salary", None])

ws_cur = wb.create_sheet("Currencies")
ws_cur.append(["DateCurrency", "Date", "Currency", "Price for 1CAD"])
ws_cur.append(["2026-12-15USD", datetime(2026, 12, 15), "USD", 0.70])

ws_t = wb.create_sheet("Transactions")
ws_t.append(["ID", "AccountID", "Amount", "Amount CAD", "Timestamp", "CategoryID", "Note", "Exclude from report", "Exclude from total", "Receiver"])
ws_t.append([1, 1, 2000.00, 2000.00, datetime(2026, 12, 1, 9, 0, 0), 53, "Payday", "", "", "Employer"])
ws_t.append([2, 2, -70.00, -100.00, datetime(2026, 12, 15, 16, 42, 19), 8, "US groceries", "", "", "Trader Joes"])
ws_t.append([3, 9, -25.00, -25.00, datetime(2026, 12, 16, 11, 15, 0), 8, "Orphan account test", "", "", "Corner Store"])
wb.save(${JSON.stringify(destPath)})
`;
  execFileSync(py, ['-c', script], { cwd: path.join(REPO_ROOT, 'backend') });
  return destPath;
}
