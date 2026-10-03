import { expect, test } from '@playwright/test';
import { signIn, USERS } from './helpers';

/** Indexing needs the worker, which these tests don't start: they check the dashboard flows only. */
test.describe('knowledge dashboard (SPEC §32)', () => {
  test.beforeEach(({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
  });

  test('an admin adds an FAQ source, uploads a file, changes its language and deletes it', async ({
    page,
  }) => {
    const name = `E2E FAQ ${Date.now()}`;
    await signIn(page, USERS.admin);
    await page.getByRole('link', { name: 'Knowledge', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Knowledge' })).toBeVisible();

    await page.getByRole('button', { name: 'New source' }).click();
    await page.getByLabel('Type').selectOption('FAQ');
    await page.getByLabel('Name').fill(name);
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();

    await page.getByLabel('File', { exact: true }).setInputFiles({
      name: 'service-faq.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        'Q: When is the service department open?\nA: Monday to Friday, 7:30 to 5:30.\n',
      ),
    });
    await page.getByLabel('Title (optional)').fill('Service FAQ');
    await page.getByRole('button', { name: 'Upload' }).click();
    const row = page.locator('tbody tr', { hasText: 'Service FAQ' });
    await expect(row).toContainText('FAQ');
    await expect(row).toContainText('Pending');

    // Files over 20 MB are refused before they are sent.
    await page.getByLabel('File', { exact: true }).setInputFiles({
      name: 'huge.txt',
      mimeType: 'text/plain',
      buffer: Buffer.alloc(21 * 1024 * 1024, 'a'),
    });
    await page.getByRole('button', { name: 'Upload' }).click();
    await expect(page.getByText('That file is too large. The limit is 20 MB.')).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(1);

    await page.getByLabel('Language of Service FAQ').selectOption('fr-CA');
    await expect(page.getByLabel('Language of Service FAQ')).toHaveValue('fr-CA');

    await row.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('No documents yet.')).toBeVisible();

    await page.getByRole('button', { name: 'Delete source' }).click();
    await expect(page).toHaveURL(/\/en\/knowledge$/);
    await expect(page.getByRole('link', { name })).toHaveCount(0);
  });

  test('a website source shows its crawl settings and queues a crawl', async ({ page }) => {
    const name = `E2E site ${Date.now()}`;
    await signIn(page, USERS.admin);
    await page.goto('/en/knowledge');
    await page.getByRole('button', { name: 'New source' }).click();
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Website address').fill('https://www.rallye-demo.example.com/en');
    await page.getByRole('button', { name: 'Create' }).click();

    await expect(page.getByRole('heading', { name: 'Crawl settings' })).toBeVisible();
    await expect(page.getByLabel('Allowed domains (comma-separated)')).toHaveValue(
      'rallye-demo.example.com',
    );
    await page.getByLabel('Page limit').fill('25');
    await page.getByLabel('Re-crawl').selectOption('24');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();

    await page.getByRole('button', { name: 'Crawl now' }).click();
    await expect(page.getByText(/Crawl queued/)).toBeVisible();
    await expect(page.getByText('Not crawled yet.')).toBeVisible();

    await page.getByRole('button', { name: 'Delete source' }).click();
    await expect(page).toHaveURL(/\/en\/knowledge$/);
  });

  test('a manager reads the knowledge base in French without management controls', async ({
    page,
  }) => {
    await signIn(page, USERS.salesManagerFr, 'fr');
    await page.getByRole('link', { name: 'Connaissances', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Base de connaissances' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nouvelle source' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Tester une question' })).toHaveCount(0);
  });
});
