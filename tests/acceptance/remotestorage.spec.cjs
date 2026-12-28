// The test here with the real rs.js and a real storage server.
const { test, expect } = require('@playwright/test');
const { connect, signUp } = require('./rs-stub/real.cjs');
const { inList, saveArticle, sentence, serveWeb } = require('./web.cjs');

test('a saved page can be read in a fresh browser', async ({ browser, baseURL, request }) => {
  const account = await signUp(request, 'http://localhost:8252');
  const open = async () => {
    const page = await (await browser.newContext({ baseURL })).newPage();
    await page.goto('/');
    await page.locator('.rs-box-initial').click();
    await connect(page, account);
    await expect(page.locator('.rs-widget')).toHaveClass(/rs-state-connected/);
    return page;
  };

  const page = await open();
  await serveWeb(page);
  await saveArticle(page, 'Zebras at home');

  const fresh = await open();
  await expect(inList(fresh, 'Zebras at home')).toBeVisible({ timeout: 40_000 });
  await inList(fresh, 'Zebras at home').click();
  await expect(fresh.getByText(sentence)).toBeVisible();
  await page.context().close();
  await fresh.context().close();
});
