/**
 * Puts the title and author into an article's stored HTML. Returns the very same
 * string when it already has them. A null author is left as it is.
 */
export function withArticleInfo(html: string, title: string, author: string | null): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Not one of our own pages, such as the original one.
  if (!doc.querySelector("#savr-metadata")) return html;
  let changed = false;
  const setText = (selector: string, text: string | null) => {
    const element = doc.querySelector(selector);
    if (!element || text === null || element.textContent === text) return;
    element.textContent = text;
    changed = true;
  };
  setText("#savr-metadata h1", title);
  setText("#savr-byline", author);
  setText("title", `Savr - ${title}`);
  if (!changed) return html;

  // Preserve the original shape: stored content is an ArticleTemplate fragment,
  // so don't wrap it in the full <html> document that DOMParser created (which
  // also drops doctypes).
  const isFragment = !/<html[\s>]/i.test(html);
  return isFragment
    ? // head holds elements like <title> that DOMParser hoisted out of the fragment
      doc.head.innerHTML + doc.body.innerHTML
    : (html.trimStart().toLowerCase().startsWith("<!doctype") ? "<!DOCTYPE html>" : "") +
      doc.documentElement.outerHTML;
}
