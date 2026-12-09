import { test, expect } from '@playwright/test';

test.describe('RFP Intelligence - Page Navigation', () => {
  const pages = [
    { path: '/dashboard', title: 'Dashboard' },
    { path: '/ingest', title: 'Ingest' },
    { path: '/search', title: 'Search' },
    { path: '/ask', title: 'Ask' },
    { path: '/documents', title: 'Documents' },
    { path: '/extraction', title: 'Extraction' },
  ];

  for (const pg of pages) {
    test(`should load the ${pg.title} page`, async ({ page }) => {
      await page.goto(pg.path);
      await expect(page).toHaveTitle(/RFP Intelligence/);
      await expect(page.locator('h1')).toContainText(pg.title);
    });
  }

  test('should navigate between pages via sidebar', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.locator('h1')).toContainText('Dashboard');

    await page.click('nav a:has-text("Ingest")');
    await expect(page.locator('h1')).toContainText('Ingest');

    await page.click('nav a:has-text("Search")');
    await expect(page.locator('h1')).toContainText('Search');

    await page.click('nav a:has-text("Ask")');
    await expect(page.locator('h1')).toContainText('Ask');

    await page.click('nav a:has-text("Documents")');
    await expect(page.locator('h1')).toContainText('Documents');

    await page.click('nav a:has-text("Extraction")');
    await expect(page.locator('h1')).toContainText('Extraction');
  });

  test('should highlight active nav item', async ({ page }) => {
    await page.goto('/dashboard');
    const activeItem = page.locator('nav .nav-item.active');
    await expect(activeItem).toContainText('Dashboard');
  });

  test('keeps navigation available when the sidebar is collapsed', async ({ page }) => {
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('navigation').getByRole('link', { name: 'Documents' }).click();
    await expect(page.getByRole('heading', { name: 'Documents', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute('aria-expanded', 'true');
  });
});
