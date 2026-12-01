# Savr in Atomic Drive

Run `npm ci`, `npm ci --prefix atomic`, then `npm run build:atomic`. The output is `dist/atomic/savr-0.2.0.js`. Pages builds the same module and stages its SHA-256 digest alongside the bundle.

The bundle runs Savr's React routes, Material UI and ingest/reader logic. Its Dexie database is an in-memory cache for the current iframe. The production Atomic Drive table holds the persistent article data. Existing v0.1.0 rows are read in place and keep their original subject. Larger files use the host's optional files interface. Browser display settings use per-app host preferences if supplied.

The host can confirm before fetching a public article URL or opening its original link. Without public fetch, use **Advanced** to paste or upload an article. OS share registration, extension and HTML-transcript bookmarklets, public publication, third-party summarization requests, and in-frame PDF rendering depend on separate host capabilities.

This build is distributed under [GPL-3.0](../LICENSE). The complete corresponding source is this revision and its locked dependencies.
