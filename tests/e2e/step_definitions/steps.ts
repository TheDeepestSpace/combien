import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { createSampleWorkbookFixture, seedDeterministicDemoData } from '../support/seed.ts';
import { assertMatchesBaselineScreenshot } from '../support/visual.ts';
import type { CombienWorld } from '../support/world.ts';

Given('the database is seeded with realistic multi-month financial data', async function (this: CombienWorld) {
  await seedDeterministicDemoData(this.baseUrl);
});

When('I open the application', async function (this: CombienWorld) {
  await this.page.goto(this.baseUrl, { waitUntil: 'networkidle' });
  await this.page.getByTestId('dashboard-page').waitFor({ state: 'visible' });
});

When('I navigate to {string}', async function (this: CombienWorld, tab: string) {
  await this.page.getByTestId(`nav-${tab}`).click();
  await this.page.getByTestId(`${tab}-page`).waitFor({ state: 'visible' });
  await this.page.waitForLoadState('networkidle');
});

When('I toggle dark mode', async function (this: CombienWorld) {
  await this.page.getByTestId('theme-toggle').click();
  await this.page.waitForTimeout(150);
});

Then('I should see the Dashboard page', async function (this: CombienWorld) {
  const visible = await this.page.getByTestId('dashboard-page').isVisible();
  assert.equal(visible, true);
});

Then('the Net Worth KPI should display {string}', async function (this: CombienWorld, expected: string) {
  const txt = (await this.page.getByTestId('kpi-net-worth').textContent())?.trim();
  assert.equal(txt, expected);
});

Then('the This Month Spending KPI should display {string}', async function (this: CombienWorld, expected: string) {
  const txt = (await this.page.getByTestId('kpi-month-spending').textContent())?.trim();
  assert.equal(txt, expected);
});

Then('the weekly transactions table should contain {string}', async function (this: CombienWorld, text: string) {
  const body = await this.page.getByTestId('dashboard-page').innerText();
  assert.ok(body.includes(text), `Expected dashboard to contain "${text}"`);
});

Then('the Groceries monthly limit tracker should show {string} spent', async function (this: CombienWorld, expected: string) {
  const body = await this.page.getByTestId('dashboard-page').innerText();
  assert.ok(body.includes(expected), `Expected dashboard to contain "${expected}"`);
});

Then('I should see {int} rendered dashboard charts', async function (this: CombienWorld, count: number) {
  const canvases = await this.page.locator('[data-testid="dashboard-page"] canvas').count();
  assert.equal(canvases, count);
});

When('I set the monthly chart minimum cutoff to {string}', async function (this: CombienWorld, value: string) {
  const input = this.page.getByTestId('monthly-cutoff-input');
  await Promise.all([
    this.page.waitForResponse((r) => r.url().includes('/api/settings') && r.request().method() === 'PATCH'),
    input.fill(value),
  ]);
});

When('I set the monthly chart months to {string}', async function (this: CombienWorld, value: string) {
  const input = this.page.getByTestId('monthly-months-input');
  await Promise.all([
    this.page.waitForResponse((r) => r.url().includes('/api/settings') && r.request().method() === 'PATCH'),
    input.fill(value),
  ]);
});

Then('the monthly chart cutoff input should equal {string}', async function (this: CombienWorld, expected: string) {
  assert.equal(await this.page.getByTestId('monthly-cutoff-input').inputValue(), expected);
});

Then('the monthly chart months input should equal {string}', async function (this: CombienWorld, expected: string) {
  assert.equal(await this.page.getByTestId('monthly-months-input').inputValue(), expected);
});

