import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import {
  accessSync,
  constants as fsConstants,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { UpdateAssetInfo, UpdateStatus } from '../../shared/types';
import { getSettings } from './settings';

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  url: string;
  browser_download_url: string;
}

export interface GitHubReleasePayload {
  tag_name: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export function cleanVersion(v: string): string {
  return v.trim().replace(/^v/i, '');
}

/**
 * Compares two semver strings. Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const [aMain, aPre] = cleanVersion(a).split('-');
  const [bMain, bPre] = cleanVersion(b).split('-');
  const aParts = aMain.split('.').map((n) => parseInt(n, 10) || 0);
  const bParts = bMain.split('.').map((n) => parseInt(n, 10) || 0);

  for (let i = 0; i < Math.max(3, aParts.length, bParts.length); i++) {
    const av = aParts[i] ?? 0;
    const bv = bParts[i] ?? 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }

  // Release beats prerelease of same version (e.g. 1.0.0 > 1.0.0-beta.1)
  if (!aPre && bPre) return 1;
  if (aPre && !bPre) return -1;
  if (aPre && bPre) return aPre.localeCompare(bPre);
  return 0;
}

/**
 * Picks the best macOS release asset for the current CPU architecture.
 * Strongly prefers `.zip` (supports 1-click in-place unsigned update via ditto) over `.dmg`.
 */
export function selectBestMacAsset(
  assets: GitHubReleaseAsset[],
  arch: string,
  useApiDownloadUrl = false
): UpdateAssetInfo | null {
  const macCandidates = assets.filter((a) => {
    const lower = a.name.toLowerCase();
    return (lower.endsWith('.zip') || lower.endsWith('.dmg')) && !lower.endsWith('.blockmap');
  });

  if (macCandidates.length === 0) return null;

  const score = (asset: GitHubReleaseAsset): number => {
    const lower = asset.name.toLowerCase();
    let s = 0;
    // Prefer zip for seamless 1-click in-place swap
    if (lower.endsWith('.zip')) s += 40;
    else if (lower.endsWith('.dmg')) s += 20;

    // Architecture match
    if (arch === 'arm64') {
      if (lower.includes('arm64') || lower.includes('apple-silicon')) s += 30;
      else if (lower.includes('universal')) s += 25;
      else if (lower.includes('x64') || lower.includes('intel')) s -= 25;
    } else {
      if (lower.includes('x64') || lower.includes('intel')) s += 30;
      else if (lower.includes('universal')) s += 25;
      else if (lower.includes('arm64')) s -= 25;
    }

    if (lower.includes('mac') || lower.includes('darwin') || lower.includes('turo')) s += 5;
    return s;
  };

  macCandidates.sort((a, b) => score(b) - score(a));
  const best = macCandidates[0];
  return {
    name: best.name,
    url: useApiDownloadUrl ? best.url : best.browser_download_url,
    size: best.size,
    kind: best.name.toLowerCase().endsWith('.zip') ? 'zip' : 'dmg',
  };
}

export function parseSha256Sums(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split('\n')) {
    const m = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (m) {
      map.set(m[2].trim(), m[1].toLowerCase());
    }
  }
  return map;
}

export function resolveCurrentAppBundlePath(execPath: string): string | null {
  // Packaged macOS path looks like: /Applications/Turo Docs.app/Contents/MacOS/Turo Docs
  const marker = '.app/Contents/MacOS/';
  const idx = execPath.indexOf(marker);
  if (idx === -1) return null;
  return execPath.slice(0, idx + 4);
}

function findDotAppInDir(dir: string): string | null {
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.endsWith('.app')) {
      return join(dir, entry.name);
    }
  }
  return null;
}

export interface UpdaterRuntime {
  currentVersion: string;
  isPackaged: boolean;
  execPath: string;
  tempDir: string;
  defaultRepo: string;
  quitApp: () => void;
  openPath: (p: string) => Promise<string>;
  showItemInFolder: (p: string) => void;
  openExternal: (url: string) => Promise<void>;
}

export class RemoteUpdater {
  private runtime: UpdaterRuntime;
  private status: UpdateStatus;
  private checksumUrl: string | null = null;
  private listeners = new Set<(status: UpdateStatus) => void>();

  constructor(runtime: UpdaterRuntime) {
    this.runtime = runtime;
    this.status = {
      status: 'idle',
      currentVersion: runtime.currentVersion,
      arch: process.arch,
      isPackaged: runtime.isPackaged,
      repo: runtime.defaultRepo,
    };
  }

