import type RemoteStorageType from "remotestoragejs";

// jsdom ships without types, see src/utils/article/sanitize.test.ts.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { JSDOM } = require("jsdom");

// Runs the real rs.js, so that the test also notices when its events change.
const APP = "https://savr.example.org/";
const PENDING_LOGIN = "remotestorage:lws:openid-pending";
const GLOBALS = ["window", "document", "localStorage", "sessionStorage"] as const;
const originals = GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);

function openApp(url: string, pendingState?: string) {
  const { window } = new JSDOM("", { url });
  if (pendingState) {
    window.sessionStorage.setItem(PENDING_LOGIN, JSON.stringify({ state: pendingState, redirectUri: APP }));
  }
  const values = { window, document: window.document, localStorage: window.localStorage, sessionStorage: window.sessionStorage };
  for (const name of GLOBALS) {
    Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  }
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rsModule = require("remotestoragejs");
  const RemoteStorage: typeof RemoteStorageType = rsModule.default ?? rsModule;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { whenUsable } = require("./whenUsable") as typeof import("./whenUsable");
  const remoteStorage = new RemoteStorage({ cache: false });
  const events: string[] = [];
  remoteStorage.on("features-loaded", () => events.push("features-loaded"));
  remoteStorage.on("ready", () => events.push("ready"));
  return { events, usable: whenUsable(remoteStorage).then(() => [...events]) };
}

afterEach(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
});

describe("whenUsable", () => {
  it("waits for ready on a normal page load", async () => {
    const { usable } = openApp(APP);
    expect(await usable).toContain("ready");
  });

  it("does not wait for ready on the way back from an LWS login page", async () => {
    const { events, usable } = openApp(`${APP}?code=abc&state=xyz`, "xyz");
    expect(await usable).toEqual(["features-loaded"]);
    // rs.js holds "ready" back until the widget has finished the login.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events).not.toContain("ready");
  });

  it("keeps waiting for ready while another provider's login is finishing", async () => {
    const { events, usable } = openApp(`${APP}?code=abc&state=other`, "xyz");
    const early = await Promise.race([
      usable.then(() => "usable"),
      new Promise((resolve) => setTimeout(() => resolve("waiting"), 200)),
    ]);
    expect(events).toEqual(["features-loaded"]);
    expect(early).toBe("waiting");
  });
});
