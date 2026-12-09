import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({
    json: { status: 'healthy', capabilities: { semantic: true, reranking: true, extraction: true } },
  }));
  await page.route('**/api/bids', (route) => route.fulfill({
    json: { bids: [
      { bid_id: 'Bid1', n_files: 4, n_chunks: 100, status: 'indexed' },
      { bid_id: 'Bid2', n_files: 5, n_chunks: 45, status: 'needs_reindex' },
    ] },
  }));
  await page.goto('/dashboard');
});

test('shows real index counts and status', async ({ page }) => {
  await expect(page.getByLabel('Bid library totals').locator('dt')).toHaveText([
    'Indexed bids', 'Documents', 'Searchable passages', 'Refresh needed',
  ]);
  await expect(page.locator('.metric-value')).toHaveText(['2', '9', '145', '1']);
  await expect(page.getByRole('row', { name: /Bid1/ })).toContainText('Indexed');
  await expect(page.getByRole('row', { name: /Bid2/ })).toContainText('Refresh needed');
  await expect(page.getByRole('button', { name: /API connected/ })).toBeVisible();
});

test('filters bids and provides a way to clear an empty search', async ({ page }) => {
  const filter = page.getByRole('textbox', { name: 'Filter bids' });
  await filter.fill('Bid2');
  await expect(page.getByRole('row', { name: /Bid2/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Bid1/ })).toHaveCount(0);
  await filter.fill('unknown');
  await expect(page.getByText('No bids match that search')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByRole('row', { name: /Bid1/ })).toBeVisible();
});

test('opens the upload flow', async ({ page }) => {
  await page.getByRole('link', { name: 'Upload new bid' }).click();
  await expect(page).toHaveURL(/\/ingest$/);
  await expect(page.getByRole('heading', { name: 'Ingest', exact: true })).toBeVisible();
});

test('opens reindexing with the bid and rebuild option selected', async ({ page }) => {
  await page.getByRole('link', { name: 'Reindex Bid2' }).click();
  await expect(page.getByRole('combobox', { name: 'Bid ID' })).toHaveValue('Bid2');
  await expect(page.getByRole('button', { name: 'Index existing folder' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('checkbox', { name: /Rebuild the bid index/ })).toBeChecked();
});