  onStatus(cb: (status: UpdateStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(patch: Partial<UpdateStatus>): UpdateStatus {
    this.status = { ...this.status, ...patch };
    for (const cb of this.listeners) {
      try {
        cb(this.status);
      } catch {
        // ignore listener errors
      }
    }
    return this.status;
  }

  getEffectiveConfig(): { repo: string; token: string } {
    const settings = getSettings();
    const repo = (settings.updateRepo || this.runtime.defaultRepo || '').trim();
    const token = (settings.updateGithubToken || '').trim();
    return { repo, token };
  }

  getStatus(): UpdateStatus {
    const { repo } = this.getEffectiveConfig();
    return { ...this.status, repo };
  }

  async checkForUpdates(): Promise<UpdateStatus> {
    const { repo, token } = this.getEffectiveConfig();
    if (!repo || !repo.includes('/')) {
      return this.emit({
        status: 'error',
        repo,
        error: 'Set GitHub repository (owner/repo) in Settings → Remote Updates first.',
        checkedAt: new Date().toISOString(),
      });
    }

    this.emit({
      status: 'checking',
      repo,
      error: undefined,
    });

    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': `TuroDocs/${this.runtime.currentVersion}`,
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      const resp = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers,
      });

      if (resp.status === 404) {
        return this.emit({
          status: 'up_to_date',
          repo,
          latestVersion: this.runtime.currentVersion,
          checkedAt: new Date().toISOString(),
          error: undefined,
        });
      }

      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(`GitHub API HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`);
      }

      const release = (await resp.json()) as GitHubReleasePayload;
      const latestVersion = cleanVersion(release.tag_name || '');
      const assets = release.assets || [];
      const checksumAsset = assets.find((a) => /sha256/i.test(a.name));
      this.checksumUrl = checksumAsset
        ? token
          ? checksumAsset.url
          : checksumAsset.browser_download_url
        : null;

      const bestAsset = selectBestMacAsset(assets, process.arch, Boolean(token));
      const isNewer = latestVersion && compareSemver(latestVersion, this.runtime.currentVersion) > 0;

      if (!isNewer) {
        return this.emit({
          status: 'up_to_date',
          repo,
          latestVersion: latestVersion || this.runtime.currentVersion,
          releaseUrl: release.html_url,
          checkedAt: new Date().toISOString(),
        });
      }

      const appBundle = resolveCurrentAppBundlePath(this.runtime.execPath);
      const canInPlaceInstall =
        process.platform === 'darwin' &&
        this.runtime.isPackaged &&
        Boolean(appBundle) &&
        bestAsset?.kind === 'zip';

      return this.emit({
        status: 'available',
        repo,
        latestVersion,
        releaseName: release.name || `v${latestVersion}`,
        releaseNotes: release.body || '',
        releaseUrl: release.html_url,
        publishedAt: release.published_at,
        asset: bestAsset ?? undefined,
        canInPlaceInstall,
        progressPercent: 0,
        downloadedPath: undefined,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      return this.emit({
        status: 'error',
        repo,
        error: err instanceof Error ? err.message : String(err),
        checkedAt: new Date().toISOString(),
      });
    }
  }

