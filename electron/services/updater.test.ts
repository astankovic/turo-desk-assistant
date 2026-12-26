import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  parseSha256Sums,
  resolveCurrentAppBundlePath,
  selectBestMacAsset,
  type GitHubReleaseAsset,
} from './updater';

describe('RemoteUpdater helpers', () => {
  it('compares semver strings accurately', () => {
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1);
    expect(compareSemver('v1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('1.0.0', 'v1.0.0')).toBe(0);
    expect(compareSemver('1.0.0-beta.1', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0-beta.1')).toBe(1);
    expect(compareSemver('0.9.9', '1.0.0')).toBe(-1);
  });

  it('selects matching architecture .zip over .dmg for 1-click macOS update', () => {
    const assets: GitHubReleaseAsset[] = [
      {
        name: 'Turo-Docs-1.1.0-arm64.dmg',
        size: 110_000_000,
        url: 'https://api.github.com/assets/1',
        browser_download_url: 'https://github.com/dl/arm64.dmg',
      },
      {
        name: 'Turo-Docs-1.1.0-x64.zip',
        size: 105_000_000,
        url: 'https://api.github.com/assets/2',
        browser_download_url: 'https://github.com/dl/x64.zip',
      },
      {
        name: 'Turo-Docs-1.1.0-arm64.zip',
        size: 104_000_000,
        url: 'https://api.github.com/assets/3',
        browser_download_url: 'https://github.com/dl/arm64.zip',
      },
      {
        name: 'Turo-Docs-1.1.0-arm64.dmg.blockmap',
        size: 100_000,
        url: 'https://api.github.com/assets/4',
        browser_download_url: 'https://github.com/dl/blockmap',
      },
    ];

    const arm = selectBestMacAsset(assets, 'arm64', false);
    expect(arm?.name).toBe('Turo-Docs-1.1.0-arm64.zip');
    expect(arm?.kind).toBe('zip');
    expect(arm?.url).toBe('https://github.com/dl/arm64.zip');

    const intel = selectBestMacAsset(assets, 'x64', true);
    expect(intel?.name).toBe('Turo-Docs-1.1.0-x64.zip');
    expect(intel?.url).toBe('https://api.github.com/assets/2');
  });

  it('parses SHA256SUMS.txt accurately', () => {
    const hash = 'a'.repeat(64);
    const map = parseSha256Sums(`${hash}  Turo-Docs-1.1.0-arm64.zip\n`);
    expect(map.get('Turo-Docs-1.1.0-arm64.zip')).toBe(hash);
  });

  it('resolves packaged macOS .app bundle path from process.execPath', () => {
    expect(
      resolveCurrentAppBundlePath('/Applications/Turo Docs.app/Contents/MacOS/Turo Docs')
    ).toBe('/Applications/Turo Docs.app');
    expect(resolveCurrentAppBundlePath('/usr/local/bin/node')).toBeNull();
  });
});
