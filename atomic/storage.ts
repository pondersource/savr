import { db } from "../src/utils/db";
import type { SavrClient, SyncProgress } from "../src/utils/sync/storage";
import { connectDrive, type DriveStore } from "./driveStorage";

let drive: Awaited<ReturnType<typeof connectDrive>>;
let activeClient: SavrClient;

export async function configureDrive(store: DriveStore): Promise<void> {
  drive = await connectDrive(store);
  activeClient = drive.client as unknown as SavrClient;
  await db.articles.bulkPut(await drive.reload());
}

export async function init() {
  return { remoteStorage: null, client: activeClient };
}

export async function saveResource(path: string, slug: string, data: string, mime: string) {
  await drive.client.storeFile(mime, `saves/${slug}/resources/${path}`, data);

  return path;
}

export async function updateSyncInterval(): Promise<void> {}

export async function syncMissingArticles(): Promise<string> {
  const all = await drive.reload();
  await db.transaction("rw", db.articles, async () => {
    await db.articles.clear();
    await db.articles.bulkPut(all);
  });

  return `${all.length} articles in your Atomic Drive.`;
}

export function subscribeSyncProgress(listener: (state: SyncProgress) => void) {
  listener({ isSyncing: false, totalArticles: 0, processedArticles: 0, phase: "idle" });

  return () => {};
}

export function subscribeDiagnostic() {
  return () => {};
}

export async function deleteArticleStorage(slug: string) {
  const deleted = await drive.remove(slug);
  await db.articles.delete(slug);

  return { deletedFiles: deleted ? 1 : 0, deletedDirectories: 0, errors: [] };
}

export async function clearLocalRemoteStorageCache() {
  await syncMissingArticles();
}

export async function calculateArticleStorageSize(slug: string) {
  const prefix = `saves/${slug}/`;
  async function enumerate(path: string): Promise<string[]> {
    const listing = await drive.client.getListing(path);
    const children = await Promise.all(Object.keys(listing).map((child) =>
      child.endsWith("/") ? enumerate(path + child) : [path + child]));
    return children.flat();
  }
  const files = await Promise.all((await enumerate(prefix)).map(async (path) => {
    const data = (await drive.client.getFile(path))?.data;
    const size = typeof data === "string" ? new TextEncoder().encode(data).length : data?.byteLength ?? 0;
    return { path, size };
  }));

  return { files, totalSize: files.reduce((total, file) => total + file.size, 0) };
}

export async function calculateStorageUsage() {
  const articles = await db.articles.toArray();
  const sizes = await Promise.all(articles.map(({ slug }) => calculateArticleStorageSize(slug)));

  return {
    articles: articles.length,
    size: sizes.reduce((total, item) => total + item.totalSize, 0),
    files: sizes.reduce((total, item) => total + item.files.length, 0),
  };
}

export function formatBytes(bytes: number) {
  const unit = bytes === 0 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);

  return `${Number((bytes / 1024 ** unit).toFixed(1))} ${["B", "KB", "MB", "GB", "TB"][unit]}`;
}
