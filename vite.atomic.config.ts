import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { bookmarkletPlugin } from "./vite.config";

const local = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/** Keep the standalone routes and UI, selecting the iframe's storage services only. */
function driveStorageModule(): Plugin {
  return {
    name: "savr-drive-storage",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer || source.startsWith("\0")) return;
      const path = source.startsWith("~/") ? "./src/" + source.slice(2) : source;
      let normalized: string;
      try {
        normalized = source.startsWith("~/")
          ? local(path)
          : fileURLToPath(new URL(path, "file://" + importer));
      } catch {
        return;
      }
      if (normalized === local("./src/utils/sync/storage")) {
        return local("./atomic/storage.ts");
      }
      if (normalized === local("./src/components/RemoteStorageProvider")) {
        return local("./atomic/RemoteStorageProvider.tsx");
      }
    },
    transform(source, id) {
      if (id !== local("./src/components/ArticleListScreen.tsx")) return;
      const thumbnail = readFileSync(local("./public/static/article_bw.webp")).toString("base64");

      return source.replace('"/static/article_bw.webp"', JSON.stringify("data:image/webp;base64," + thumbnail));
    },
  };
}

export default defineConfig({
  plugins: [bookmarkletPlugin, driveStorageModule(), react()],
  resolve: {
    alias: { "~": local("./src"), lib: local("./lib") },
  },
  publicDir: false,
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    "import.meta.env.VITE_DEBUG": JSON.stringify("false"),
    "import.meta.env.VITE_SHOW_WELCOME": JSON.stringify("false"),
    "import.meta.env.VITE_CORS_PROXY": JSON.stringify(""),
  },
  build: {
    outDir: "dist/atomic",
    assetsInlineLimit: 256_000,
    target: "es2022",
    lib: {
      entry: local("./atomic/entry.tsx"),
      formats: ["es"],
      fileName: () => "savr-0.2.0.js",
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
