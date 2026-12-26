# Turo Docs — MacBook Desktop App

Electron + React/Vite (TypeScript) desktop application for managing Turo toll documentation, mobile receipt scanning, LLM Vision extraction, and in-app Turo trip/vehicle syncing.

## Key Features

1. **Mobile QR Receipt Scanner with Auto-Crop (`Scan Receipts`)**
   - Built-in local HTTP server on your MacBook's Wi-Fi IP with session token + QR code.
   - Phone opens the local web scanner (zero external CDN calls, works on plain local HTTP with full native camera resolution).
   - Automatic paper/receipt edge detection (Otsu thresholding + connected components + convex hull 4-corner quad), interactive corner handles with zoom magnifier loupe, true 2D homography perspective warp, document enhancement / B&W filters, and multi-page batch upload (`Send & Scan Next`).

2. **Multi-Provider LLM Vision Extraction**
   - **OpenRouter** first (`google/gemini-2.5-flash` default, plus Gemini 2.5 Pro, Claude Sonnet 4, GPT-4o, or custom model slug).
   - Also supports direct **OpenAI**, **Anthropic**, **xAI (Grok)**, and **Google Gemini** API keys in Settings.
   - Tailored for multi-row Florida FDOT Toll-by-Plate / SunPass / E-Pass invoices and single receipts, with duplicate detection and side-by-side zoomable Review & Edit before saving.

3. **Built-In Turo Mini Browser (`Turo Browser`)**
   - Persistent Electron `<webview>` (`persist:turo`) so you sign into Turo once inside the app.
   - Navigate to **Trips History**, **Booked Trips**, or **Vehicles / Listings**, scroll to load your data, and click **Sync Visible Page to DB** to populate Trips & Vehicles automatically and map tolls.

4. **Independent SQLite Database, Auto-Mapping & Turo PDF Export**
   - Independent SQLite database (`turo-docs.sqlite`) + local cropped receipt image archive (`scans/`).
   - Automatically matches tolls to vehicles (by plate or transponder) and trips (by date range).
   - Generates Turo-ready **Toll Reimbursement PDFs** with optional embedded cropped receipt pages as supporting proof, plus CSV & full JSON backup exports.

## Commands (from repo root)

```bash
# Install desktop dependencies
pnpm desktop:install

# Run in development mode (Vite HMR + Electron)
pnpm desktop:dev

# Build and launch Electron desktop app
pnpm desktop:start

# Run unit & local scan server tests
pnpm desktop:test

# Package as macOS .dmg + .zip + SHA256SUMS.txt (output in desktop/release/)
pnpm desktop:package

# Build & publish directly to GitHub Releases (requires `gh` CLI authenticated)
pnpm desktop:release
```

## Remote Updates (GitHub Releases — No Apple Developer Certificate Needed)

1. Set your GitHub repository once in [`desktop/package.json`](package.json) under `"turoDocs": { "updateRepo": "owner/repo" }` before packaging v1 (users can also configure or override it in **Settings → Remote Updates**).
2. To ship a new version (e.g. `1.0.1`):
   - Bump `"version"` in `desktop/package.json`.
   - Run `pnpm desktop:release` (builds `Turo-Docs-<version>-<arch>.dmg`, `.zip`, and `SHA256SUMS.txt`, then publishes a GitHub Release).
3. On every user's MacBook:
   - Turo Docs checks GitHub Releases automatically on startup (or manually in **Settings → Remote Updates**).
   - Shows a compact top update banner with live download progress bar + SHA-256 verification.
   - Clicking **Install & Restart** extracts the `.zip` with `ditto`, clears `com.apple.quarantine`, atomically swaps the `.app` bundle, and relaunches — preserving all local SQLite data and scanned receipts in `~/Library/Application Support/turo-docs-desktop/`.

## Agent & Backward Compatibility Guidelines

All coding agents and contributors must follow the backward-compatibility and safe-release rules documented in [`AGENTS.md`](./AGENTS.md) (mirrored in [`CLAUDE.md`](./CLAUDE.md)).
