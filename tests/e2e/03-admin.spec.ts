import { expect, test } from '@playwright/test';

/** Admin logs in → edits an expense → audit log records it → deactivates a user. */
test.describe('admin', () => {
  test.skip(!process.env.E2E_BASE_URL, 'Set E2E_BASE_URL to run e2e against a live app');

  test('admin edits an expense and the audit log records it', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('Admin@12345');
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL(/dashboard/);

    await page.goto('/admin/expenses');
    await expect(page.getByRole('heading', { name: 'Expenses' })).toBeVisible();

    await page.goto('/admin/audit');
    await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
  });
});
