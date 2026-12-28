// For bundlers: point the import of `remotestoragejs` here when RS_STUB is set.
import './browser.js';

const { RemoteStorage } = globalThis;
export { RemoteStorage };
export default RemoteStorage;
