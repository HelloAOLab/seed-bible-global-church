# reader-web — the Seed Bible UI

Vite + Preact + `@preact/signals`, deployed as a Worker with static assets and SSR. Signs in with the faithnet Home through `@agenticprimitives/connect-client` (`src/session.ts`) and talks to **one origin**: reader-a2a (`src/backend/`). It never fetches an MCP, `seed-bible.svc`, or an agent card (ADR-0044).

Layout (`src/backend`, `state/<domain>`, `components/<domain>`, `extensions/`, `i18n/`, `styles/`, `sw/`, `routes/`, `worker/`) is in [`docs/architecture/repo-layout.md`](../../docs/architecture/repo-layout.md). Nothing here imports `@casual-simulation/*` or `packages/seed-bible/**`; code is ported by copy and rewritten against `ReaderBackend`.

## People histories

Discover opens `/people/`. Each profile links to the Greek witness passages by book. People with sourced episodes also have a timeline, and each relative-order link opens its evidence. The pages are rendered from a pinned producer snapshot at build time.

Extract `evaluations/bible-translation/nt-person-histories/d30ac587-all.tar.gz` from the Skills repository. From the Seed package run the following command before the normal web build.

```sh
python3 scripts/render-person-histories.py /path/to/d30ac587-all --reader-text /path/to/bsb.txt --origin-report /path/to/nt-person-histories/jesus-origin-d30ac587.json
```

The optional public-domain Berean Standard Bible text supplies English for reading. The exporter checks its edition hash. Greek evidence, personal roles, related context, and temporal links all come from the snapshot. The earlier top-30 snapshot remains readable with the same renderer.

The optional origin report is produced by the source-only ingest comparison and stored beside the archive in Skills. The renderer checks the timeline and sequence digests before publishing its findings.
