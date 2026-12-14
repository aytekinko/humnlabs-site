const { test: base, expect } = require('@playwright/test');

const allowedHosts = new Set(['127.0.0.1', 'localhost']);

const test = base.extend({
  networkGuard: [
    async ({ context }, use) => {
      const externalRequests = [];

      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        const isHttpRequest = url.protocol === 'http:' || url.protocol === 'https:';

        if (isHttpRequest && !allowedHosts.has(url.hostname)) {
          externalRequests.push(url.href);
          await route.abort('blockedbyclient');
          return;
        }

        await route.continue();
      });

      await use();

      expect(
        externalRequests,
        `Unexpected external HTTP(S) requests: ${externalRequests.join(', ')}`,
      ).toEqual([]);
    },
    { auto: true },
  ],
});

test('homepage loads locally and exposes visible main content', async ({ page }) => {
  const response = await page.goto('/');

  expect(response && response.ok()).toBe(true);
  await expect(page.locator('main#main-content')).toBeVisible();
});

test('mobile navigation opens and closes with Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const toggle = page.locator('.mobile-nav-toggle');
  const navigation = page.locator('#main-nav');

  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(navigation).toHaveClass(/\bactive\b/);
  await expect(navigation).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(navigation).not.toHaveClass(/\bactive\b/);
  await expect(navigation).toBeHidden();
});

test('report status is public and no registration form is present', async ({ page }) => {
  for (const url of ['/', '/experiment/', '/privacy/', '/terms/']) {
    await page.goto(url);
    await expect(page.locator('form')).toHaveCount(0);
    await expect(page.locator('input[type="email"], input[name="email"]')).toHaveCount(0);
  }
  await page.goto('/#report');
  await expect(page.locator('#report')).toBeVisible();
  await expect(page.locator('#report')).toContainText('without registration');
  await page.goto('/#waitlist');
  await expect(page.locator('#waitlist')).toBeVisible();
});

test('privacy and terms links exist and resolve locally', async ({ page }) => {
  await page.goto('/');

  expect(await page.locator('a[href="/privacy/"]').count()).toBeGreaterThan(0);
  expect(await page.locator('a[href="/terms/"]').count()).toBeGreaterThan(0);

  const privacyResponse = await page.goto('/privacy/');
  expect(privacyResponse && privacyResponse.ok()).toBe(true);
  await expect(page.locator('main#main-content')).toBeVisible();

  const termsResponse = await page.goto('/terms/');
  expect(termsResponse && termsResponse.ok()).toBe(true);
  await expect(page.locator('main#main-content')).toBeVisible();
});

test('experiment link exists on the homepage', async ({ page }) => {
  await page.goto('/');

  expect(await page.locator('a[href="/experiment"]').count()).toBeGreaterThan(0);
});

test('completed experiment links to public report status', async ({ page }) => {
  await page.goto('/experiment/');

  await page.locator('#exp-begin-btn').click();
  await page.locator('#exp-start-btn').click();
  await expect(page.locator('#reaction-target')).toHaveAttribute('data-state', 'waiting');
  await page.locator('#reaction-alt-btn').click();

  const movementStart = page.locator('#movement-start-btn');
  await expect(movementStart).toBeVisible();
  await movementStart.click();

  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press(index % 2 === 0 ? 'ArrowRight' : 'ArrowLeft');
  }

  const typingInput = page.locator('#typing-input');
  await expect(typingInput).toBeVisible({ timeout: 8_000 });
  await typingInput.pressSequentially('human presence is not proof of identity', { delay: 20 });

  const result = page.locator('#phase-result');
  await expect(result).toHaveClass(/exp-phase--active/, { timeout: 5_000 });
  const resultContext = result.locator('.result-context');
  await expect(resultContext).toBeVisible();
  await expect(resultContext).toHaveText(
    'Want to follow the research beyond this experiment? View the status of the planned Human Presence & Trust Report. If published, it will be available on this website without registration.',
  );

  const reportCta = result.getByRole('link', { name: 'View Report Status' });
  await expect(reportCta).toHaveAttribute('href', '/#report');
  await reportCta.click();

  await expect(page).toHaveURL(/\/#report$/);
  await expect(page.locator('#report')).toBeVisible();
});


test('custom 404 page is accessible and excluded from indexing', async ({ page }) => {
  const response = await page.goto('/404.html');

  expect(response && response.ok()).toBe(true);
  await expect(page.locator('main#main-content')).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page isn’t here.');
  await expect(page.getByRole('link', { name: 'Return to HUMNLABS' })).toHaveAttribute('href', '/');
});
