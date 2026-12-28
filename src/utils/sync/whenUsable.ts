import RemoteStorage from "remotestoragejs";

/**
 * Resolves when the app can start using remoteStorage: normally on "ready".
 *
 * On the way back from a Linked Web Storage login page, "ready" only comes after
 * the login is finished, and the widget is what finishes it. The app creates the
 * widget after this resolves, so in that case don't wait longer than
 * "features-loaded" or the two wait for each other forever.
 */
export function whenUsable(remoteStorage: RemoteStorage, url = window.location.href): Promise<void> {
  const event = RemoteStorage.LWS?.isRedirect(url) ? "features-loaded" : "ready";
  return new Promise((resolve) => remoteStorage.on(event, () => resolve()));
}
