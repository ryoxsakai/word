# Incremental viewer publication

The editing database remains D1. Public viewing reads separately stored R2 snapshots. Data shards are scoped by notebook and Section; completed HTML is scoped by Chapter. The home page embeds Crossover Chapter 1. Subsequent chapters use completed HTML and a content-hash keyed device cache. Search uses separate chapter indexes; print consumes the Section JSON snapshots. Updating one chapter does not rewrite a whole-book search corpus.

## Updates

Migration 0057 adds a transactional dirty journal and triggers. REST/MCP/import writes wake one Durable Object publisher. It rebuilds affected Section shards, affected Chapter HTML, dependent cross-reference chapters, and lightweight indexes. Unchanged object hashes are reused. Moves invalidate both old and new Sections. There is no scheduled cron and no idle polling.

The publisher saves resumable progress, acknowledges only the exact journal revision it processed, and publishes a **complete notebook** at a time. Word and idiom indexes, affected Section JSON, related Chapter HTML and search/reference metadata for that notebook are committed as one coherent unit. Crossover is prioritized; pending work in legacy, sample, AWL and Oxford notebooks must not delay its completed snapshot. A failure preserves the previous complete publication. Resumable stage and journal checks, retry/backoff and stale-alarm recovery must never lose an acknowledged edit or roll back a completed notebook.

An immutable `manifests/<revision>.json` is written before atomically switching `current.json`. `listRevisions` records a notebook-specific revision and publication time. The global revision identifies the exact immutable data set; the notebook revision changes only when that notebook changes. Recent retired revisions are available for a bounded reading/print session, not as an unrestricted historical archive. A deleted/unavailable notebook must not be served from an older revision. Media keeps its existing current-only access behavior.

## Viewer freshness and cache

- The initial prebuilt HTML, previously viewed notebook/Sections, and chapter hash cache provide immediate reading. Ordinary content remains R2-only. The lightweight `/mcp-viewer/api/lists/:list/viewer/version` endpoint reports the published global revision, notebook revision, generated time, chapter information and whether publication is pending. Unknown status is treated conservatively rather than claiming freshness. Ordinary user reads do not regenerate content.
- Recheck version in the background. If the notebook revision changes, load a coherent bootstrap and replace changed material; continue to reuse unchanged chapter hashes and unchanged media. Guard stale in-flight responses, verify chapter hash/revision, and preserve the stable word/Section reading position. Cache clear is a separate optional action, not a prerequisite for refresh.
- `最新版を読み込む` explicitly checks the server publication state. Keep the previous readable document while updates are being prepared, show `反映中` rather than presenting it as the latest, and automatically check again within a bounded retry interval. A transport error must remain distinguishable from confirmed latest. The same publication checks apply to pull-to-refresh.
- Read or print data is pinned to one immutable global revision across bootstrap, chapter/Section JSON, search and word/idiom queries. If the selected revision is unavailable or expired, restart the coherent operation or show an actionable error, never silently combine it with another version. Before starting a whole-book print, confirm a complete published notebook; keep the original continuous print layout. The current reading UI is not converted to pagination by this change.
- Measure time from D1 change to visible publication, compare publication manifest hashes, and log only status/scope/timing—not vocabulary contents or credentials. A lag of seconds is expected; a long wait for unrelated notebooks is not. On 2026-12-27, an observed shared edit affected 18 notebooks, 91 JSON shards/indexes and 22 prebuilt chapters while the Crossover itself affected 25 Sections and 2 chapters; `raise` saved at 20:28 JST remained in the old public snapshot until 21:13. Comparing public records with the authenticated source confirmed all 500 audited entries eventually matched. This was not a browser-cache failure.

Direct SQL writes are journaled but cannot wake a Worker. After direct SQL maintenance, POST `/mcp-viewer-publish` using a `vocab:write` OAuth bearer or the `VIEWER_PUBLISH_TOKEN` secret. GET on that endpoint reports building/ready/failed status. Do not store tokens in this repository.

## Deployment and recovery

1. Apply migration 0057 and provision `vocab-viewer-snapshots`.
2. Deploy the Worker with `VIEWER_STATIC_ENABLED=false`, the R2 binding and SQLite Durable Object binding.
3. Wake the publisher once; wait for ready. This initial build reads existing D1 content once per shard.
4. Enable `VIEWER_STATIC_ENABLED=true` only after initial publication. Add the dashboard route `vocab.lrnr.jp/*` to `vocab-app`, keeping existing MCP/OAuth routes. Root paths use R2 HTML; other Pages paths pass through to their existing origin. `run_worker_first` is required for the generated root page.
5. Verify root HTML, Chapter endpoints, search, media, print and navigation. Viewer code has no D1 fallback on snapshot failure.

To roll back serving, set `VIEWER_STATIC_ENABLED=false`; the root passes through to Pages and API reads use the prior handler. Keep bindings and journal so edits are not lost. On a template/renderer-only release that changes prebuilt Chapter HTML, bump `VIEWER_RENDERER_VERSION` in `worker/src/viewer-snapshots.js`. The first home or Chapter GET detects an old manifest and requests the fixed, idempotent renderer upgrade. The Publisher rebuilds Chapter HTML from existing Section JSON, restarts incomplete old renderer fragments, and atomically publishes the new renderer version. Until then the preceding complete snapshot is served. No word data or dirty journal rows are changed by the upgrade. Verify the `x-viewer-renderer-version` header on home and Chapter responses; if the release did not bump the version, deploying code alone does not regenerate existing content. Content-addressed objects remain in R2 for recovery; public access is limited to the current and explicitly retained recent immutable revisions.

Tests: `npm --prefix worker run test:snapshots` and `node .github/tests/static-chapters.integration.mjs`.
