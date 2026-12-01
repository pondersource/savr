import type { Article } from "../lib/src/models";

const core = "https://atomicdata.dev/properties/";
const name = core + "name";
const description = core + "description";
const parent = core + "parent";
const isA = core + "isA";
const prefix = "savr-article/v1:";

export type DriveResource = {
  subject: string;
  error?: string;
  get(property: string): unknown;
  set(property: string, value: string): unknown;
  save(): Promise<unknown>;
  destroy(): Promise<unknown>;
};

export type DriveStore = {
  getData(): Promise<{ table: string; rowClass: string } | undefined>;
  query(input: { property: string; value: string; page: number; pageSize: number }): Promise<string[]>;
  getMany(subjects: string[]): Promise<DriveResource[]>;
  getResource(subject: string): Promise<DriveResource>;
  newResource(input: {
    parent: string;
    isA: string[];
    propVals: Record<string, string>;
  }): Promise<DriveResource>;
  files?: {
    upload?: (file: File) => Promise<string>;
    read?: (subject: string) => Promise<Blob | undefined>;
  };
};

type StoredFile = { contentType: string; binary: boolean } &
  ({ data: string } | { file: string });
type StoredArticle = {
  article: Article;
  files: Record<string, StoredFile>;
  body?: string;
};

function legacyArticle(row: DriveResource, payload: Record<string, unknown>): StoredArticle {
  const title = String(row.get(name) || "Untitled");
  const body = typeof payload.body === "string" ? payload.body : "";
  const url = typeof payload.url === "string" && payload.url ? payload.url : null;
  const slug = `atomic-${encodeURIComponent(row.subject).replaceAll("%", "-")}`;
  const article: Article = {
    slug,
    title,
    url,
    state: payload.read ? "archived" : "unread",
    publication: null,
    author: null,
    publishedDate: null,
    ingestDate: typeof payload.createdAt === "string" ? payload.createdAt : new Date(0).toISOString(),
    ingestSource: "Atomic Drive",
    ingestPlatform: "web",
    mimeType: "text/html",
    progress: 0,
    wordCount: body.trim() ? body.trim().split(/\s+/).length : 0,
  };

  const escape = document.createElement("p");
  escape.textContent = body;
  escape.style.whiteSpace = "pre-wrap";
  const text = { contentType: "text/html", binary: false, data: escape.outerHTML };

  return { article, body, files: { "index.html": text, "raw.html": text } };
}

function fileData(file: ArrayBuffer): string {
  const bytes = new Uint8Array(file);
  let text = "";
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    text += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }

  return btoa(text);
}

