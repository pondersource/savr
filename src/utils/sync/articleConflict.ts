import { Article } from "../../../lib/src/models";

/**
 * What someone lost when an article changed here and on another device.
 * rs.js keeps the version on the storage and tells us about ours.
 */
export interface ArticleConflict {
  slug: string;
  title: string;
  /**
   * - `changed`: both devices changed it
   * - `deleted-there`: changed here, deleted on the other device
   * - `deleted-here`: deleted here, changed on the other device, so it is back
   */
  kind: "changed" | "deleted-there" | "deleted-here";
  /** The fields that were changed here and got replaced, with the values they had here. */
  mine: Partial<Article>;
}

// Only what people set themselves. Reading progress, reading speed and storage
// sizes are kept up by the app, so losing those is not worth a message.
const FIELDS = ["title", "author", "state", "favorite", "summary"] as const;

const same = (a: Partial<Article>, b: Partial<Article>, field: (typeof FIELDS)[number]) =>
  (a[field] || null) === (b[field] || null);

/** An article as rs.js hands it over: parsed or as text, or undefined when it is deleted. */
function parse(value: unknown): Article | undefined {
  try {
    const article = typeof value === "string" ? JSON.parse(value) : value;
    return article && typeof article === "object" ? (article as Article) : undefined;
  } catch {
    return undefined;
  }
}

/** Returns null when nothing got lost that the person would miss. */
export function articleConflict(
  slug: string,
  event: { oldValue?: unknown; newValue?: unknown; lastCommonValue?: unknown }
): ArticleConflict | null {
  const [here, there, before] = [event.oldValue, event.newValue, event.lastCommonValue].map(parse);
  const title = there?.title || here?.title || slug;

  if (!here) return there ? { slug, title, kind: "deleted-here", mine: {} } : null;

  const lost = FIELDS.filter(
    (field) => !(before && same(here, before, field)) && !(there && same(here, there, field))
  );
  if (lost.length === 0) return null;

  const mine: Partial<Article> = Object.fromEntries(lost.map((field) => [field, here[field]]));
  if (lost.includes("summary")) mine.summaryMeta = here.summaryMeta;
  return { slug, title, kind: there ? "changed" : "deleted-there", mine };
}
