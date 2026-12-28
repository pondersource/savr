import { articleConflict } from "./articleConflict";

const before = { slug: "lions", title: "Lions", author: null, state: "unread", progress: 0 };

describe("articleConflict", () => {
  it("names the fields that were changed here and replaced, and no others", () => {
    const conflict = articleConflict("lions", {
      lastCommonValue: before,
      oldValue: { ...before, state: "archived", favorite: true, progress: 40 },
      newValue: { ...before, title: "Big cats", favorite: true },
    });
    expect(conflict).toEqual({
      slug: "lions", title: "Big cats", kind: "changed", mine: { state: "archived" },
    });
  });

  it("accepts articles that come as text", () => {
    const conflict = articleConflict("lions", {
      lastCommonValue: JSON.stringify(before),
      oldValue: JSON.stringify({ ...before, title: "Mine" }),
      newValue: JSON.stringify({ ...before, title: "Theirs" }),
    });
    expect(conflict).toMatchObject({ title: "Theirs", mine: { title: "Mine" } });
  });

  it("keeps a summary together with where it came from", () => {
    const summaryMeta = { model: "m", provider: "p", generatedAt: "2026-01-01" };
    const conflict = articleConflict("lions", {
      lastCommonValue: before,
      oldValue: { ...before, summary: "Cats.", summaryMeta },
      newValue: { ...before, title: "Big cats" },
    });
    expect(conflict?.mine).toEqual({ summary: "Cats.", summaryMeta });
  });

  it("says nothing when only the reading progress got replaced", () => {
    const here = { ...before, progress: 80, readingWpm: 210 };
    expect(articleConflict("lions", {
      lastCommonValue: before, oldValue: here, newValue: { ...before, state: "archived" },
    })).toBeNull();
    expect(articleConflict("lions", { lastCommonValue: before, oldValue: here })).toBeNull();
  });

  it("says nothing when both devices saved the same page", () => {
    expect(articleConflict("lions", {
      oldValue: { ...before, ingestDate: "2026-01-01" }, newValue: { ...before, ingestDate: "2026-01-02" },
    })).toBeNull();
  });

  it("knows on which side the article was deleted", () => {
    expect(articleConflict("lions", { lastCommonValue: before, oldValue: { ...before, favorite: true } }))
      .toEqual({ slug: "lions", title: "Lions", kind: "deleted-there", mine: { favorite: true } });
    expect(articleConflict("lions", { lastCommonValue: before, newValue: { ...before, favorite: true } }))
      .toEqual({ slug: "lions", title: "Lions", kind: "deleted-here", mine: {} });
  });
});
