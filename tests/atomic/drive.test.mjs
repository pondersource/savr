/* global document, window */
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import process from "node:process";
import test from "node:test";
import { URL } from "node:url";
import { chromium } from "playwright";
import { expect } from "@playwright/test";

const source = await readFile(new URL("../../dist/atomic/savr-0.2.0.js", import.meta.url), "utf8");
const fixture = `
const table = "https://atomic.example/read";
const rowClass = "https://atomic.example/article";
const property = "https://atomicdata.dev/properties/";
let nextId = 0;
const articles = new Map([["legacy-row", {
  [property + "parent"]: table,
  [property + "isA"]: [rowClass],
  [property + "name"]: "Previously saved article",
  [property + "description"]: "savr-article/v1:" + JSON.stringify({
    url: "https://example.com/previous",
    body: "The original saved body.",
    createdAt: "2026-10-12T10:00:00.000Z",
    read: false,
  }),
}]]);
const resource = (subject) => {
  const values = {...articles.get(subject)};
  return {
    subject,
    get: (key) => values[key],
    set: (key, value) => values[key] = value,
    save: async () => {
      articles.set(subject, values);
      recordWrite();
    },
    destroy: async () => articles.delete(subject),
  };
};
const store = {
  getData: async () => ({ table, rowClass }),
  query: async ({ page }) => page === 0 ? Array.from(articles.keys()) : [],
  getMany: async (subjects) => subjects.map(resource),
  getResource: async (subject) => resource(subject),
  newResource: async ({ parent, isA, propVals }) => {
    const subject = "row-" + ++nextId;
    articles.set(subject, { ...propVals, [property + "parent"]: parent, [property + "isA"]: isA });
    recordWrite();
    return resource(subject);
  },
};
function recordWrite() {
  window.parent.postMessage({ type: "write", rows: Array.from(articles.values()) }, "*");
}
const data = document.querySelector("#source").textContent;
try {
  const blob = URL.createObjectURL(new Blob([JSON.parse(data)], { type: "text/javascript" }));
  const { view } = await import(blob);
  URL.revokeObjectURL(blob);
  await view({ root: document.querySelector("#root"), store });
} catch (error) {
  document.body.textContent = String(error);
  throw error;
}
`;

test("Savr reads and archives a legacy article through the original UI in an opaque iframe", async () => {
  const browser = await chromium.launch({ executablePath: process.env.SAVR_CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ locale: "en-US" });
    const violations = [];
    page.on("pageerror", (error) => violations.push(error.message));
    await page.setContent('<iframe sandbox="allow-scripts allow-modals" title="App"></iframe>');
    await page.evaluate(({ module, fixture }) => {
      window.addEventListener("message", (event) => {
        if (event.source === document.querySelector("iframe").contentWindow && event.data?.type === "write") {
          window.savedRows = event.data.rows;
        }
      });
      const data = JSON.stringify(module).replace(/</g, "\\u003c");
      document.querySelector("iframe").srcdoc = `<!doctype html>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-savr-test' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; form-action 'none'">
        <div id="root"></div><script type="application/json" id="source">${data}</script>
        <script type="module" nonce="savr-test">${fixture}</script>`;
    }, { module: source, fixture });

    const frame = page.frameLocator('iframe[title="App"]');
    await expect(frame.getByText("Previously saved article", { exact: true })).toBeVisible();
    await expect(frame.locator("#remotestorage-widget")).toHaveCount(0);
    await frame.getByText("Previously saved article", { exact: true }).click();
    await expect(frame.getByText("The original saved body.", { exact: true })).toBeVisible();
    await frame.getByRole("button", { name: "Archive", exact: true }).click();
    await expect.poll(() => page.evaluate(() => {
      const row = window.savedRows?.[0];
      if (!row) return null;
      const encoded = row["https://atomicdata.dev/properties/description"];
      return JSON.parse(encoded.slice("savr-article/v1:".length)).article.state;
    })).toBe("archived");
    assert.deepEqual(violations, []);
  } finally {
    await browser.close();
  }
});
