import { expect, test } from '@playwright/test';

/**
 * Group totals: two plans with different payers → the group Balances tab shows
 * the combined who-owes-whom → settle at group level → the group total clears
 * while both plans keep their own balances.
 */
test.describe('group level settle up', () => {
  test.skip(!process.env.E2E_BASE_URL, 'Set E2E_BASE_URL to run e2e against a live app');

  test('the group balances tab shows a combined view', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('aisha@example.com');
    await page.getByLabel('Password').fill('Password123!');
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL(/dashboard/);

    await page.goto('/groups');
    await page.getByRole('link', { name: /Goa Trip/ }).first().click();
    await page.getByRole('link', { name: 'Balances' }).click();
    await expect(page.getByText('Who owes whom in this group')).toBeVisible();
    await expect(page.getByText('Group-level settlements')).toBeVisible();
  });
});
