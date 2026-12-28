// What the app gets for `remotestoragejs` when RS_STUB is set. Savr sets an option on
// `RemoteStorage.Atomic` when it starts, and the stand-in does not have that.
import RemoteStorage from './rs-stub/index.mjs';

RemoteStorage.Atomic = RemoteStorage.Atomic || {};

export { RemoteStorage };
export default RemoteStorage;
