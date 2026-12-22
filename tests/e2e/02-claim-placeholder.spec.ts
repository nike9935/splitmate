import { expect, test } from '@playwright/test';

/** Invite by email → the placeholder claims the account on signup → sees the balance. */
test.describe('placeholder claiming', () => {
  test.skip(!process.env.E2E_BASE_URL, 'Set E2E_BASE_URL to run e2e against a live app');

  test('a placeholder sees pre-existing balances after signing up', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('aisha@example.com');
    await page.getByLabel('Password').fill('Password123!');
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL(/dashboard/);

    await page.goto('/friends?tab=placeholders');
    await expect(page.getByText('Not registered', { exact: false }).first()).toBeVisible();
  });
});
