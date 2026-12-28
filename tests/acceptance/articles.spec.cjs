const { test: base, expect } = require('@playwright/test');
const { fixtures } = require('./rs-stub/playwright.cjs');
const { inList, saveArticle, sentence, serveWeb } = require('./web.cjs');

const test = base.extend(fixtures);

const folder = '/savr/saves/zebras-at-home/';
const metadata = folder + 'article.json';

/** Saves an article in the storage, as another device would. */
async function writeArticle(storage, slug, title) {
  await storage.write(`/savr/saves/${slug}/index.html`, `<h1>${title}</h1><p>${sentence}</p>`, 'text/html');
  await storage.write(`/savr/saves/${slug}/article.json`, {
    slug, title, url: 'https://example.org/' + slug, state: 'unread', publication: null, author: null,
    publishedDate: null, ingestDate: '2026-01-01T12:00:00.000Z', ingestPlatform: 'typescript/web', ingestSource: 'url',
    mimeType: 'text/html', wordCount: 200, progress: 0,
  }, 'application/json');
}

test('a saved page can be read here and on a second device', async ({ page, storage, newDevice }) => {
  await serveWeb(page);
  await page.goto('/');
  await saveArticle(page, 'Zebras at home');

  await expect.poll(() => storage.json(metadata)).toMatchObject({
    slug: 'zebras-at-home', title: 'Zebras at home', author: 'Zoe Writer', url: 'https://example.org/Zebras%20at%20home', state: 'unread',
  });
  expect(storage.contentType(folder + 'index.html')).toBe('text/html');
  expect(storage.read(folder + 'index.html')).toContain(sentence);
  expect(storage.read(folder + 'raw.html')).toContain('<title>Zebras at home</title>');
  // The picture is saved along with the page.
  const [picture] = storage.paths(folder + 'resources/');
  expect(storage.read(picture)).toMatch(/^data:image\//);

  // The second device cannot reach the web page, so it reads what is in the storage.
  const other = await newDevice();
  for (const device of [page, other]) {
    await device.goto('/');
    await inList(device, 'Zebras at home').click();
    await expect(device.getByRole('heading', { name: 'Zebras at home' })).toBeVisible();
    await expect(device.getByText(sentence)).toBeVisible();
  }
});

test('an article moves to the archive and back, and can be a favorite', async ({ page, storage }) => {
  await writeArticle(storage, 'zebras-at-home', 'Zebras at home');
  await page.goto('/');
  const article = inList(page, 'Zebras at home');
  const choose = async name => {
    await article.getByRole('button').click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };

  await choose('Mark favorite');
  await expect.poll(() => storage.json(metadata).favorite).toBe(true);
  await choose('Archive');
  await expect(article).toBeHidden();
  await expect.poll(() => storage.json(metadata).state).toBe('archived');
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await choose('Unarchive');
  await expect(article).toBeHidden();
  await expect.poll(() => storage.json(metadata)).toMatchObject({ state: 'unread', favorite: true });
});

test('the title and author can be changed', async ({ page, storage }) => {
  await serveWeb(page);
  await page.goto('/');
  await saveArticle(page, 'Zebras at home');
  await inList(page, 'Zebras at home').click();
  await page.getByTestId('article-page-menu-button').click();
  await page.getByRole('menuitem', { name: 'Edit Info' }).click();
  await page.getByLabel('Title').fill('Zebras abroad');
  await page.getByLabel('Author').fill('Yves Editor');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Zebras abroad' })).toBeVisible();
  await expect.poll(() => storage.json(metadata)).toMatchObject({ title: 'Zebras abroad', author: 'Yves Editor' });
  await expect.poll(() => storage.read(folder + 'index.html')).toContain('Yves Editor');
  expect(storage.read(folder + 'index.html')).toContain(sentence);
  await page.goto('/');
  await expect(inList(page, 'Zebras abroad')).toBeVisible();
});

test('a deleted article leaves nothing behind, and goes away on the other device', async ({ page, storage, newDevice }) => {
  await serveWeb(page);
  await writeArticle(storage, 'lions', 'Lions');
  await page.goto('/');
  await saveArticle(page, 'Zebras at home');
  await expect.poll(() => storage.paths(folder)).toContain(metadata);
  const other = await newDevice();
  await other.goto('/');
  await expect(inList(other, 'Zebras at home')).toBeVisible();

  await inList(page, 'Zebras at home').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(inList(page, 'Zebras at home')).toBeHidden();
  await expect.poll(() => storage.paths()).toEqual(['/savr/saves/lions/article.json', '/savr/saves/lions/index.html']);
  await expect(inList(other, 'Zebras at home')).toBeHidden();
  await expect(inList(other, 'Lions')).toBeVisible();
});

test('changes from elsewhere show up while the list is open', async ({ page, storage }) => {
  await writeArticle(storage, 'lions', 'Lions');
  await page.goto('/');
  await expect(inList(page, 'Lions')).toBeVisible();
  await writeArticle(storage, 'zebras-at-home', 'Zebras at home');
  await expect(inList(page, 'Zebras at home')).toBeVisible();
  await storage.write(metadata, { ...storage.json(metadata), title: 'Zebras abroad' }, 'application/json');
  await expect(inList(page, 'Zebras abroad')).toBeVisible();
  await storage.remove('/savr/saves/lions/index.html');
  await storage.remove('/savr/saves/lions/article.json');
  await expect(inList(page, 'Lions')).toBeHidden();
});

test('changes made while the storage is out of reach are synced later', async ({ page, storage }) => {
  await serveWeb(page);
  await writeArticle(storage, 'lions', 'Lions');
  await page.goto('/');
  await expect(inList(page, 'Lions')).toBeVisible();

  storage.offline = true;
  await saveArticle(page, 'Zebras at home');
  await inList(page, 'Lions').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
  await expect(inList(page, 'Lions')).toBeHidden();
  // The list changes first; this message comes when rs.js has the change too.
  await expect(page.getByText('Article archived')).toBeVisible();
  await page.reload();
  await expect(inList(page, 'Zebras at home')).toBeVisible();
  expect(storage.paths(folder)).toEqual([]);
  expect(storage.json('/savr/saves/lions/article.json').state).toBe('unread');

  storage.offline = false;
  await storage.notify();
  await expect.poll(() => storage.paths(folder)).toContain(metadata);
  await expect.poll(() => storage.json('/savr/saves/lions/article.json').state).toBe('archived');
  await expect(inList(page, 'Zebras at home')).toBeVisible();
});

test.describe('without a connection', () => {
  test.use({ connected: false });

  test('articles from before connecting are kept and join those in the storage', async ({ page, storage }) => {
    await serveWeb(page);
    await writeArticle(storage, 'lions', 'Lions');
    await page.goto('/');
    await saveArticle(page, 'Zebras at home');
    expect(storage.paths(folder)).toEqual([]);

    await page.locator('.rs-box-initial').click();
    await page.locator('button.rs-choose-rs').click();
    await page.locator('input[name=rs-user-address]').fill('someone@else.test');
    await page.locator('button.rs-connect').click();
    await expect(page.locator('.rs-box-sign-in')).toContainText('not found');
    await page.locator('input[name=rs-user-address]').fill(storage.userAddress);
    await page.locator('button.rs-connect').click();
    await expect(page.locator('.rs-widget')).toHaveClass(/rs-state-connected/);

    await expect(inList(page, 'Lions')).toBeVisible();
    await expect(inList(page, 'Zebras at home')).toBeVisible();
    await expect.poll(() => storage.paths(folder)).toContain(metadata);
  });
});
