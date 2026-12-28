// A web page to save, and the steps to save it in Savr.
const { expect } = require('@playwright/test');

const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sentence = 'Zebras have stripes, and no two of them have the same ones.';

const webPage = title => `<!doctype html><html><head><title>${title}</title><meta name="author" content="Zoe Writer"></head>
<body><article><h1>${title}</h1><p>${sentence}</p><img src="/zebra.png" width="300" height="200">
${'<p>This is a long paragraph about zebras and their stripes, written to be read by many people. </p>'.repeat(12)}
</article></body></html>`;

/** Answers in place of the CORS proxy: every page at example.org has its path as its title. */
async function serveWeb(page) {
  await page.route('https://proxy.test/**', route => {
    const target = new URL(new URL(route.request().url()).searchParams.get('url'));
    const headers = { 'access-control-allow-origin': '*' };
    if (target.host !== 'example.org') return route.fulfill({ status: 404, headers });
    if (target.pathname === '/zebra.png') return route.fulfill({ headers, contentType: 'image/png', body: picture });
    const title = decodeURIComponent(target.pathname.slice(1));
    return route.fulfill({ headers, contentType: 'text/html', body: webPage(title) });
  });
}

/** An article in the list. */
const inList = (page, title) => page.getByRole('listitem').filter({ hasText: title });

async function saveArticle(page, title) {
  await page.getByRole('button', { name: 'Add article' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('URL').fill('https://example.org/' + encodeURIComponent(title));
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(inList(page, title)).toBeVisible();
}

module.exports = { inList, saveArticle, sentence, serveWeb };
