# Agent Engineering Rules — Backward Compatibility & Safe Releases

> **Read this before modifying any database schema, settings, storage paths, updater logic, or Electron build configuration.**
> Existing users already have `Turo Docs.app` installed on macOS (Apple Silicon & Intel) with live local SQLite databases, scanned toll receipts, saved LLM API keys, Turo browser sessions, and trusted iPhone TLS certificates. Every future update (`v1.0.x`, `v1.x.x`, `v2.x.x`) MUST upgrade cleanly with **zero data loss** and **zero broken remote updates**.

---

## 1. User Data Directory & Bundle Identity (NEVER Break)

Packaged app data lives outside the `.app` bundle at:
`~/Library/Application Support/turo-docs-desktop/turo-docs-data/` (`turo-docs.sqlite`, `scans/`, `certs/`).

- **NEVER** change `desktop/package.json` `"name"` (`turo-docs-desktop`), `build.appId` (`com.turodocs.desktop`), or `resolveDataDir()` in `electron/main.ts` without writing an automatic migration that copies/preserves existing user data.
- **NEVER** change `build.productName` (`Turo Docs`) lightly — the in-place macOS updater (`electron/services/updater.ts`) swaps the `.app` bundle path on disk.

---

## 2. SQLite Schema & Migrations (Additive, Versioned, Backup-First)

`SCHEMA_SQL` in `electron/db/index.ts` uses `CREATE TABLE IF NOT EXISTS ...`, which creates new tables on upgrade but **does NOT alter existing tables** on users' machines.

- **New tables:** Safe to add via `CREATE TABLE IF NOT EXISTS`.
- **Altering existing tables (`receipts`, `tolls`, `cars`, `trips`, `settings`):**
  1. Introduce / increment a `PRAGMA user_version` migration step in `electron/db/index.ts`.
  2. Before running any destructive or multi-step schema migration (`ALTER TABLE` / table rebuild), automatically create a timestamped backup file (`turo-docs.sqlite.pre-v<N>.bak`).
  3. Wrap each migration step in a transaction and update `PRAGMA user_version = <N>` atomically.
  4. **NEVER** add a `NOT NULL` column without a `DEFAULT` value.
  5. **NEVER** drop or rename existing columns or tighten `CHECK (...)` constraints in a way that rejects existing rows — keep old values valid or migrate them explicitly first.
  6. Preserve `ON DELETE SET NULL` foreign-key behavior so deleting a receipt, car, or trip never silently destroys unrelated financial history.

---

## 3. Persisted JSON Fields (Defensive Hydration)

The following columns store JSON snapshots created by older app versions:
- `receipts.extracted_json` (`ExtractedReceiptPayload`)
- `cars.transponders` (`string[]`)
- `settings.value` (especially `apiKeys`)

Rules:
- Always hydrate parsed JSON by merging onto safe defaults (e.g., `{ ...EMPTY_PAYLOAD, ...parsed }`, `Array.isArray(parsed) ? parsed : []`).
- Never assume a newly added property exists on records created by an earlier version.
- Never remove or rename an existing JSON field without supporting read-fallback for the old field name.

---

## 4. Settings & User Secrets

Users configure LLM API keys (`openrouter`, `openai`, `anthropic`, `xai`, `gemini`), custom prompts, and update settings once.

- **NEVER** overwrite existing `settings` rows with defaults on startup or upgrade.
- Always merge new default keys non-destructively (`{ ...DEFAULT_SETTINGS, ...stored }`, and deep-merge `apiKeys`).
- If a setting key is ever renamed, continue reading the old key as a fallback before migrating it.

---

## 5. Scanned Receipt Files (`scans/`)

- `receipts.image_path` and `receipts.original_image_path` store filenames **relative to `scans/`**.
- Never change this relative-path contract or move/rename existing files inside `scans/` without migrating the corresponding DB columns in the same transaction.

---

## 6. Remote Updater & GitHub Releases Contract

Already-installed clients (`v1.0.0+`) run the `RemoteUpdater` code baked into their installed version (`electron/services/updater.ts`). **You cannot retroactively change how older installed apps parse GitHub Releases.**

Therefore, every future release on `astankovic/turo-desk-assistant` MUST preserve:
1. **Semver Git tags:** `vX.Y.Z` strictly greater than the previous release (matching `"version"` in `desktop/package.json`).
2. **Dual-arch macOS artifacts with exact naming:**
   - `Turo-Docs-<version>-arm64.dmg` (Apple Silicon initial install)
   - `Turo-Docs-<version>-arm64.zip` (Apple Silicon 1-click in-place update)
   - `Turo-Docs-<version>-x64.dmg` (Intel Mac initial install)
   - `Turo-Docs-<version>-x64.zip` (Intel Mac 1-click in-place update)
   - `SHA256SUMS.txt` (64-hex SHA-256 + two spaces + filename)
3. **Baked update repo:** Keep `"turoDocs": { "updateRepo": "astankovic/turo-desk-assistant" }` in `desktop/package.json` and `DEFAULT_UPDATE_REPO` in `electron/services/settings.ts`.
4. **Unsigned macOS compatibility:** Keep `build.mac.identity: null` and `npmRebuild: false` unless intentionally switching to Apple Developer signing + notarization. Do not add native C++ Node addons that require per-arch compilation unless both `arm64` and `x64` builds are verified.

---

## 7. Persistent Browser Sessions & iPhone Local TLS Certificates

- **Turo Browser (`persist:turo`):** NEVER rename the Electron session partition `persist:turo`, or all users will be logged out of Turo on upgrade.
- **Mobile Live Camera CA (`certs/turo-docs-ca-v3.crt`):** Users install and trust `Turo Docs Local CA` once on their iPhones. **NEVER** rotate, rename, or invalidate `turo-docs-ca-v3.crt` / `turo-docs-ca-v3.key` unless strictly required by a breaking iOS TLS policy change.

---

## 8. Shared Types & IPC Stability

- Keep `shared/types.ts` as the single source of truth for Electron main, preload, and React renderer.
- Whenever adding/changing an IPC channel, update `shared/types.ts`, `electron/preload.ts`, and `electron/main.ts` in the same change.
- Run `pnpm --dir desktop run typecheck` to confirm zero contract drift.

---

## 9. Mandatory Pre-Release Checklist (Before `pnpm desktop:release`)

Every agent preparing a release MUST complete all checks:

1. **Schema & Data Compatibility:** If DB schema or JSON shapes changed, add a unit test that initializes a DB with the **previous version's schema + sample rows**, runs `initDatabase()`, and verifies all reads/writes succeed without error or data loss.
2. **Typecheck:** `pnpm --dir desktop run typecheck` passes with 0 errors.
3. **Tests:** `pnpm --dir desktop test` passes 100% (including `doc-crop`, `core`, and `updater` suites).
4. **Build:** `pnpm --dir desktop run build` succeeds cleanly (including `dist-electron/sql-wasm.wasm` and `dist-electron/icon.png`).
5. **Version Bump & Clean Commit:** Bump `"version"` in `desktop/package.json`, commit cleanly (verify `data/`, `release/`, `node_modules/` are ignored), and push to `origin/main`.
6. **Dual-Arch Release Verification:** Confirm `desktop/release/` contains all 4 `arm64` + `x64` `.dmg`/`.zip` files and `SHA256SUMS.txt` before publishing to GitHub Releases.
