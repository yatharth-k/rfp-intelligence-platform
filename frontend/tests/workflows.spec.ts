import { test, expect } from '@playwright/test';

const file = 'RFP #1.txt';
const passage = {
  rank: 1, bid_id: 'Bid1', chunk_id: 'abc', file_name: file, doc_type: 'rfp',
  page_start: 1, page_end: 1, section: null, kind: 'prose', embedded: true, score: 0.9,
  text: 'The proposal submission deadline is January 18, 2027.',
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({
    json: { status: 'healthy', capabilities: { semantic: true, reranking: true, extraction: true } },
  }));
  await page.route('**/api/bids', (route) => route.fulfill({
    json: { bids: [{ bid_id: 'Bid1', n_files: 1, n_chunks: 1, status: 'indexed' }] },
  }));
  await page.route('**/api/documents/Bid1', (route) => route.fulfill({
    json: { documents: [{ file_name: file, doc_type: 'rfp', chunk_count: 1, page_count: 1, addendum_number: null }] },
  }));
  await page.route('**/api/chunks/Bid1/RFP%20%231.txt', (route) => route.fulfill({ json: { chunks: [passage] } }));
});

test('uploads a file, indexes it, and offers the next actions', async ({ page }) => {
  await page.route('**/api/upload', async (route) => {
    expect(route.request().postData()).toContain('RFP #1.txt');
    await route.fulfill({ json: { saved_files: [file] } });
  });
  await page.route('**/api/index', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ bid_id: 'Bid1', force: false });
    await route.fulfill({
      json: { bid_id: 'Bid1', files_indexed: 1, files_unchanged: 0, files_failed: 0,
        chunks_added: 1, degraded: true, warnings: [] },
    });
  });
  await page.goto('/ingest');
  await page.getByRole('combobox', { name: 'Bid ID' }).fill('Bid1');
  await page.getByLabel('Select document files').setInputFiles({
    name: file, mimeType: 'text/plain', buffer: Buffer.from(passage.text),
  });
  await expect(page.getByText(file, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Upload and index' }).click();
  await expect(page.getByRole('heading', { name: 'Indexing result' })).toBeVisible();
  await expect(page.getByText(/keyword search only/)).toBeVisible();
  await page.getByRole('link', { name: 'View documents' }).click();
  await expect(page.getByRole('heading', { name: file })).toBeVisible();
});

test('opens a search result at its indexed passage', async ({ page }) => {
  await page.route('**/api/search', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ query: 'submission', bid_ids: ['Bid1'], mode: 'bm25' });
    await route.fulfill({ json: { query: 'submission', degraded: false, results: [passage], total_count: 1 } });
  });
  await page.goto('/search');
  await page.getByText('Search options').click();
  await page.getByRole('checkbox', { name: 'Bid1' }).check();
  await page.getByLabel('Search mode').selectOption('bm25');
  await page.getByRole('searchbox', { name: 'Search documents' }).fill('submission');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('mark')).toHaveText('submission');
  await page.getByRole('link', { name: 'Open passage' }).click();
  await expect(page.getByText('Cited passage')).toBeVisible();
  await expect(page.locator('#passage-abc')).toBeFocused();
  await expect(page.locator('#passage-abc')).toContainText(passage.text);
});

test('shows an answer and navigates to its citation', async ({ page }) => {
  await page.route('**/api/ask', async (route) => {
    const question = route.request().postDataJSON().question;
    await route.fulfill({ json: {
      bid_id: 'Bid1', question, answer: passage.text, confidence: 0.85, sources: [passage],
      question_type: 'single_fact', not_found: false, degraded: false,
    } });
  });
  await page.goto('/ask?bid=Bid1');
  await page.getByRole('button', { name: 'What is the proposal submission deadline?' }).click();
  await page.getByRole('button', { name: 'Ask question', exact: true }).click();
  await expect(page.locator('.answer-text')).toContainText('January 18, 2027');
  await page.getByRole('link', { name: /RFP #1\.txt/ }).click();
  await expect(page.getByText('Cited passage')).toBeVisible();
});

test('shows extraction status and opens the source', async ({ page }) => {
  await page.route('**/api/extract/Bid1', (route) => route.fulfill({ json: {
    bid_id: 'Bid1', status: 'completed', validation: { passed: 1, failed: 0, not_found: 0 },
    fields: {
      due_date: { status: 'found', value: 'January 18, 2027', confidence: 0.9,
        notes: '', sources: [{ ...passage, quote: passage.text }] },
    },
  } }));
  await page.goto('/extraction?bid=Bid1');
  await page.getByRole('button', { name: 'Extract fields', exact: true }).click();
  await page.getByText('Due date', { exact: true }).click();
  await page.getByRole('link', { name: /RFP #1\.txt/ }).click();
  await expect(page.getByText('Cited passage')).toBeVisible();
});

test('filters document records while retaining the passage reader', async ({ page }) => {
  await page.goto('/documents?bid=Bid1');
  const documents = page.getByRole('table', { name: '' });
  await expect(documents.getByRole('row', { name: /RFP #1\.txt/ })).toContainText('Indexed');
  await page.getByLabel('Find a document').fill('missing');
  await expect(page.getByText('No files match these filters.')).toBeVisible();
  await page.getByLabel('Find a document').fill('rfp');
  await page.getByRole('button', { name: /View passages for RFP #1\.txt/ }).click();
  await expect(page.getByRole('region', { name: 'Document passages' })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Document passages' })).toContainText(passage.text);
});

test('opens and closes navigation on a phone without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const library = page.getByRole('region', { name: 'Indexed bids table' });
  await expect(library).toBeVisible();
  expect(await library.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Search' }).click();
  await expect(page.getByRole('heading', { name: 'Search', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).not.toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/documents?bid=Bid1');
  await expect(page.getByRole('heading', { name: file })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
