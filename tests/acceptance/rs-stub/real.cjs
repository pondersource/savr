// Helpers for the tests that use the real rs.js with storage-server.cjs.
const { randomUUID } = require('node:crypto');

const password = 'disposable-test-password';

/** Makes an account on the storage server at `origin`, such as http://localhost:8112. */
async function signUp(request, origin) {
  const username = 'u' + randomUUID().replaceAll('-', '');
  const response = await request.post(origin + '/signup', { form: { username, password, email: 'test@example.invalid' } });
  if (!response.ok()) throw new Error(`Signing up failed with status ${response.status()}`);
  return { username, password, address: username + '@' + new URL(origin).host };
}

/** Fills in the storage widget, which must show the choice of storages, and logs in. */
async function connect(page, account) {
  await page.locator('button.rs-choose-rs').click();
  await page.locator('input[name="rs-user-address"]').fill(account.address);
  await page.locator('button.rs-connect').click();
  await allow(page, account);
}

/** Logs in on the page of the storage server and lets the app in. */
async function allow(page, account) {
  await page.locator('input[name=password]').fill(account.password);
  await page.getByRole('button', { name: 'Allow', exact: true }).click();
}

module.exports = { signUp, connect, allow };