When(
  'I enter an expense via keyboard for date {string} time {string} amount {string} category {string} receiver {string} note {string}',
  async function (
    this: CombienWorld,
    date: string,
    time: string,
    amount: string,
    category: string,
    receiver: string,
    note: string,
  ) {
    await this.page.getByTestId('qe-date').fill(date);
    await this.page.getByTestId('qe-time').fill(time);
    await this.page.getByTestId('qe-amount').fill(amount);

    const catInput = this.page.getByTestId('qe-category');
    await catInput.click();
    await catInput.fill(category.slice(0, 5));
    await catInput.press('Tab');

    await this.page.getByTestId('qe-receiver').fill(receiver);
    const noteInput = this.page.getByTestId('qe-note');
    await noteInput.fill(note);
    await noteInput.press('Enter');
    await this.page.waitForLoadState('networkidle');
    await this.page.waitForTimeout(200);
  },
);

When(
  'I enter an income via keyboard with amount {string} receiver {string} note {string}',
  async function (this: CombienWorld, amount: string, receiver: string, note: string) {
    await this.page.getByTestId('qe-type-toggle').click();
    await this.page.getByTestId('qe-amount').fill(amount);
    await this.page.getByTestId('qe-receiver').fill(receiver);
    const noteInput = this.page.getByTestId('qe-note');
    await noteInput.fill(note);
    await noteInput.press('Enter');
    await this.page.waitForLoadState('networkidle');
    await this.page.waitForTimeout(200);
  },
);

When(
  'I enter an expense on account {string} for date {string} amount {string} category {string} receiver {string}',
  async function (
    this: CombienWorld,
    account: string,
    date: string,
    amount: string,
    category: string,
    receiver: string,
  ) {
    await this.page.getByTestId('qe-date').fill(date);
    const acctInput = this.page.getByTestId('qe-account');
    await acctInput.click();
    await acctInput.fill(account);
    await acctInput.press('Tab');

    await this.page.getByTestId('qe-amount').fill(amount);

    const catInput = this.page.getByTestId('qe-category');
    await catInput.click();
    await catInput.fill(category);
    await catInput.press('Tab');

    const recInput = this.page.getByTestId('qe-receiver');
    await recInput.fill(receiver);
    await recInput.press('Enter');
    await this.page.waitForLoadState('networkidle');
    await this.page.waitForTimeout(200);
  },
);

Then('the quick entry date should remain sticky at {string}', async function (this: CombienWorld, expected: string) {
  assert.equal(await this.page.getByTestId('qe-date').inputValue(), expected);
});

Then('the transactions table should contain {string}', async function (this: CombienWorld, text: string) {
  await this.page.getByTestId('transactions-table').getByText(text, { exact: false }).first().waitFor({ state: 'visible' });
});

Then('the transactions table should show a {string} warning', async function (this: CombienWorld, text: string) {
  await this.page.getByTestId('transactions-table').getByText(text, { exact: false }).first().waitFor({ state: 'visible' });
});

When(
  'I record a transfer of {string} from {string} to {string}',
  async function (this: CombienWorld, amount: string, _from: string, _to: string) {
    await this.page.getByTestId('open-transfer-btn').click();
    await this.page.locator('input[type="number"]').first().fill(amount);
    await this.page.getByRole('button', { name: 'Create Transfer' }).click();
    await this.page.waitForLoadState('networkidle');
    await this.page.waitForTimeout(200);
  },
);

When(
  'I create an account named {string} with currency {string} and profile {string}',
  async function (this: CombienWorld, name: string, currency: string, profile: string) {
    await this.page.getByTestId('account-name-input').fill(name);
    await this.page.getByTestId('account-currency-input').fill(currency);
    await this.page.getByTestId('account-profile-input').fill(profile);
    await this.page.getByTestId('account-add-btn').click();
    await this.page.waitForLoadState('networkidle');
  },
);

Then('the accounts table should contain {string}', async function (this: CombienWorld, text: string) {
  await this.page.getByTestId('accounts-table').getByText(text, { exact: false }).first().waitFor({ state: 'visible' });
});

Then('the Currencies nav badge should show {string}', async function (this: CombienWorld, expected: string) {
  await this.page.getByTestId('nav-missing-fx-badge').waitFor({ state: 'visible' });
  const txt = (await this.page.getByTestId('nav-missing-fx-badge').textContent())?.trim();
  assert.equal(txt, expected);
});

