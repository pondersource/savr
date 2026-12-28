/*
 * Playwright fixtures for apps that run on the stand-in for remoteStorage.js in browser.js.
 * See README.md. Change it in pondersource/unhosted-app-test-suite, not in an app.
 *
 *   const { test: base, expect } = require('@playwright/test');
 *   const test = base.extend(require('./rs-stub/playwright.cjs').fixtures);
 */
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const browserScript = join(__dirname, 'browser.js');

/** One account's storage, kept in the test process. Several devices can connect to it. */
class FakeStorage {
  constructor({ userAddress = 'tester@storage.test', href = 'https://storage.test/tester' } = {}) {
    this.userAddress = userAddress;
    this.href = href;
    /** Set to true to let every sync fail as if the network is gone. */
    this.offline = false;
    /** Set to true to let every sync fail as if access was withdrawn. */
    this.unauthorized = false;
    this.documents = new Map();
    this.devices = new Set();
    this.revision = 0;
  }

  /** All document paths, or those in one folder. */
  paths(folder = '/') {
    return [...this.documents.keys()].filter(path => path.startsWith(folder)).sort();
  }

  /** A document's text, or a Buffer for a binary one. */
  read(path) {
    const doc = this.documents.get(path);
    if (!doc) return undefined;
    return doc.base64 === undefined ? doc.text : Buffer.from(doc.base64, 'base64');
  }

  json(path) {
    const text = this.read(path);
    return text === undefined ? undefined : JSON.parse(text);
  }

  contentType(path) {
    return this.documents.get(path)?.type;
  }

  /** Saves a string, a Buffer or a JSON object, as another app or device would. */
  async write(path, body, type) {
    const doc = Buffer.isBuffer(body)
      ? { type: type || 'application/octet-stream', base64: body.toString('base64') }
      : typeof body === 'string'
        ? { type: type || 'text/plain', text: body }
        : { type: type || 'application/json; charset=UTF-8', text: JSON.stringify(body) };
    this.set(path, doc);
    await this.notify();
  }

  async remove(path) {
    this.set(path, null);
    await this.notify();
  }

  set(path, doc) {
    if (doc) this.documents.set(path, { ...doc, revision: String(++this.revision) });
    else this.documents.delete(path);
  }

  /** Lets the connected devices sync. rs.js would find out at its next poll. */
  async notify(except) {
    await Promise.all([...this.devices].filter(device => device !== except).map(device => device.sync()));
  }

  sync({ roots, changes }) {
    if (this.offline) return { error: 'Offline', message: 'Network request failed.' };
    if (this.unauthorized) return { error: 'Unauthorized', message: 'App authorization expired or revoked.' };
    const conflicts = [];
    let changed = false;
    for (const { path, known, doc } of changes) {
      const current = this.documents.get(path);
      if (current ? current.revision !== known : known && doc) {
        // As in rs.js, the version in the storage wins, also when it was deleted there.
        conflicts.push(path);
        continue;
      }
      if (current || doc) changed = true;
      this.set(path, doc);
    }
    const documents = Object.fromEntries([...this.documents].filter(([path]) => roots.some(root => path.startsWith(root))));
    return { answer: { documents, conflicts }, changed };
  }

  /** Attaches a browser context, which is one device. */
  async attach(context, { connected = false } = {}) {
    const device = new Device(this, context, connected);
    this.devices.add(device);
    context.once('close', () => this.devices.delete(device));
    await context.exposeBinding('__rsStubCall', (source, action, args) => device.call(action, args));
    await context.route(this.href + '/**', route => this.serve(route));
    return device;
  }

  /** Answers for public addresses, such as shared pictures. */
  async serve(route) {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(new URL(this.href).pathname.length));
    const headers = { 'access-control-allow-origin': '*' };
    if (!path.startsWith('/public/')) return route.fulfill({ status: 401, headers });
    const body = this.read(path);
    if (body === undefined) return route.fulfill({ status: 404, headers });
    return route.fulfill({ body, contentType: this.contentType(path), headers });
  }
}

class Device {
  constructor(storage, context, connected) {
    this.storage = storage;
    this.context = context;
    this.session = connected ? this.login('remotestorage') : null;
  }

  login(backend) {
    return { backend, userAddress: this.storage.userAddress, href: this.storage.href };
  }

  async call(action, args) {
    if (action === 'session') return this.session;
    if (action === 'disconnect') {
      this.session = null;
      return null;
    }
    if (action === 'connect') {
      if (args.userAddress !== this.storage.userAddress) return { error: 'DiscoveryError', message: 'User address was not found.' };
      this.session = this.login(args.backend);
      return { session: this.session };
    }
    if (action !== 'sync') throw new Error('Unknown action: ' + action);
    const result = this.storage.sync(args);
    if (result.changed) void this.storage.notify(this);
    return result.answer || result;
  }

  async sync() {
    if (!this.session) return;
    await Promise.all(this.context.pages().map(page => page.evaluate(() => globalThis.__rsStub?.__remoteChanged())
      // A page that is loading or closing syncs when it starts again.
      .catch(() => {})));
  }
}

/** For apps that load rs.js as a script of its own: serves the stand-in at that address. */
async function serveStub(context, url) {
  await context.route(url, route => route.fulfill({ contentType: 'text/javascript', body: readFileSync(browserScript, 'utf8') }));
}

const fixtures = {
  /** Whether each device starts connected. Override with `test.use({ connected: false })`. */
  connected: [true, { option: true }],
  /** The address of rs.js, for apps that load it as a script of its own. */
  rsScript: [undefined, { option: true }],
  storage: async ({}, use) => {
    await use(new FakeStorage());
  },
  context: async ({ context, storage, connected, rsScript }, use) => {
    if (rsScript) await serveStub(context, rsScript);
    await storage.attach(context, { connected });
    await use(context);
  },
  /** Opens a fresh browser on the same account: `const page = await newDevice()`. */
  newDevice: async ({ browser, contextOptions, baseURL, storage, connected, rsScript }, use) => {
    const contexts = [];
    await use(async (options = {}) => {
      const context = await browser.newContext({ baseURL, serviceWorkers: 'block', ...contextOptions, ...options.context });
      contexts.push(context);
      if (rsScript) await serveStub(context, rsScript);
      await storage.attach(context, { connected: options.connected ?? connected });
      return context.newPage();
    });
    await Promise.all(contexts.map(context => context.close()));
  },
};

module.exports = { FakeStorage, fixtures, serveStub, browserScript };
