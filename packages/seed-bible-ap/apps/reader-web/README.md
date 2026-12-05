# reader-web — the Seed Bible UI

Vite + Preact + `@preact/signals`, deployed as a Worker with static assets and SSR. Signs in with the faithnet Home through `@agenticprimitives/connect-client` (`src/session.ts`) and talks to **one origin**: reader-a2a (`src/backend/`). It never fetches an MCP, `seed-bible.svc`, or an agent card (ADR-0044).

Layout (`src/backend`, `state/<domain>`, `components/<domain>`, `extensions/`, `i18n/`, `styles/`, `sw/`, `routes/`, `worker/`) is in [`docs/architecture/repo-layout.md`](../../docs/architecture/repo-layout.md). Nothing here imports `@casual-simulation/*` or `packages/seed-bible/**`; code is ported by copy and rewritten against `ReaderBackend`.

## People histories

Discover links to `/people/`. The individual pages and their verse links render directly from the Scripture producer’s versioned snapshot. From the Seed package, run `python3 scripts/render-person-histories.py /path/to/extracted/d30ac587` to refresh them before the web build. The input archive is `evaluations/bible-translation/nt-person-histories/d30ac587-top30.tar.gz` in the Skills repository. Each page carries its source revision, attribution and review status.
