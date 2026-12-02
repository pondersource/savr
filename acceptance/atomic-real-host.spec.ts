import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { before, createFromCatalog, waitForSynced } from './test-utils';

// Same entry replacement mechanism as the pinned host's apps.spec.ts.
// Move this helper to the shared suite once available.
async function setSource(page: Page, source: string) {
  await page.evaluate(async (next) => {
    const store = window.store;
    const subject = new URL(location.href).searchParams.get('subject');
    if (!subject) throw new Error('Missing app subject');
    const app = await store.getResource(subject);
    for (const value of Object.values(app.getPropVals())) {
      if (typeof value !== 'string' || !value.includes(':')) continue;
      const child = await store.getResource(value).catch(() => undefined);
      if (!child) continue;
      const property = Object.entries(child.getPropVals()).find(
        ([, v]) => typeof v === 'string' && v.includes('export async function view'),
      )?.[0];
      if (!property) continue;
      await child.set(property, next);
      await child.save();
      return;
    }
    throw new Error('Could not find app entry point');
  }, source);
}

const seed = `export async function view({ root, store }) {
  const button = document.createElement('button');
  button.textContent = 'Seed legacy article';
  button.onclick = async () => {
    const { table, rowClass } = await store.getData();
    const row = await store.newResource({
      parent: table, isA: [rowClass], propVals: {
        'https://atomicdata.dev/properties/name': 'Previously saved article',
        'https://atomicdata.dev/properties/description': 'savr-article/v1:' + JSON.stringify({
          url: 'https://example.com/previous', body: 'The original saved body.',
          createdAt: '2026-10-12T10:00:00.000Z', read: false,
        }),
      },
    });
    const output = document.createElement('output');
    output.textContent = row.subject;
    root.append(output);
  };
  root.append(button);
}`;

test('Savr migrates and archives a saved article in a real Atomic host', async ({ page }) => {
  test.setTimeout(300_000);
  await before({ page });
  await createFromCatalog(page, 'App');
  const frame = page.frameLocator('iframe[title="App"]');
  await expect(frame.getByRole('button', { name: 'Add an item' })).toBeVisible({ timeout: 60_000 });
  await setSource(page, seed);
  await waitForSynced(page);
  await page.reload();
  await frame.getByRole('button', { name: 'Seed legacy article' }).click({ timeout: 60_000 });
  await expect(frame.locator('output')).toHaveText(/https?:/);
  const subject = await frame.locator('output').innerText();
  await waitForSynced(page);

  const bundlePath = process.env.APP_BUNDLE;
  if (!bundlePath) throw new Error('APP_BUNDLE is required');
  await setSource(page, readFileSync(bundlePath, 'utf8'));
  await waitForSynced(page);
  await page.reload();
  await expect(frame.getByText('Previously saved article', { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(frame.locator('#remotestorage-widget')).toHaveCount(0);
  await frame.getByText('Previously saved article', { exact: true }).click();
  await expect(frame.getByText('The original saved body.', { exact: true })).toBeVisible();
  await frame.getByRole('button', { name: 'Archive', exact: true }).click();
  const readBack = () => page.evaluate(async (id) => {
    const row = await window.store.getResource(id);
    const encoded = row.get('https://atomicdata.dev/properties/description');
    if (typeof encoded !== 'string' || !encoded.startsWith('savr-article/v1:')) return null;
    const data = JSON.parse(encoded.slice('savr-article/v1:'.length));
    return {
      state: data.article?.state,
      html: data.files?.['index.html']?.data,
      raw: data.files?.['raw.html']?.data,
    };
  }, subject);
  const expected = {
    state: 'archived',
    html: expect.stringContaining('The original saved body.'),
    raw: expect.stringContaining('The original saved body.'),
  };
  await expect.poll(readBack, { timeout: 60_000 }).toMatchObject(expected);
  await waitForSynced(page);
  await page.reload();
  await expect(frame.locator('#remotestorage-widget')).toHaveCount(0);
  await expect.poll(readBack, { timeout: 60_000 }).toMatchObject(expected);
});