Then(
  'I should see the missing exchange rates alert for {string} and {string}',
  async function (this: CombienWorld, date: string, currency: string) {
    await this.page.getByTestId('missing-rates-alert').waitFor({ state: 'visible' });
    const txt = await this.page.getByTestId('missing-rates-alert').innerText();
    assert.ok(txt.includes(date) && txt.includes(currency), `Missing alert text: ${txt}`);
  },
);

When(
  'I save a manual exchange rate for {string} currency {string} price {string}',
  async function (this: CombienWorld, date: string, currency: string, price: string) {
    await this.page.getByTestId('fx-date-input').fill(date);
    await this.page.getByTestId('fx-currency-input').fill(currency);
    await this.page.getByTestId('fx-rate-input').fill(price);
    await this.page.getByTestId('fx-save-btn').click();
    await this.page.getByTestId('currencies-table').getByText(`${date}${currency}`).waitFor({ state: 'visible' });
  },
);

Then('the missing exchange rates alert should disappear', async function (this: CombienWorld) {
  await this.page.getByTestId('missing-rates-alert').waitFor({ state: 'detached' });
});

When('I upload a sample financial workbook for preview', async function (this: CombienWorld) {
  const fixturePath = createSampleWorkbookFixture(path.join(this.tempDir, 'sample.xlsx'));
  await this.page.getByTestId('xlsm-file-input').setInputFiles(fixturePath);
  await this.page.getByTestId('xlsm-preview').waitFor({ state: 'visible' });
});

Then(
  'the workbook preview should show {string} transactions and {string} accounts',
  async function (this: CombienWorld, txCount: string, acctCount: string) {
    const txt = await this.page.getByTestId('xlsm-preview').innerText();
    assert.ok(txt.includes(txCount) && txt.includes(acctCount), `Preview text: ${txt}`);
  },
);

When('I commit the workbook import', async function (this: CombienWorld) {
  await this.page.getByTestId('xlsm-import-btn').click();
  await this.page.getByTestId('xlsm-import-result').waitFor({ state: 'visible' });
});

Then(
  'the workbook import result should confirm {string} imported transactions',
  async function (this: CombienWorld, expected: string) {
    const txt = await this.page.getByTestId('xlsm-import-result').innerText();
    assert.ok(txt.includes(`${expected} transactions`), `Result text: ${txt}`);
  },
);

When('I upload and import a sample bank CSV', async function (this: CombienWorld) {
  const csvPath = path.join(this.tempDir, 'bank.csv');
  fs.writeFileSync(
    csvPath,
    'Date,Description,Amount\n2026-12-12,Corner Bakery,-14.50\n2026-12-13,Bookstore,-28.00\n',
  );
  await this.page.getByTestId('csv-file-input').setInputFiles(csvPath);
  await this.page.getByTestId('csv-preview').waitFor({ state: 'visible' });
  await this.page.getByTestId('csv-import-btn').click();
  await this.page.getByTestId('csv-import-result').waitFor({ state: 'visible' });
});

Then(
  'the CSV import result should confirm {string} imported rows',
  async function (this: CombienWorld, expected: string) {
    const txt = await this.page.getByTestId('csv-import-result').innerText();
    assert.ok(txt.includes(`Imported ${expected}`), `CSV result: ${txt}`);
  },
);

Then('the SQLite and CSV export endpoints should return valid files', async function (this: CombienWorld) {
  const csvRes = await fetch(`${this.baseUrl}/api/io/export/csv`);
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('Corner Bakery'));

  const dbRes = await fetch(`${this.baseUrl}/api/io/export/sqlite`);
  assert.equal(dbRes.status, 200);
  const buf = Buffer.from(await dbRes.arrayBuffer());
  assert.ok(buf.subarray(0, 15).toString('utf8').startsWith('SQLite format 3'));
});

Then(
  'the screen should match baseline screenshot {string}',
  async function (this: CombienWorld, name: string) {
    await assertMatchesBaselineScreenshot(this.page, name);
  },
);

