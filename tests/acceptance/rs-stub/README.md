# Browser tests without a storage server

This folder replaces [rs.js](https://github.com/pondersource/remotestorage.js) while
an app is tested with Playwright. Connecting takes no login, and the test itself
holds the storage: it can look at what the app saved, change it, or take it offline.

It is an exact copy of `rs-stub/kit` in
[unhosted-app-test-suite](https://github.com/pondersource/unhosted-app-test-suite/tree/main/rs-stub).
The tests there run the same steps on the stand-in and on the real rs.js. Change it
there first, then copy the folder again.

## Load it in the app

When the app loads rs.js as a script of its own, tell the fixtures its address:

```js
test.use({ rsScript: '**/vendor/remotestorage.js' });
```

When rs.js is bundled, start the app with `RS_STUB=1` and let the bundler replace
`remotestoragejs` with `index.mjs`, or with `index.cjs` when the app uses `require()`:

```js
resolve: { alias: process.env.RS_STUB ? [{ find: /^remotestoragejs$/, replacement: stub }] : [] }
```

Without a test you can use the app this way too. Any address connects, and everything
stays in the browser.

## Write a test

```js
const { test: base, expect } = require('@playwright/test');
const { fixtures } = require('./rs-stub/playwright.cjs');

const test = base.extend(fixtures);

test('a note is saved', async ({ page, storage, newDevice }) => {
  await page.goto('/');
  // ... write a note ...
  await expect.poll(() => storage.paths('/notes/')).toHaveLength(1);

  const other = await newDevice();
  await other.goto('/');
  await expect(other.getByText('My note')).toBeVisible();
});
```

Set `serviceWorkers: 'block'` in the Playwright config. Otherwise a service worker can
answer in place of the test.

- `storage.paths(folder)`, `storage.read(path)`, `storage.json(path)` and
  `storage.contentType(path)` tell what is saved.
- `await storage.write(path, body, type)` and `await storage.remove(path)` do what
  another app would do. Connected devices get the change at once.
- `storage.offline = true` and `storage.unauthorized = true` make syncing fail.
  After setting one back, `await storage.notify()` syncs again.
- Pages start connected. `test.use({ connected: false })` starts them without a
  connection, and the storage widget then connects with `storage.userAddress`.
- `await newDevice()` opens a new browser on the same account.

## What it does not test

When a document was changed on this device and elsewhere, the stand-in emits a `conflict`
event and keeps the version of the storage. The pondersource build of rs.js can instead
hold such a change back until the app calls `sync.resolveInterruptedWrite()`, and reads in
that folder fail until then. Test that with the real rs.js.

There is no login, no provider (Solid, Dropbox and so on), no polling and no request to
a server. Keep at least one test with the real rs.js in each app. `storage-server.cjs`
starts a storage server for it, and `real.cjs` makes an account there and logs in:

```js
const { signUp, connect } = require('./rs-stub/real.cjs');

const account = await signUp(request, 'http://localhost:8112');
await page.goto('/');
await page.locator('.rs-box-initial').click();
await connect(page, account);
```
