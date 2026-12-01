type ViewPreferences = {
  getPreferences?: () => Promise<Record<string, string>>;
  setPreference?: (key: string, value: string | null) => Promise<void>;
};

export type AtomicBrowserUI = ViewPreferences & {
  fetchPublicDocument?: (url: string) => Promise<{ text: string; url: string } | null>;
  openExternal?: (url: string) => Promise<boolean>;
  getAppLaunchInfo?: () => Promise<{ url: string; query: Record<string, string> }>;
};

export let atomicUI: AtomicBrowserUI | undefined;
export let launchInfo: { url: string; query: Record<string, string> } | undefined;

let cookies: Map<string, string> | undefined;
const settings = new Map<string, string>();
// Keep API keys and private proxy tokens inside the iframe session.
const persistStorage = new Set(["savr-reading-speed", "savr-summary-models"]);

function persist(key: string, value: string | null): void {
  void atomicUI?.setPreference?.(key, value).catch(console.error);
}

export async function connectBrowserState(ui: AtomicBrowserUI = {}): Promise<void> {
  atomicUI = ui;
  cookies = new Map();
  settings.clear();
  const preferences = await ui.getPreferences?.().catch(() => undefined);
  for (const [key, value] of Object.entries(preferences ?? {})) {
    if (key.startsWith("cookie:")) cookies.set(key.slice(7), value);
    else if (persistStorage.has(key)) settings.set(key, value);
  }
  launchInfo = await ui.getAppLaunchInfo?.().catch(() => undefined);
}

const iframeStorage: Storage = {
  get length() { return settings.size; },
  getItem(key) { return settings.get(key) ?? null; },
  setItem(key, value) {
    settings.set(key, value);
    if (persistStorage.has(key)) persist(key, value);
  },
  removeItem(key) {
    settings.delete(key);
    if (persistStorage.has(key)) persist(key, null);
  },
  key(index) { return Array.from(settings.keys())[index] ?? null; },
  clear() {
    for (const key of settings.keys()) this.removeItem(key);
  },
};

export function browserStorage(): Storage | undefined {
  if (atomicUI) return iframeStorage;
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export const browserCookies = {
  get value(): string {
    if (cookies) return Array.from(cookies, ([key, value]) => `${key}=${value}`).join("; ");
    try {
      return typeof document === "undefined" ? "" : document.cookie;
    } catch {
      return "";
    }
  },
  set value(cookie: string) {
    if (!cookies) {
      if (typeof document !== "undefined") document.cookie = cookie;
      return;
    }
    const [pair, ...attributes] = cookie.split(";");
    const separator = pair.indexOf("=");
    if (separator <= 0) return;
    const key = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    const expires = attributes.find((attr) => attr.trimStart().startsWith("expires="));
    const remove = expires && Date.parse(expires.trimStart().slice(8)) <= Date.now();
    if (remove) cookies.delete(key);
    else cookies.set(key, value);
    if (!key.includes("api-key") && !key.includes("cors-proxy")) {
      persist(`cookie:${key}`, remove ? null : value);
    }
  },
};

export function openArticleSource(url: string): void {
  if (atomicUI?.openExternal) {
    void atomicUI.openExternal(url).catch(console.error);
  } else if (atomicUI) {
    void navigator.clipboard?.writeText(url).catch(console.error);
  } else {
    window.open(url, "_blank");
  }
}
