import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const fixture = resolve('tests/fixtures/graphon-sample.txt');

test('uploads through the browser and downloads identical bytes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Keep it. Find it.' })).toBeVisible();
  let directPut = false;
  page.on('request', request => {
    if (request.method() === 'PUT' && new URL(request.url()).hostname === 'wsp8sboo28ctds1.storage.graphon.sh') directPut = true;
  });
  await page.getByLabel('Choose files', { exact: true }).setInputFiles(fixture);
  await expect(page.getByText('Uploaded ✓')).toBeVisible({ timeout: 60_000 });
  expect(directPut).toBe(true);
  const file = page.getByRole('article').filter({ hasText: 'graphon-sample.txt' }).first();
  await expect(file).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await file.getByRole('button', { name: 'Download graphon-sample.txt' }).click();
  const download = await downloadPromise;
  const downloaded = await readFile((await download.path())!);
  const original = await readFile(fixture);
  expect(downloaded.equals(original)).toBe(true);
  console.log(`Verified ${downloaded.length} bytes; SHA-256 ${createHash('sha256').update(downloaded).digest('hex')}`);
  await page.reload();
  await expect(page.getByRole('article').filter({ hasText: 'graphon-sample.txt' }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/library-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Keep it. Find it.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/library-mobile.png', fullPage: true });
});

test('explains expired upload links without storing a completed file', async ({ page }) => {
  await page.route('**/api/uploads', route => route.fulfill({ json: { id: 'test-only', url: 'https://storage.invalid/expired', expiresAt: Date.now() - 1000 } }));
  await page.goto('/');
  await page.getByLabel('Choose files', { exact: true }).setInputFiles(fixture);
  await expect(page.locator('main').getByRole('alert')).toContainText('upload link expired');
});

test('explains failed browser PUT requests', async ({ page }) => {
  await page.route('**/api/uploads', route => route.fulfill({ json: { id: 'test-only', url: 'https://storage.invalid/failure', expiresAt: Date.now() + 60_000 } }));
  await page.route('https://storage.invalid/failure', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await page.goto('/');
  await page.getByLabel('Choose files', { exact: true }).setInputFiles(fixture);
  await expect(page.locator('main').getByRole('alert')).toContainText('Upload failed (503)');
});

test('explains expired download links', async ({ page }) => {
  await page.route('**/api/files/*/download', route => route.fulfill({ json: { url: 'https://storage.invalid/expired', expiresAt: Date.now() - 1000 } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Download graphon-sample.txt' }).first().click();
  await expect(page.locator('main').getByRole('alert')).toContainText('download link expired');
});

test('rejects cross-origin requests and invalid uploads', async ({ request }) => {
  const blocked = await request.post('/api/uploads', { headers: { origin: 'https://untrusted.example' }, data: {} });
  expect(blocked.status()).toBe(403);
  const invalid = await request.post('/api/uploads', { data: { name: 'empty.txt', size: 0, contentType: 'text/plain' } });
  expect(invalid.status()).toBe(400);
  const missing = await request.post('/api/files/not-a-file/download', { data: {} });
  expect(missing.status()).toBe(404);
});