Then('no external network requests were made', function (this: CombienWorld) {
  assert.deepEqual(
    this.externalRequests,
    [],
    `Detected unexpected external requests: ${this.externalRequests.join(', ')}`,
  );
});

// --- Bank statement import (uncommitted batch + review modal) ---

const BANK_STATEMENT = [
  '"2026-12-12","CORNER BAKERY","14.50","","2985.50"',
  '"2026-12-13","CORNER BAKERY","6.25","","2979.25"',
  '"2026-12-14","PAYROLL ACME","","2,500.00","5479.25"',
  '"2026-12-15","FRESH MARKET","64.20","","5415.05"',
].join('\n');

When('I process the sample bank statement', async function (this: CombienWorld) {
  const csvPath = path.join(this.tempDir, 'statement.csv');
  fs.writeFileSync(csvPath, `${BANK_STATEMENT}\n`);
  await this.page.getByTestId('bank-import-file').setInputFiles(csvPath);
  await this.page.getByTestId('bank-import-process').click();
  await this.page.getByTestId('import-review-modal').waitFor({ state: 'visible' });
  await this.page.getByTestId('import-row').first().waitFor({ state: 'visible' });
  await this.page.waitForLoadState('networkidle');
});

Then('the import review modal should list {string} rows', async function (this: CombienWorld, n: string) {
  assert.equal(await this.page.getByTestId('import-row').count(), Number(n));
});

Then('the import review modal should flag {string} duplicates', async function (this: CombienWorld, n: string) {
  assert.equal(await this.page.getByTestId('duplicate-flag').count(), Number(n));
  const summary = await this.page.getByTestId('import-summary').innerText();
  assert.ok(summary.includes('0 to commit'), `Summary: ${summary}`);
});

When(
  'I set the category of import row {string} to {string}',
  async function (this: CombienWorld, desc: string, category: string) {
    const row = this.page.getByTestId('import-row').filter({ hasText: desc }).first();
    await row.getByLabel('Category').selectOption({ label: category });
    await this.page.waitForLoadState('networkidle');
    await this.page.waitForTimeout(100);
  },
);

When('I apply it to similar import rows', async function (this: CombienWorld) {
  await this.page.getByTestId('apply-similar').first().click();
  await this.page.waitForLoadState('networkidle');
  await this.page.getByTestId('apply-similar').waitFor({ state: 'detached' });
});

When('I close the import review modal', async function (this: CombienWorld) {
  await this.page.getByTestId('import-review-modal').getByRole('button', { name: 'Close', exact: true }).click();
  await this.page.getByTestId('import-review-modal').waitFor({ state: 'detached' });
});

Then('the pending import banner should show {string}', async function (this: CombienWorld, text: string) {
  await this.page.getByTestId('pending-import-banner').getByText(text).waitFor({ state: 'visible' });
});

Then('the pending import banner should be gone', async function (this: CombienWorld) {
  await this.page.getByTestId('pending-import-banner').waitFor({ state: 'detached' });
});

Then('the transactions table should not contain {string}', async function (this: CombienWorld, text: string) {
  const body = await this.page.getByTestId('transactions-table').innerText();
  assert.ok(!body.includes(text), `Did not expect transactions table to contain "${text}"`);
});

When('I reopen the pending import and commit it', async function (this: CombienWorld) {
  await this.page.getByTestId('pending-import-review').click();
  await this.page.getByTestId('import-row').first().waitFor({ state: 'visible' });
  await this.page.getByTestId('import-commit').click();
  await this.page.getByTestId('import-review-modal').waitFor({ state: 'detached' });
  await this.page.waitForLoadState('networkidle');
});

When('I discard the whole import', async function (this: CombienWorld) {
  this.page.once('dialog', (d) => void d.accept());
  await this.page.getByTestId('import-discard-batch').click();
  await this.page.getByTestId('import-review-modal').waitFor({ state: 'detached' });
});
