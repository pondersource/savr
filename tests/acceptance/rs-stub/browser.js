/*
 * A stand-in for remoteStorage.js in browser tests. No server, no OAuth, no polling.
 *
 * Source: https://github.com/pondersource/unhosted-app-test-suite/tree/main/rs-stub
 * App repositories carry an exact copy of this folder. Change it there, not in an app.
 *
 * Sets `globalThis.RemoteStorage`, so it works as a plain script and from index.mjs and
 * index.cjs. Documents are kept in localStorage, like the device's cache of rs.js. When
 * playwright.cjs is attached, connecting syncs them with a storage in the test process.
 * Written without optional chaining, because some apps bundle with webpack 4.
 */
(function () {
  'use strict';

  const PREFIX = 'rs-stub:';
  const memory = new Map();
  const disk = {
    get(key) {
      try { return localStorage.getItem(PREFIX + key); } catch (e) { return memory.has(key) ? memory.get(key) : null; }
    },
    set(key, value) {
      try { localStorage.setItem(PREFIX + key, value); } catch (e) { memory.set(key, value); }
    },
    remove(key) {
      try { localStorage.removeItem(PREFIX + key); } catch (e) { memory.delete(key); }
    },
    keys() {
      try { return Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).map(k => k.slice(PREFIX.length)); }
      catch (e) { return [...memory.keys()]; }
    },
  };

  const isFolder = path => path.endsWith('/');
  const cleanPath = path => path.replace(/\/+/g, '/').split('/').map(encodeURIComponent).join('/').replace(/'/g, '%27');

  function toBase64(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(text);
  }

  /** A document as it is stored: { type, revision, text } or { type, revision, base64 }. */
  function encode(body, type) {
    if (typeof body === 'string') return { type, text: body };
    if (body instanceof ArrayBuffer) return { type, base64: toBase64(new Uint8Array(body)) };
    if (ArrayBuffer.isView(body)) return { type, base64: toBase64(new Uint8Array(body.buffer, body.byteOffset, body.byteLength)) };
    return { type, text: JSON.stringify(body) };
  }

  function decode(doc) {
    if (!doc) return undefined;
    if (doc.base64 === undefined) return doc.text;
    return Uint8Array.from(atob(doc.base64), c => c.charCodeAt(0)).buffer;
  }

  class EventHandling {
    addEvents(names) {
      if (!this._handlers) this._handlers = {};
      names.forEach(name => { this._handlers[name] = []; });
    }
    _validateEvent(name) {
      if (!(name in this._handlers)) throw new Error('Unknown event: ' + name);
    }
    addEventListener(name, handler) {
      if (typeof name !== 'string') throw new Error('Argument eventName should be a string');
      if (typeof handler !== 'function') throw new Error('Argument handler should be a function');
      this._validateEvent(name);
      this._handlers[name].push(handler);
    }
    on(name, handler) { return this.addEventListener(name, handler); }
    removeEventListener(name, handler) {
      this._validateEvent(name);
      const index = this._handlers[name].indexOf(handler);
      if (index >= 0) this._handlers[name].splice(index, 1);
    }
    _emit(name, event) {
      this._validateEvent(name);
      this._handlers[name].slice().forEach(handler => handler(event));
    }
  }

  function namedError(name) {
    const type = function (message) {
      this.name = name;
      this.message = message;
      this.stack = new Error().stack;
    };
    type.prototype = Object.create(Error.prototype);
    type.prototype.constructor = type;
    return type;
  }
  const DiscoveryError = namedError('DiscoveryError');
  const SyncError = namedError('SyncError');
  const Unauthorized = namedError('Unauthorized');
  const SchemaNotFound = namedError('SchemaNotFound');

  const Types = {
    uris: {},
    schemas: {},
    declare(moduleName, alias, uri, schema) {
      this.uris[moduleName + '/' + alias] = uri;
      this.schemas[uri] = schema;
    },
    resolveAlias(alias) { return this.uris[alias]; },
    getSchema(uri) { return this.schemas[uri]; },
    inScope(moduleName) {
      return Object.keys(this.uris).filter(alias => alias.startsWith(moduleName + '/'))
        .reduce((found, alias) => Object.assign(found, { [this.uris[alias]]: this.schemas[this.uris[alias]] }), {});
    },
  };

  /** The JSON Schema keywords that the data modules rely on, not all of them. Returns the first problem. */
  function schemaProblem(value, schema, path) {
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    const fits = type => type === actual || type === 'any' || (type === 'integer' && Number.isInteger(value));
    if (schema.type && ![].concat(schema.type).some(fits)) return { path, message: 'Invalid type: ' + actual + ' (expected ' + schema.type + ')' };
    if (schema.enum && !schema.enum.some(option => JSON.stringify(option) === JSON.stringify(value))) return { path, message: 'No enum match for: ' + JSON.stringify(value) };
    if (schema.pattern && actual === 'string' && !new RegExp(schema.pattern).test(value)) return { path, message: 'String does not match pattern: ' + schema.pattern };
    if (actual === 'object') {
      const missing = Array.isArray(schema.required) && schema.required.find(name => value[name] === undefined);
      if (missing) return { path, message: 'Missing required property: ' + missing };
      for (const name of Object.keys(value)) {
        const property = schema.properties && schema.properties[name];
        if (value[name] === undefined) continue;
        if (property) {
          const problem = schemaProblem(value[name], property, path + '/' + name);
          if (problem) return problem;
        } else if (schema.additionalProperties === false) {
          return { path: path + '/' + name, message: 'Additional properties not allowed' };
        }
      }
    }
    if (actual === 'array' && schema.items && !Array.isArray(schema.items)) {
      for (let i = 0; i < value.length; i++) {
        const problem = schemaProblem(value[i], schema.items, path + '/' + i);
        if (problem) return problem;
      }
    }
    return null;
  }

  class BaseClient extends EventHandling {
    constructor(storage, base) {
      super();
      if (!isFolder(base)) throw 'Not a folder: ' + base;
      this.storage = storage;
      this.base = base;
      this.moduleName = base.length > 2 ? base.split('/')[1] : 'root';
      this.schemas = { configurable: true, get: () => Types.inScope(this.moduleName) };
      this.addEvents(['change']);
      this.on = this.on.bind(this);
      storage.onChange(base, event => this._emit('change', event));
    }
    scope(path) { return new BaseClient(this.storage, this.makePath(path)); }
    makePath(path) {
      if (this.base === '/') return (path[0] === '/' ? '' : '/') + path;
      return this.base + (path || '');
    }
    _assertDocumentPath(method, path) {
      if (typeof path !== 'string') throw `Argument 'path' of baseClient.${method} must be a string`;
      if (path === '' || isFolder(path)) throw 'Not a document: ' + path;
    }
    _folder(path) {
      if (typeof path !== 'string') return '';
      if (path.length > 0 && !isFolder(path)) throw 'Not a folder: ' + path;
      return path;
    }
    async getListing(path, maxAge) {
      const response = await this.storage.get(this.makePath(this._folder(path)), maxAge);
      return response.statusCode === 404 ? {} : response.body;
    }
    async getAll(path, maxAge) {
      path = this._folder(path);
      const response = await this.storage.get(this.makePath(path), maxAge);
      if (response.statusCode === 404) return {};
      const all = response.body;
      for (const name of Object.keys(all)) {
        let body = (await this.storage.get(this.makePath(path + name), maxAge)).body;
        if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { /* not JSON */ } }
        if (typeof body === 'object') all[name] = body;
      }
      return all;
    }
    async getFile(path, maxAge) {
      this._assertDocumentPath('getFile', path);
      const response = await this.storage.get(this.makePath(path), maxAge);
      return { data: response.body, contentType: response.contentType, revision: response.revision };
    }
    async storeFile(contentType, path, body) {
      if (typeof contentType !== 'string') throw "Argument 'contentType' of baseClient.storeFile must be a string";
      this._assertDocumentPath('storeFile', path);
      if (typeof body !== 'string' && typeof body !== 'object') throw "Argument 'body' of baseClient.storeFile must be a string, ArrayBuffer, or ArrayBufferView";
      return (await this.storage.put(this.makePath(path), body, contentType)).revision;
    }
    async getObject(path, maxAge) {
      this._assertDocumentPath('getObject', path);
      const response = await this.storage.get(this.makePath(path), maxAge);
      if (typeof response.body !== 'string') return response.body;
      try { return JSON.parse(response.body); }
      catch (e) { throw new Error('Not valid JSON: ' + this.makePath(path)); }
    }
    async storeObject(typeAlias, path, object) {
      if (typeof typeAlias !== 'string') throw "Argument 'typeAlias' of baseClient.storeObject must be a string";
      this._assertDocumentPath('storeObject', path);
      if (typeof object !== 'object') throw "Argument 'object' of baseClient.storeObject must be an object";
      object['@context'] = Types.resolveAlias(this.moduleName + '/' + typeAlias) || this._defaultTypeURI(typeAlias);
      const result = this.validate(object);
      if (!result.valid) throw result;
      return (await this.storage.put(this.makePath(path), JSON.stringify(object), 'application/json; charset=UTF-8')).revision;
    }
    async remove(path) {
      this._assertDocumentPath('remove', path);
      return this.storage.delete(this.makePath(path));
    }
    async getItemURL(path) {
      if (typeof path !== 'string') throw "Argument 'path' of baseClient.getItemURL must be a string";
      return this.storage.connected ? this.storage.remote.href + cleanPath(this.makePath(path)) : undefined;
    }
    cache(path, strategy) {
      this.storage.caching.set(this.makePath(path), strategy || 'ALL');
      return this;
    }
    declareType(alias, uriOrSchema, schema) {
      if (!schema && typeof uriOrSchema === 'string') throw new Error('declareType() requires a JSON Schema object to be passed, in order to validate object types/formats');
      Types.declare(this.moduleName, alias, schema ? uriOrSchema : this._defaultTypeURI(alias), schema || uriOrSchema);
    }
    validate(object) {
      const schema = Types.getSchema(object['@context']);
      if (!schema) {
        const error = new SchemaNotFound('Schema not found');
        error.message = 'Schema not found: ' + object['@context'];
        throw error;
      }
      const problem = schemaProblem(object, schema, '');
      return { valid: !problem, error: problem && { message: problem.message, dataPath: problem.path }, missing: [] };
    }
    _defaultTypeURI(alias) {
      return 'http://remotestorage.io/spec/modules/' + encodeURIComponent(this.moduleName) + '/' + encodeURIComponent(alias);
    }
  }
  BaseClient.Types = Types;

  class Access {
    constructor() { this.reset(); }
    get scopes() { return Object.keys(this.scopeModeMap).map(name => ({ name, mode: this.scopeModeMap[name] })); }
    get scopeParameter() { return this.scopes.map(s => s.name + ':' + s.mode).join(' '); }
    get rootPaths() {
      if (this.scopeModeMap['*']) return ['/'];
      return [].concat(...Object.keys(this.scopeModeMap).map(name => ['/' + name + '/', '/public/' + name + '/']));
    }
    claim(scope, mode) {
      if (typeof scope !== 'string' || !scope || scope.includes('/')) throw new Error('Scope should be a non-empty string without forward slashes');
      if (!/^rw?$/.test(mode)) throw new Error("Mode should be either 'r' or 'rw'");
      this.scopeModeMap[scope] = mode;
    }
    get(scope) { return this.scopeModeMap[scope]; }
    remove(scope) { delete this.scopeModeMap[scope]; }
    checkPermission(scope, mode) {
      const actual = this.get(scope);
      return actual && (mode === 'r' || actual === 'rw');
    }
    checkPathPermission(path, mode) {
      const match = path.replace(/^\/public/, '').match(/^\/([^/]*)\//);
      return !!(this.checkPermission('*', mode) || this.checkPermission(match ? match[1] : '*', mode));
    }
    reset() { this.scopeModeMap = {}; }
    setStorageType() {}
  }

  class Caching {
    constructor(access) { this._access = access; this.reset(); }
    set(path, strategy) {
      if (typeof path !== 'string') throw new Error('path should be a string');
      if (!isFolder(path)) throw new Error('path should be a folder');
      if (!this._access.checkPathPermission(path, 'r')) throw new Error('No access to path "' + path + '". You must claim access to it first.');
      if (!/^(FLUSH|SEEN|ALL)$/.test(strategy)) throw new Error("strategy should be 'FLUSH', 'SEEN', or 'ALL'");
      this._rootPaths[path] = strategy;
    }
    enable(path) { this.set(path, 'ALL'); }
    disable(path) { this.set(path, 'FLUSH'); }
    checkPath(path) {
      if (this._rootPaths[path]) return this._rootPaths[path];
      return path === '/' ? 'SEEN' : this.checkPath(path.replace(/[^/]+\/?$/, ''));
    }
    reset() { this._rootPaths = {}; }
  }

  class RemoteStorage extends EventHandling {
    constructor(config) {
      super();
      config = config || {};
      this.config = Object.assign({}, config, {
        changeEvents: Object.assign({ local: true, window: false, remote: true, conflict: true }, config.changeEvents),
      });
      this.addEvents([
        'ready', 'authing', 'connecting', 'pod-not-selected', 'connected', 'disconnected',
        'not-connected', 'conflict', 'error', 'features-loaded',
        'scope-change-required', 'sync-interval-change', 'sync-started', 'sync-req-done', 'sync-done',
        'wire-busy', 'wire-done', 'network-offline', 'network-online',
      ]);
      this.apiKeys = {};
      this.access = new Access();
      this.caching = new Caching(this.access);
      this.backend = 'remotestorage';
      this.scopeChangeRequired = false;
      this.syncStopped = false;
      this.remote = Object.assign(new EventHandling(), { connected: false, online: true, userAddress: null, href: null, token: null, storageApi: null, configure() {} });
      this.remote.addEvents(['connected', 'not-connected']);
      this.sync = { sync: () => this.startSync() };
      this._pathHandlers = [];
      this._syncInterval = 10000;
      this._backgroundSyncInterval = 60000;
      this._requestTimeout = 30000;
      this._syncing = Promise.resolve();
      globalThis.__rsStub = this;
      (this.config.modules || []).forEach(module => this.addModule(module));
      // rs.js loads its features asynchronously too, so an app can add handlers first.
      // Reads and writes wait for them, but not for the first sync.
      this._featuresLoaded = new Promise(resolve => {
        setTimeout(() => this._load(resolve), 0);
      });
    }

    get connected() { return this.remote.connected; }

    async _load(done) {
      const session = await this._call('session');
      if (session) this._setSession(session);
      this._allLoaded = true;
      done();
      this._emit('features-loaded');
      this._emit('ready');
      this._fireInitial();
      if (this.connected) {
        this._emit('connected');
        await this.startSync();
      } else {
        this._emit('not-connected');
      }
    }

    _setSession(session) {
      this.backend = session.backend;
      Object.assign(this.remote, { connected: true, userAddress: session.userAddress, href: session.href, token: 'stub-token', storageApi: 'draft-dejong-remotestorage-22' });
    }

    /** Asks the storage in the test process. Without one, connecting works and nothing leaves the browser. */
    async _call(action, args) {
      if (typeof globalThis.__rsStubCall === 'function') return globalThis.__rsStubCall(action, args || {});
      if (action === 'connect') {
        const session = { backend: args.backend, userAddress: args.userAddress, href: 'https://storage.test/' };
        disk.set('session', JSON.stringify(session));
        return { session };
      }
      if (action === 'disconnect') return disk.remove('session');
      if (action === 'session') return JSON.parse(disk.get('session'));
      return {};
    }

    on(name, handler) {
      super.on(name, handler);
      if (!this._allLoaded) return;
      const already = { 'features-loaded': true, ready: true, connected: this.connected, 'not-connected': !this.connected };
      if (already[name]) setTimeout(handler, 0);
    }

    onChange(path, handler) { this._pathHandlers.push({ path, handler }); }

    _change(path, origin, before, after, common) {
      if (!this.config.changeEvents[origin]) return;
      const value = doc => {
        const body = decode(doc);
        if (typeof body !== 'string' || (doc.type && !/^application\/(.*)json(.*)/.test(doc.type))) return body;
        try { return JSON.parse(body); } catch (e) { return body; }
      };
      for (const { path: base, handler } of this._pathHandlers.slice()) {
        if (!path.startsWith(base)) continue;
        handler(Object.assign({
          path, origin, relativePath: path.slice(base.length),
          oldValue: before ? value(before) : undefined, oldContentType: before && before.type,
          newValue: after ? value(after) : undefined, newContentType: after && after.type,
        }, common === undefined ? {} : {
          lastCommonValue: common ? value(common) : undefined, lastCommonContentType: common ? common.type : undefined,
        }));
      }
    }

    // The device's own copy of the documents.
    _read(path) { return JSON.parse(disk.get('file:' + path)); }
    _write(path, doc) {
      if (doc) disk.set('file:' + path, JSON.stringify(doc));
      else disk.remove('file:' + path);
    }
    _paths() { return disk.keys().filter(key => key.startsWith('file:')).map(key => key.slice(5)).sort(); }
    /** Path to the revision the storage had, for each change that the storage does not have yet. */
    get _pending() { return JSON.parse(disk.get('pending')) || {}; }
    set _pending(pending) { disk.set('pending', JSON.stringify(pending)); }

    _fireInitial() {
      this._paths().forEach(path => this._change(path, 'local', null, this._read(path)));
    }

    async get(path, maxAge) {
      await this._featuresLoaded;
      // As in rs.js, a connected device reads what it has not fetched yet from the storage,
      // unless the app asks for the local copy with `maxAge` false.
      if (maxAge !== false && this.connected && this.remote.online && !this._fetched) await this.startSync();
      if (!isFolder(path)) {
        const doc = this._read(path);
        return doc ? { statusCode: 200, body: decode(doc), contentType: doc.type, revision: doc.revision } : { statusCode: 404 };
      }
      const body = {};
      for (const found of this._paths()) {
        if (found.startsWith(path)) body[found.slice(path.length).replace(/\/.*/, '/')] = true;
      }
      return Object.keys(body).length ? { statusCode: 200, body } : { statusCode: 404 };
    }

    async put(path, body, contentType) {
      await this._featuresLoaded;
      return this._save(path, encode(body, contentType));
    }

    async delete(path) {
      await this._featuresLoaded;
      return this._read(path) ? this._save(path, null) : { statusCode: 200 };
    }

    _save(path, doc) {
      const before = this._read(path);
      const pending = this._pending;
      if (!(path in pending)) {
        pending[path] = (before && before.revision) || null;
        if (before) disk.set('common:' + path, JSON.stringify(before));
        else disk.remove('common:' + path);
      }
      this._pending = pending;
      this._write(path, doc);
      this._change(path, 'window', before, doc);
      if (this.connected && !this.syncStopped) setTimeout(() => this.startSync(), 0);
      return { statusCode: 200 };
    }

    startSync() {
      this.syncStopped = false;
      this._syncing = this._syncing.then(() => (this.connected ? this._sync() : undefined));
      return this._syncing;
    }
    stopSync() { this.syncStopped = true; }

    async _sync() {
      this._emit('sync-started');
      let answer;
      const pending = this._pending;
      const sent = Object.keys(pending).filter(path => this.access.checkPathPermission(path, 'rw'));
      const changes = sent.map(path => ({ path, known: pending[path], doc: this._read(path) }));
      try {
        answer = await this._call('sync', { roots: this.access.rootPaths, changes });
      } catch (error) {
        answer = { error: 'SyncError', message: error.message };
      }
      if (!this.connected) return;
      if (answer.error) {
        this._emit('sync-done', { completed: false });
        if (answer.error === 'Offline') {
          if (this.remote.online) { this.remote.online = false; this._emit('network-offline'); }
          this._emit('error', new SyncError('Sync failed: ' + answer.message));
        } else {
          this._emit('error', new (answer.error === 'Unauthorized' ? Unauthorized : SyncError)(answer.message));
        }
        return;
      }
      if (!this.remote.online) { this.remote.online = true; this._emit('network-online'); }
      // A document that was changed while the sync was on its way stays pending.
      const left = this._pending;
      changes.forEach(({ path, doc }) => { if (JSON.stringify(this._read(path)) === JSON.stringify(doc)) delete left[path]; });
      // As in rs.js, the next push of a document that changed in the meantime builds on the version that was just saved.
      changes.forEach(({ path }) => {
        if (answer.documents && path in left && !answer.conflicts.includes(path)) left[path] = (answer.documents[path] && answer.documents[path].revision) || null;
      });
      this._pending = left;
      if (answer.documents) this._pull(answer.documents, changes, answer.conflicts, left);
      this._fetched = true;
      this._emit('sync-req-done', { tasksRemaining: 0 });
      this._emit('sync-done', { completed: true });
    }

    _pull(documents, changes, conflicts, left) {
      const known = this._paths().filter(path => this.access.checkPathPermission(path, 'r'));
      const sent = {};
      changes.forEach(change => { sent[change.path] = change.doc; });
      new Set(known.concat(Object.keys(documents))).forEach(path => {
        if (path in left) return;
        const before = this._read(path);
        const after = documents[path] || null;
        if (before && after && before.revision === after.revision) return;
        if (!before && !after) return;
        this._write(path, after);
        if (conflicts.includes(path)) this._change(path, 'conflict', sent[path], after, JSON.parse(disk.get('common:' + path)));
        else if (!(path in sent)) this._change(path, 'remote', before, after);
      });
    }

    /** Called by the test process when another device or the test changes the storage. */
    __remoteChanged() { return this.startSync(); }

    connect(userAddress, token) { return this._connect('remotestorage', userAddress, token); }

    async _connect(backend, userAddress) {
      this.setBackend(backend);
      if (backend === 'remotestorage' && !userAddress.includes('@') && !/^(https?:\/\/)?[^\s/$.?#]+\.[^\s]*$/.test(userAddress)) {
        this._emit('error', new DiscoveryError('Not a valid user address or URL.'));
        return;
      }
      this.remote.userAddress = userAddress;
      this._emit('connecting');
      const answer = await this._call('connect', { backend, userAddress });
      if (answer.error) {
        this._emit('error', new DiscoveryError(answer.message));
        return;
      }
      // rs.js leaves the page for the login and comes back. The stub logs in at once.
      this._emit('authing');
      this._setSession(answer.session);
      this._emit('connected');
      this.remote._emit('connected');
      await this.startSync();
    }

    reconnect() {
      const address = this.remote.userAddress;
      return this._connect(this.backend, address);
    }

    async disconnect() {
      Object.assign(this.remote, { connected: false, userAddress: null, href: null, token: null });
      await this._call('disconnect');
      this._paths().forEach(path => this._write(path, null));
      this._pending = {};
      this._fetched = false;
      this.setBackend('remotestorage');
      this._emit('disconnected');
      // rs.js then loads its features again.
      setTimeout(() => {
        this._emit('ready');
        this._emit('not-connected');
      }, 0);
    }

    /** Apps wrap this to add options to the login. The stub has no login. */
    authorize() {}

    setBackend(backend) { this.backend = backend || 'remotestorage'; }
    setApiKeys(keys) {
      const names = { dropbox: 'appKey', googledrive: 'clientId', onedrive: 'clientId' };
      Object.keys(keys).forEach(name => {
        if (!names[name]) return;
        if (keys[name]) this.apiKeys[name] = { [names[name]]: keys[name] };
        else delete this.apiKeys[name];
      });
    }
    setCordovaRedirectUri() {}
    enableLog() {}
    disableLog() {}
    log() {}
    hasFeature(name) { return ['Access', 'Caching', 'Discover', 'Authorize', 'BaseClient', 'Sync', 'WireClient', 'IndexedDB'].includes(name); }
    scope(path) {
      if (typeof path !== 'string') throw new Error("Argument 'path' of baseClient.scope must be a string");
      return new BaseClient(this, isFolder(path) ? path : path + '/');
    }
    getSyncInterval() { return this._syncInterval; }
    setSyncInterval(interval) { this._syncInterval = interval; }
    getBackgroundSyncInterval() { return this._backgroundSyncInterval; }
    setBackgroundSyncInterval(interval) { this._backgroundSyncInterval = interval; }
    getCurrentSyncInterval() { return this._syncInterval; }
    getRequestTimeout() { return this._requestTimeout; }
    setRequestTimeout(timeout) { this._requestTimeout = timeout; }

    addModule(module) {
      const name = module.name;
      const base = name === 'root' ? '' : '/' + name;
      const built = module.builder(new BaseClient(this, base + '/'), new BaseClient(this, '/public' + base + '/'));
      Object.defineProperty(this, name, { configurable: true, get: () => built.exports });
    }
  }

  Object.assign(RemoteStorage, {
    isStub: true,
    // Apps set `Atomic.loadSDK` at startup.
    Atomic: {},
    BaseClient,
    Discover: () => Promise.reject(new DiscoveryError('The stub does not look up addresses')),
    DiscoveryError,
    SyncError,
    Unauthorized,
    util: { isFolder, isDocument: path => !isFolder(path), cleanPath },
  });
  globalThis.RemoteStorage = RemoteStorage;
})();
