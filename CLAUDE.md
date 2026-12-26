# Claude Code Instructions — Turo Docs Desktop

Before making any code, schema, settings, packaging, or release changes in this repository, read and strictly follow [`AGENTS.md`](./AGENTS.md), especially all **Backward Compatibility & Safe Release** rules.

Key invariants (full details in `AGENTS.md`):
1. Never change `package.json` `name`, `build.appId`, `build.productName`, or `resolveDataDir()` without migrating user data.
2. Never modify existing SQLite tables without a backup-first, versioned `PRAGMA user_version` migration; never drop/rename columns or add `NOT NULL` columns without defaults.
3. Always hydrate persisted JSON (`extracted_json`, `transponders`, `settings`) defensively with defaults.
4. Preserve the GitHub Release asset contract (`Turo-Docs-<version>-arm64/x64.{dmg,zip}` + `SHA256SUMS.txt`) so already-installed `v1.0.x` clients can always self-update.
5. Never rename `persist:turo` or unnecessarily rotate `turo-docs-ca-v3.crt`.
6. Always run `pnpm run typecheck`, `pnpm test`, and `pnpm run build` before releasing.