  async downloadUpdate(): Promise<UpdateStatus> {
    if (!this.status.asset) {
      return this.emit({
        status: 'error',
        error: 'No downloadable macOS asset (.zip or .dmg) found in this GitHub Release.',
      });
    }

    const { token } = this.getEffectiveConfig();
    const asset = this.status.asset;
    const downloadDir = join(this.runtime.tempDir, 'turo-docs-updates');
    mkdirSync(downloadDir, { recursive: true });
    const targetPath = join(downloadDir, asset.name);

    this.emit({
      status: 'downloading',
      progressPercent: 0,
      downloadedBytes: 0,
      totalBytes: asset.size || 0,
      error: undefined,
    });

    try {
      const headers: Record<string, string> = {
        'User-Agent': `TuroDocs/${this.runtime.currentVersion}`,
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers.Accept = 'application/octet-stream';
      }

      const resp = await fetch(asset.url, { headers, redirect: 'follow' });
      if (!resp.ok || !resp.body) {
        throw new Error(`Download failed (HTTP ${resp.status})`);
      }

      const totalBytes = Number(resp.headers.get('content-length')) || asset.size || 0;
      const hash = createHash('sha256');
      const fileStream = createWriteStream(targetPath);
      const reader = resp.body.getReader();
      let downloadedBytes = 0;
      let lastEmit = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            const buf = Buffer.from(value);
            hash.update(buf);
            fileStream.write(buf);
            downloadedBytes += buf.length;
            const now = Date.now();
            if (now - lastEmit > 150) {
              lastEmit = now;
              const pct = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
              this.emit({
                status: 'downloading',
                downloadedBytes,
                totalBytes,
                progressPercent: pct,
              });
            }
          }
        }
      } finally {
        await new Promise<void>((res, rej) => {
          fileStream.end((e?: Error | null) => (e ? rej(e) : res()));
        });
      }

      // Optional SHA-256 verification if release contains SHA256SUMS.txt
      if (this.checksumUrl) {
        try {
          const sumHeaders: Record<string, string> = {
            'User-Agent': `TuroDocs/${this.runtime.currentVersion}`,
          };
          if (token) {
            sumHeaders.Authorization = `Bearer ${token}`;
            sumHeaders.Accept = 'application/octet-stream';
          }
          const sumResp = await fetch(this.checksumUrl, { headers: sumHeaders, redirect: 'follow' });
          if (sumResp.ok) {
            const sums = parseSha256Sums(await sumResp.text());
            const expected = sums.get(asset.name);
            const actual = hash.digest('hex').toLowerCase();
            if (expected && expected !== actual) {
              rmSync(targetPath, { force: true });
              throw new Error(`SHA-256 mismatch for ${asset.name}. Download aborted for safety.`);
            }
          }
        } catch (sumErr) {
          if (sumErr instanceof Error && sumErr.message.includes('SHA-256 mismatch')) {
            throw sumErr;
          }
          // Ignore non-fatal checksum fetch errors
        }
      }

      return this.emit({
        status: 'downloaded',
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        progressPercent: 100,
        downloadedPath: targetPath,
      });
    } catch (err) {
      return this.emit({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async installUpdate(): Promise<{
    ok: boolean;
    mode: 'in_place' | 'opened_dmg' | 'revealed';
    message: string;
  }> {
    const filePath = this.status.downloadedPath;
    if (!filePath || !existsSync(filePath)) {
      throw new Error('Downloaded update file not found. Please download the update again.');
    }

    // DMG path: mount DMG natively in macOS so user drags into Applications
    if (filePath.toLowerCase().endsWith('.dmg')) {
      await this.runtime.openPath(filePath);
      return {
        ok: true,
        mode: 'opened_dmg',
        message: 'Opened installer DMG. Drag Turo Docs.app into Applications to complete update.',
      };
    }

    // ZIP path: 1-click in-place swap & relaunch on packaged macOS .app
    const currentAppPath = resolveCurrentAppBundlePath(this.runtime.execPath);
    if (process.platform === 'darwin' && this.runtime.isPackaged && currentAppPath) {
      try {
        // Verify we can write to the parent directory (e.g. /Applications or ~/Applications)
        accessSync(dirname(currentAppPath), fsConstants.W_OK);
      } catch {
        this.runtime.showItemInFolder(filePath);
        return {
          ok: true,
          mode: 'revealed',
          message:
            'Revealed downloaded update in Finder (app folder requires administrator permission to replace).',
        };
      }

      this.emit({ status: 'installing' });

      const stageDir = join(this.runtime.tempDir, `turo-docs-stage-${Date.now()}`);
      mkdirSync(stageDir, { recursive: true });

      // Extract zip preserving macOS .app symlinks & executable bits
      execFileSync('ditto', ['-xk', filePath, stageDir], { stdio: 'pipe', timeout: 60000 });
      const newAppPath = findDotAppInDir(stageDir);
      if (!newAppPath) {
        throw new Error('Update archive does not contain a macOS .app bundle.');
      }

      // Clear quarantine flag on extracted unsigned app so macOS launches it smoothly
      try {
        execFileSync('xattr', ['-dr', 'com.apple.quarantine', newAppPath], { stdio: 'pipe' });
      } catch {
        // ignore if no quarantine attribute present
      }

      const scriptPath = join(this.runtime.tempDir, `turo-docs-swap-${Date.now()}.sh`);
      const backupPath = `${currentAppPath}.old-backup`;
      const esc = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

      const script = [
        '#!/bin/sh',
        'set -e',
        `PID=${process.pid}`,
        'for i in $(seq 1 30); do',
        '  if ! kill -0 "$PID" 2>/dev/null; then break; fi',
        '  sleep 0.25',
        'done',
        `rm -rf ${esc(backupPath)}`,
        `mv ${esc(currentAppPath)} ${esc(backupPath)}`,
        `if mv ${esc(newAppPath)} ${esc(currentAppPath)}; then`,
        `  rm -rf ${esc(backupPath)}`,
        'else',
        `  mv ${esc(backupPath)} ${esc(currentAppPath)}`,
        '  exit 1',
        'fi',
        `rm -rf ${esc(stageDir)}`,
        `open -n ${esc(currentAppPath)}`,
        `rm -f ${esc(scriptPath)}`,
      ].join('\n');

      writeFileSync(scriptPath, script, { mode: 0o755 });
      const child = spawn('/bin/sh', [scriptPath], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();

      setTimeout(() => {
        this.runtime.quitApp();
      }, 250);

      return {
        ok: true,
        mode: 'in_place',
        message: 'Installing update and restarting Turo Docs...',
      };
    }

    // Dev mode fallback: reveal downloaded archive in Finder
    this.runtime.showItemInFolder(filePath);
    return {
      ok: true,
      mode: 'revealed',
      message: 'Downloaded update revealed in Finder (in-place auto-swap runs in packaged .app).',
    };
  }

  async openReleasePage(): Promise<void> {
    if (this.status.releaseUrl) {
      await this.runtime.openExternal(this.status.releaseUrl);
    }
  }
}

export function readBakedUpdateRepo(): string {
  const candidates = [
    resolve(__dirname, '../package.json'),
    resolve(process.cwd(), 'package.json'),
    resolve(process.cwd(), 'desktop/package.json'),
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const pkg = JSON.parse(readFileSync(p, 'utf-8')) as {
        turoDocs?: { updateRepo?: string };
      };
      if (pkg.turoDocs?.updateRepo) return pkg.turoDocs.updateRepo;
    } catch {
      // ignore
    }
  }
  return '';
}