export async function connectDrive(store: DriveStore) {
  const data = await store.getData();
  if (!data?.table || !data.rowClass) throw new Error("Savr needs its Atomic article table.");
  const { table, rowClass } = data;
  const articles = new Map<string, { subject: string; data: StoredArticle }>();
  const pendingFiles = new Map<string, Record<string, StoredFile>>();
  let queue: Promise<unknown> = Promise.resolve();

  function inOrder<T>(write: () => Promise<T>): Promise<T> {
    const current = queue.then(write);
    queue = current.catch(() => undefined);

    return current;
  }

  function read(row: DriveResource): StoredArticle | undefined {
    if (row.error) throw new Error(row.error);
    const classes = row.get(isA);
    const encoded = row.get(description);
    if (!Array.isArray(classes) || !classes.includes(rowClass) || row.get(parent) !== table ||
        typeof encoded !== "string" || !encoded.startsWith(prefix)) return;
    const payload = JSON.parse(encoded.slice(prefix.length));
    if (payload.article && typeof payload.article.slug === "string" && payload.files) {
      return payload as StoredArticle;
    }

    return legacyArticle(row, payload);
  }

  async function reload(): Promise<Article[]> {
    const next = new Map<string, { subject: string; data: StoredArticle }>();
    const pageSize = 100;
    for (let page = 0; ; page++) {
      const subjects = await store.query({ property: parent, value: table, page, pageSize });
      if (subjects.length === 0) break;
      for (const row of await store.getMany(subjects)) {
        const data = read(row);
        if (data) next.set(data.article.slug, { subject: row.subject, data });
      }
      if (subjects.length < pageSize) break;
      if (page === 199) throw new Error("Savr could not load its full article table.");
    }
    articles.clear();
    for (const [slug, value] of next) articles.set(slug, value);

    return Array.from(articles.values(), ({ data }) => data.article);
  }

  async function save(slug: string, next: StoredArticle) {
    const previous = articles.get(slug);
    const props = {
      [name]: next.article.title,
      [description]: prefix + JSON.stringify({
        ...next,
        url: next.article.url || "",
        read: next.article.state === "archived",
        createdAt: next.article.ingestDate,
      }),
    };
    let subject = previous?.subject;
    if (subject) {
      const row = await store.getResource(subject);
      if (read(row)?.article.slug !== slug) throw new Error("This article moved or has been removed.");
      for (const [property, value] of Object.entries(props)) row.set(property, value);
      await row.save();
    } else {
      subject = (await store.newResource({ parent: table, isA: [rowClass], propVals: props })).subject;
    }
    articles.set(slug, { subject, data: next });
  }

  function parts(path: string) {
    const match = /^saves\/([^/]+)\/(.+)$/.exec(path);
    if (!match) throw new Error("Savr can only access its own article files.");

    return [match[1], match[2]] as const;
  }

  async function loadContent(file: StoredFile) {
    if ("file" in file) {
      const blob = await store.files?.read?.(file.file);
      if (!blob) throw new Error("Atomic could not open this saved file.");

      return file.binary ? blob.arrayBuffer() : blob.text();
    }

    return file.binary ? Uint8Array.from(atob(file.data), (byte) => byte.charCodeAt(0)).buffer : file.data;
  }

  const client = {
    async getFile(path: string, _maxAge?: number | boolean) {
      const [slug, key] = parts(path);
      const data = articles.get(slug)?.data;
      if (key === "article.json" && data) {
        return { data: JSON.stringify(data.article), contentType: "application/json" };
      }
      const file = pendingFiles.get(slug)?.[key] ?? data?.files[key];

      return file ? { contentType: file.contentType, data: await loadContent(file) } : null;
    },
    storeFile(contentType: string, path: string, value: string | ArrayBuffer) {
      return inOrder(async () => {
        const [slug, key] = parts(path);
        const previous = articles.get(slug)?.data;
        const pending = pendingFiles.get(slug);
        if (key === "article.json") {
          const article = JSON.parse(String(value)) as Article;
          if (article.slug !== slug) throw new Error("Saving an article under the wrong slug.");
          await save(slug, {
            article,
            body: previous?.body,
            files: { ...previous?.files, ...pending },
          });
          pendingFiles.delete(slug);

          return;
        }

        const binary = typeof value !== "string";
        const length = binary ? value.byteLength : new TextEncoder().encode(value).length;
        const file: StoredFile = length > 48_000 && store.files?.upload && store.files.read
          ? { contentType, binary, file: await store.files.upload(new File([value], key.split("/").pop()!, { type: contentType })) }
          : { contentType, binary, data: binary ? fileData(value) : value };

        if (previous) {
          await save(slug, { ...previous, files: { ...previous.files, [key]: file } });
        } else {
          pendingFiles.set(slug, { ...pending, [key]: file });
        }
      });
    },
    async getListing(path: string): Promise<Record<string, boolean>> {
      const result: Record<string, boolean> = {};
      for (const [slug, { data }] of articles) {
        for (const name of ["article.json", ...Object.keys(data.files)]) {
          const full = `saves/${slug}/${name}`;
          if (!full.startsWith(path)) continue;
          const relative = full.slice(path.length);
          const slash = relative.indexOf("/");
          if (relative) result[slash === -1 ? relative : relative.slice(0, slash + 1)] = true;
        }
      }

      return result;
    },
  };

  async function remove(slug: string) {
    return inOrder(async () => {
      const existing = articles.get(slug);
      if (!existing) return false;
      const row = await store.getResource(existing.subject);
      if (read(row)?.article.slug !== slug) throw new Error("This article moved or has been removed.");
      await row.destroy();
      articles.delete(slug);

      return true;
    });
  }

  return { reload, client, remove };
}
