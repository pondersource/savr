const { defineConfig } = require('@playwright/test');
const { join } = require('node:path');

const app = (port, env) => ({
  command: `npm run dev:prod -- --host 127.0.0.1 --port ${port} --strictPort`,
  cwd: join(__dirname, '../..'),
  env: { VITE_CORS_PROXY: 'https://proxy.test/?url=', ...env },
  url: `http://127.0.0.1:${port}`,
  timeout: 120_000,
});

module.exports = defineConfig({
  testDir: '.',
  outputDir: '../../test-results/acceptance',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  use: {
    locale: 'en-US',
    serviceWorkers: 'block',
    // The browser cannot find any host but this computer. Tests answer for the other ones.
    launchOptions: { args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] },
  },
  projects: [
    { name: 'stub', testIgnore: 'remotestorage.spec.cjs', use: { baseURL: 'http://127.0.0.1:8250' } },
    { name: 'real rs.js', testMatch: 'remotestorage.spec.cjs', use: { baseURL: 'http://127.0.0.1:8251' } },
  ],
  webServer: [
    // RS_STUB replaces rs.js with rs-stub/, see vite.config.ts.
    app(8250, { RS_STUB: '1' }),
    app(8251, {}),
    { command: 'node rs-stub/storage-server.cjs 8252', cwd: __dirname, url: 'http://127.0.0.1:8252' },
  ],
});
