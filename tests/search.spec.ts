import { test, expect } from '@playwright/test';

test('searches indexed content and previews a private file', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Search files' }).fill('Who coordinates Project Aurora?');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('Results for “Who coordinates Project Aurora?”')).toBeVisible({ timeout: 35_000 });
  const result = page.getByRole('article').filter({ hasText: 'graphon-sample.txt' }).first();
  await expect(result).toBeVisible();
  await expect(result.locator('.passage-text')).toContainText('Maya Chen');
  await expect(result.locator('.passage-place')).toContainText('Characters');
  await expect(page.locator('.index-status')).toContainText('searchable');
  await page.getByRole('button', { name: 'Keyword', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Keyword', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(result.locator('.passage-text')).toContainText('Maya Chen');
  const popupPromise = page.waitForEvent('popup');
  await result.getByRole('button', { name: 'Open ↗', exact: true }).click();
  const popup = await popupPromise;
  await expect(popup.locator('body')).toContainText('Maya Chen', { timeout: 30_000 });
  expect(popup.url().startsWith('blob:')).toBe(true);
  await popup.close();
});


test('hydrates PDF matches with real page labels', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Search files' }).fill('Aurora');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const pdf = page.getByRole('article').filter({ hasText: 'Divine_Comedy.pdf' });
  await expect(pdf.locator('.passage-place').first()).toContainText('Pages', { timeout: 35_000 });
  await expect(pdf.locator('.passage-text').first()).not.toBeEmpty();
  await page.screenshot({ path: 'test-results/search-passages-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/search-passages-mobile.png', fullPage: true });
});

test('shows indexing in progress and automatically updates readiness', async ({ page }) => {
  let ready = false;
  await page.route('**/api/index-status', route => route.fulfill({ json: {
    files: {}, counts: { preparing: 0, sending: 0, queued: 0, indexing: ready ? 0 : 1, ready: ready ? 3 : 2, failed: 0, unsupported: 0, unknown: 0 },
  } }));
  await page.route('**/api/search', route => route.fulfill({ json: { files: [], warnings: [], continuations: [], nextCursor: null } }));
  await page.goto('/');
  await expect(page.locator('.index-status')).toContainText('1 file is still indexing');
  await page.getByRole('textbox', { name: 'Search files' }).fill('new upload');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your files are still indexing' })).toBeVisible();
  ready = true;
  await expect(page.locator('.index-status')).toContainText('All 3 files are searchable.', { timeout: 15_000 });
});

test('renders image URLs, transcript times, per-span errors and continuations', async ({ page }) => {
  const key = 'users/local-owner/uploads/test-image.png';
  const span = { key, versionId: 'ver_test', unit: 'file' };
  const imageUrl = 'https://preview.example/match.png';
  const file = { id: 'mock', name: 'image.png', object_key: key, size: 100, content_type: 'image/png', created_at: new Date().toISOString(), versionId: 'ver_test', spans: [span], passages: [{ span, contentType: 'image/png', raw: { url: imageUrl } }, { span: { ...span, unit: 'seconds', start: 5, end: 10 }, lines: [{ start: 5, end: 10, text: 'Verbatim transcript' }] }, { span, error: { code: 'content_unavailable', message: 'This portion is unavailable.' } }] };
  await page.route(imageUrl, route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') }));
  await page.route('**/api/search', route => route.fulfill({ json: { files: [file], warnings: [], nextCursor: null, continuations: [{ spans: [span], include: ['text'] }] } }));
  await page.route('**/api/search/passages', route => route.fulfill({ json: { results: [{ span, text: 'Remaining passage exactly as returned.' }], next: null } }));
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Search files' }).fill('image');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const preview = page.getByRole('img', { name: /Matched image/ });
  await expect(preview).toHaveAttribute('src', imageUrl);
  await expect(preview).toBeVisible();
  await expect(page.locator('.transcript-line')).toContainText('0:05–0:10');
  await expect(page.getByText('This portion is unavailable.')).toBeVisible();
  await page.getByRole('button', { name: 'Load remaining passages' }).click();
  await expect(page.getByText('Remaining passage exactly as returned.')).toBeVisible();
});

test('retries retryable responses and preserves the search body for pagination', async ({ page }) => {
  const requests: Record<string, unknown>[] = [];
  await page.route('**/api/search', route => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.fulfill({ status: 409, headers: { 'Retry-After': '0' }, json: { error: 'Still indexing', retryable: true } });
    return route.fulfill({ json: { files: [], warnings: [], continuations: [], nextCursor: requests.length === 2 ? 'next-page' : null } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Keyword', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search files' }).fill('amber-lantern');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: 'Load more results' }).click();
  await expect(page.getByRole('button', { name: 'Load more results' })).toHaveCount(0);
  expect(requests).toEqual([{ query: 'amber-lantern', mode: 'keyword' }, { query: 'amber-lantern', mode: 'keyword' }, { query: 'amber-lantern', mode: 'keyword', cursor: 'next-page' }]);
});

test('rejects invalid modes and passage keys outside the library', async ({ request }) => {
  expect((await request.post('/api/search', { data: { query: 'Aurora', mode: 'invalid' } })).status()).toBe(400);
  expect((await request.post('/api/search/passages', { data: { spans: [{ key: 'someone-else/private.txt', versionId: 'ver_test', unit: 'file' }] } })).status()).toBe(400);
});
