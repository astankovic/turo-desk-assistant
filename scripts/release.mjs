#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(__dirname, '..');
const releaseDir = join(desktopDir, 'release');
const pkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf-8'));
const version = pkg.version;
const repo = process.env.TURO_DOCS_UPDATE_REPO || pkg.turoDocs?.updateRepo || '';

const args = new Set(process.argv.slice(2));
const checksumsOnly = args.has('--checksums-only');
const shouldPublish = args.has('--publish');

function generateChecksums() {
  if (!existsSync(releaseDir)) {
    throw new Error(`Release folder not found at ${releaseDir}`);
  }
  const files = readdirSync(releaseDir)
    .filter((f) => (f.endsWith('.dmg') || f.endsWith('.zip')) && f.includes(version))
    .sort();

  if (files.length === 0) {
    throw new Error(`No .dmg or .zip files found for version ${version} in ${releaseDir}`);
  }

  const lines = files.map((file) => {
    const hash = createHash('sha256')
      .update(readFileSync(join(releaseDir, file)))
      .digest('hex');
    return `${hash}  ${file}`;
  });

  const sumPath = join(releaseDir, 'SHA256SUMS.txt');
  writeFileSync(sumPath, lines.join('\n') + '\n', 'utf-8');
  console.log(`Generated ${sumPath} for ${files.length} artifact(s):`);
  for (const l of lines) console.log('  ' + l);
  return { files, sumPath };
}

if (checksumsOnly) {
  generateChecksums();
  process.exit(0);
}

console.log(`Building Turo Docs v${version} for macOS (Apple Silicon arm64 + Intel x64)...`);
execFileSync('pnpm', ['run', 'build'], { cwd: desktopDir, stdio: 'inherit' });
execFileSync('npx', ['electron-builder', '--mac'], { cwd: desktopDir, stdio: 'inherit' });

const { files, sumPath } = generateChecksums();
const artifactPaths = [...files.map((f) => join(releaseDir, f)), sumPath];
const tag = `v${version}`;

if (shouldPublish) {
  if (!repo) {
    console.error(
      '\nMissing GitHub repo! Set "turoDocs.updateRepo": "owner/repo" in desktop/package.json or pass TURO_DOCS_UPDATE_REPO=owner/repo.'
    );
    process.exit(1);
  }
  console.log(`\nPublishing GitHub Release ${tag} to ${repo}...`);
  const releaseNotes = [
    `## Turo Docs ${tag}`,
    '',
    '### Downloads',
    '- **Apple Silicon Mac (M1 / M2 / M3 / M4):** `Turo-Docs-' + version + '-arm64.dmg`',
    '- **Intel Mac:** `Turo-Docs-' + version + '-x64.dmg`',
    '',
    '*(`.zip` files and `SHA256SUMS.txt` are used automatically for 1-click in-app remote updates.)*',
    '',
    '### First-time macOS launch (unsigned app)',
    'Right-click `Turo Docs.app` in Applications → **Open** (or run `xattr -dr com.apple.quarantine "/Applications/Turo Docs.app"`).',
  ].join('\n');

  execFileSync(
    'gh',
    [
      'release',
      'create',
      tag,
      ...artifactPaths,
      '--repo',
      repo,
      '--title',
      `Turo Docs ${tag}`,
      '--notes',
      releaseNotes,
    ],
    { cwd: desktopDir, stdio: 'inherit' }
  );
  console.log(`\nPublished ${tag} successfully to https://github.com/${repo}/releases/tag/${tag}`);
} else {
  console.log('\nArtifacts ready! To publish to GitHub Releases:');
  console.log(
    `  gh release create ${tag} ${artifactPaths.map((p) => `"${p}"`).join(' ')} --repo ${
      repo || 'OWNER/REPO'
    } --title "Turo Docs ${tag}"`
  );
}
