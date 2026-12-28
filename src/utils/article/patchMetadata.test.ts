import type { Article } from "../../../lib/src/models";

type Row = Partial<Article> & { slug: string };
const mockRows = new Map<string, Row>();

// The shared test setup replaces this module.
jest.unmock("./tools");
jest.mock("../db", () => ({
  db: {
    articles: {
      get: async (slug: string) => mockRows.get(slug),
      update: async (slug: string, patch: Partial<Article>) => {
        const row = mockRows.get(slug);
        if (row) mockRows.set(slug, { ...row, ...patch });
      },
    },
  },
}));
jest.mock("../sync/storage", () => ({ init: jest.fn(), deleteArticleStorage: jest.fn() }));
jest.mock("./publicExport", () => ({ markDirty: jest.fn() }));
jest.mock("../net/fetchGovernorStore", () => ({ createDexieOutcomeStore: () => ({}) }));
jest.mock("../net/fetchGovernor", () => ({ createFetchGovernor: () => ({}) }));

import { patchArticleMetadata } from "./tools";

/** rs.js, where storing takes until the test says so. */
function slowClient() {
  const stored: Row[] = [];
  const finish: (() => void)[] = [];
  const storeFile = (_type: string, _path: string, body: unknown) => {
    stored.push(JSON.parse(body as string));
    return new Promise<string>((resolve) => finish.push(() => resolve("rev")));
  };
  return { client: { storeFile } as never, stored, finish };
}
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("patchArticleMetadata", () => {
  beforeEach(() => {
    mockRows.clear();
    mockRows.set("lions", { slug: "lions", state: "unread", progress: 0 });
  });

  it("shows a change only when rs.js has it", async () => {
    const { client, stored, finish } = slowClient();
    const patched = patchArticleMetadata(client, "lions", { state: "archived" });
    await turn();
    expect(stored).toEqual([{ slug: "lions", state: "archived", progress: 0 }]);
    expect(mockRows.get("lions")?.state).toBe("unread");
    finish[0]();
    await patched;
    expect(mockRows.get("lions")?.state).toBe("archived");
  });

  it("merges changes that are made at the same time", async () => {
    const { client, stored, finish } = slowClient();
    const both = Promise.all([
      patchArticleMetadata(client, "lions", { state: "archived" }),
      patchArticleMetadata(client, "lions", { progress: 50 }),
    ]);
    await turn();
    finish[0]();
    await turn();
    finish[1]();
    await both;
    expect(stored[1]).toEqual({ slug: "lions", state: "archived", progress: 50 });
    expect(mockRows.get("lions")).toEqual(stored[1]);
  });

  it("goes on after a change that failed, and keeps what a sync brought in", async () => {
    const failing = { storeFile: () => Promise.reject(new Error("full")) } as never;
    const { client, finish } = slowClient();
    const failed = patchArticleMetadata(failing, "lions", { state: "archived" });
    const patched = patchArticleMetadata(client, "lions", { progress: 50 });
    await expect(failed).rejects.toThrow("full");
    await turn();
    mockRows.set("lions", { ...mockRows.get("lions")!, title: "Big cats" });
    finish[0]();
    await patched;
    expect(mockRows.get("lions")).toEqual({ slug: "lions", state: "unread", progress: 50, title: "Big cats" });
  });
});
