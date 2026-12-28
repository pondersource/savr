# Notes on Savr

What is specific to this app. The rules that all our forks share are in
[AGENTS.md](AGENTS.md).

- **Upstream:** [jonocodes/savr](https://github.com/jonocodes/savr)
- **Live site:** <https://savr.pondersource.com>, published on every push to
  `main` (`.github/workflows/pondersource-pages.yml`)

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for how to start, build, run
tests, debugging, and code structure.

See [README.md](README.md) for general descriptions of features and
motivations.

## Checks

Use the Node.js version in `.nvmrc`.

- `npm run lint`
- `npm test -- --runInBand`
- `npm run build:prod`
- `node --test tests/atomic/article.test.cjs` for the Atomic version
- `npx playwright test -c tests/acceptance` for the browser tests that need no
  Docker, after `npx playwright install chromium`. Most of them replace rs.js
  with [tests/acceptance/rs-stub](tests/acceptance/rs-stub/README.md);
  `remotestorage.spec.cjs` uses the real one with a local storage server.

## Merging from upstream

Merge with a merge commit, not a squash. Keep these parts of ours:

- the packages in `vendor/` for `remotestoragejs`, `remotestorage-widget` and
  `@pondersource/rs-apps` in `package.json`, and how `src/utils/sync/storage.ts`
  and `src/utils/article/publicExport.ts` use them
- `'wasm-unsafe-eval'` in `lib/src/csp.ts`: the Atomic storage doesn't load
  without it
- `src/config/storage-providers.json` and its use in `environment.ts`

In the browser tests, don't look for the first URL field on the page: that one
belongs to our storage widget.

## Upstream's agent skills

These documents come from upstream and describe its way of working:

- Issues: upstream uses GitHub Issues on jonocodes/savr. See
  [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).
- Triage labels: `needs-triage`, `needs-info`, `ready-for-agent`,
  `ready-for-human`, `wontfix`. See
  [docs/agents/triage-labels.md](docs/agents/triage-labels.md).
- Domain docs: one `CONTEXT.md` (created lazily) plus `docs/adr/`. See
  [docs/agents/domain.md](docs/agents/domain.md).
