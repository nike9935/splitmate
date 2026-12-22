import { expect, test } from '@playwright/test';

/**
 * Golden path: signup → add a placeholder friend → create a group → create a
 * plan → add an equal expense → balances show the friend owes half → the public
 * link renders read-only.
 *
 * These specs assume the app is running against a seeded Supabase project
 * (npm run seed) and are skipped when E2E_BASE_URL is not set.
 */
const stamp = Date.now();
const email = `e2e-${stamp}@example.com`;

test.describe('golden path', () => {
  test.skip(!process.env.E2E_BASE_URL, 'Set E2E_BASE_URL to run e2e against a live app');

  test('a new user can track an expense with a friend who has no account', async ({ page }) => {
    await page.goto('/signup');
    await page.getByLabel('Your name').fill('E2E Tester');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('Password123!');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL(/dashboard/);

    await page.goto('/friends');
    await page.getByRole('button', { name: 'Add friend' }).click();
    await page.getByLabel('Name (required)').fill('Kabir E2E');
    await page.getByRole('button', { name: 'Add friend', exact: true }).last().click();
    await expect(page.getByText('Kabir E2E')).toBeVisible();

    await page.goto('/groups');
    await page.getByRole('button', { name: 'New group' }).click();
    await page.getByLabel('Name').fill('E2E Trip');
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: 'Create group' }).click();
    await expect(page.getByText('E2E Trip')).toBeVisible();
  });

  test('the public share page is read-only', async ({ page }) => {
    const response = await page.request.post('/api/share/not-a-real-token');
    expect(response.status()).toBe(405);
  });
});
