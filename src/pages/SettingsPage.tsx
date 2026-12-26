import React, { useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Key,
  Loader2,
  RefreshCw,
  Save,
  Server,
  Sparkles,
} from 'lucide-react';
import {
  LLM_PROVIDER_PRESETS,
  type AppSettings,
  type LLMProvider,
  type UpdateStatus,
} from '@shared/types';

interface SettingsPageProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const PROVIDERS: LLMProvider[] = ['openrouter', 'openai', 'anthropic', 'xai', 'gemini'];

export const SettingsPage: React.FC<SettingsPageProps> = ({ onNotify }) => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [paths, setPaths] = useState<{ dbPath: string; scansDir: string } | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [showGhToken, setShowGhToken] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    window.turoDocs.getSettings().then(setSettings);
    window.turoDocs.getAppPaths().then(setPaths);
    window.turoDocs.getUpdateStatus().then(setUpdateStatus);
    return window.turoDocs.onUpdateStatus(setUpdateStatus);
  }, []);

  if (!settings) {
    return <div className="p-6 text-xs text-slate-500">Loading settings...</div>;
  }

  const preset = LLM_PROVIDER_PRESETS[settings.llmProvider];
  const currentApiKey = settings.apiKeys[settings.llmProvider] || '';

  const handleProviderChange = (provider: LLMProvider) => {
    setSettings((prev) =>
      prev
        ? {
            ...prev,
            llmProvider: provider,
            llmModel: LLM_PROVIDER_PRESETS[provider].defaultModel,
          }
        : prev
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await window.turoDocs.saveSettings(settings);
      setSettings(saved);
      onNotify('Settings saved');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = async () => {
    const res = await window.turoDocs.exportAllJson();
    if (res.saved) onNotify(`Saved JSON backup to ${res.path}`);
  };

  const handleCheckUpdates = async () => {
    if (!settings) return;
    await window.turoDocs.saveSettings({
      updateRepo: settings.updateRepo,
      updateGithubToken: settings.updateGithubToken,
      autoCheckUpdates: settings.autoCheckUpdates,
    });
    const res = await window.turoDocs.checkForUpdates();
    setUpdateStatus(res);
    if (res.status === 'up_to_date') {
      onNotify(`You are on the latest version (v${res.currentVersion})`);
    } else if (res.status === 'available') {
      onNotify(`Update v${res.latestVersion} available!`);
    } else if (res.status === 'error' && res.error) {
      onNotify(res.error, 'error');
    }
  };

  const handleDownloadUpdate = async () => {
    const res = await window.turoDocs.downloadUpdate();
    setUpdateStatus(res);
    if (res.status === 'downloaded') {
      onNotify(`Downloaded v${res.latestVersion}`);
    } else if (res.status === 'error' && res.error) {
      onNotify(res.error, 'error');
    }
  };

  const handleInstallUpdate = async () => {
    try {
      const res = await window.turoDocs.installUpdate();
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <form onSubmit={handleSave} className="mx-auto max-w-3xl space-y-4 pb-6">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">
          API keys and preferences are stored locally in your SQLite database.
        </p>
        <button
          type="submit"
          disabled={saving}
          className="flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </div>

      {/* Vision API Section */}
      <section className="overflow-hidden rounded-md border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800">
          <Sparkles className="h-3.5 w-3.5 text-blue-700" />
          LLM Vision Provider
        </div>

        <div className="space-y-3.5 p-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {PROVIDERS.map((p) => {
              const hasKey = Boolean(settings.apiKeys[p]?.trim());
              const active = settings.llmProvider === p;
              return (
                <button
                  type="button"
                  key={p}
                  onClick={() => handleProviderChange(p)}
                  className={`flex flex-col items-start rounded border px-2.5 py-2 text-left transition ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-xs font-semibold capitalize">{p}</span>
                  <span className="mt-0.5 text-[10px]">
                    {hasKey ? (
                      <span className="font-medium text-emerald-700">● Configured</span>
                    ) : (
                      <span className="text-slate-400">Not set</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                {preset.label} API Key
              </label>
              <div className="relative">
                <Key className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type={showKey ? 'text' : 'password'}
                  value={currentApiKey}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      apiKeys: { ...settings.apiKeys, [settings.llmProvider]: e.target.value },
                    })
                  }
                  placeholder={preset.apiKeyPlaceholder}
                  className="h-8 w-full rounded border border-slate-200 bg-white pl-8 pr-8 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-700"
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <p className="mt-1 text-[10.5px] text-slate-400">
                Key portal: <span className="font-mono text-slate-600">{preset.docsUrl}</span>
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Vision Model
              </label>
              <select
                value={
                  preset.models.some((m) => m.id === settings.llmModel)
                    ? settings.llmModel
                    : '__custom__'
                }
                onChange={(e) => {
                  if (e.target.value !== '__custom__') {
                    setSettings({ ...settings, llmModel: e.target.value });
                  }
                }}
                className="h-8 w-full rounded border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {preset.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="__custom__">Custom model ID...</option>
              </select>
              <input
                value={settings.llmModel}
                onChange={(e) => setSettings({ ...settings, llmModel: e.target.value })}
                placeholder="google/gemini-2.5-flash"
                className="mt-1.5 h-7 w-full rounded border border-slate-200 bg-slate-50 px-2.5 font-mono text-[11.5px] text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={settings.autoProcessOnScan}
              onChange={(e) => setSettings({ ...settings, autoProcessOnScan: e.target.checked })}
              className="rounded border-slate-300 text-blue-700"
            />
            Automatically run LLM Vision extraction when a phone scan arrives
          </label>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Additional Prompt Instructions (Optional)
            </label>
            <textarea
              rows={2}
              value={settings.customPrompt}
              onChange={(e) => setSettings({ ...settings, customPrompt: e.target.value })}
              placeholder="e.g. Ignore 'Previous Amount Due'; always normalize FL license plates to 6 characters."
              className="w-full rounded border border-slate-200 bg-white p-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Local Scan Server */}
      <section className="overflow-hidden rounded-md border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800">
          <Server className="h-3.5 w-3.5 text-emerald-700" />
          Local Phone Scan Server
        </div>
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Port</label>
            <input
              type="number"
              value={settings.scanPort}
              onChange={(e) =>
                setSettings({ ...settings, scanPort: Number(e.target.value) || 47821 })
              }
              className="h-8 w-full rounded border border-slate-200 px-2.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Preferred Network IP
            </label>
            <input
              value={settings.preferredInterface}
              onChange={(e) => setSettings({ ...settings, preferredInterface: e.target.value })}
              placeholder="auto"
              className="h-8 w-full rounded border border-slate-200 px-2.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Remote Software Updates (GitHub Releases) */}
      <section className="overflow-hidden rounded-md border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <ArrowDownCircle className="h-3.5 w-3.5 text-blue-700" />
            Remote Updates (GitHub Releases)
          </div>
          {updateStatus && (
            <span className="font-mono text-[11px] text-slate-500">
              v{updateStatus.currentVersion} ({updateStatus.arch})
            </span>
          )}
        </div>

        <div className="space-y-3 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                GitHub Repository (owner/repo)
              </label>
              <input
                value={settings.updateRepo}
                onChange={(e) => setSettings({ ...settings, updateRepo: e.target.value })}
                placeholder="your-username/turo-docs"
                className="h-8 w-full rounded border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                GitHub Token (only needed for private repo)
              </label>
              <div className="relative">
                <input
                  type={showGhToken ? 'text' : 'password'}
                  value={settings.updateGithubToken}
                  onChange={(e) => setSettings({ ...settings, updateGithubToken: e.target.value })}
                  placeholder="github_pat_... (leave empty if public)"
                  className="h-8 w-full rounded border border-slate-200 bg-white px-2.5 pr-8 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowGhToken((s) => !s)}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-700"
                >
                  {showGhToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={settings.autoCheckUpdates}
              onChange={(e) => setSettings({ ...settings, autoCheckUpdates: e.target.checked })}
              className="rounded border-slate-300 text-blue-700"
            />
            Automatically check for updates when Turo Docs opens
          </label>

          {/* Status & Action Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-xs">
              {!updateStatus || updateStatus.status === 'idle' ? (
                <span className="text-slate-500">Not checked yet this session.</span>
              ) : updateStatus.status === 'checking' ? (
                <span className="inline-flex items-center gap-1.5 text-blue-700">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking GitHub Releases...
                </span>
              ) : updateStatus.status === 'up_to_date' ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Up to date (v{updateStatus.currentVersion})
                </span>
              ) : updateStatus.status === 'available' ? (
                <span className="font-medium text-blue-800">
                  New version <strong>v{updateStatus.latestVersion}</strong> available
                  {updateStatus.asset ? ` (${(updateStatus.asset.size / 1048576).toFixed(1)} MB)` : ''}
                </span>
              ) : updateStatus.status === 'downloading' ? (
                <div className="flex items-center gap-2 text-blue-800">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Downloading... {updateStatus.progressPercent ?? 0}%</span>
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full bg-blue-700 transition-all"
                      style={{ width: `${updateStatus.progressPercent ?? 0}%` }}
                    />
                  </div>
                </div>
              ) : updateStatus.status === 'downloaded' ? (
                <span className="font-medium text-emerald-700">
                  v{updateStatus.latestVersion} downloaded — ready to install.
                </span>
              ) : updateStatus.status === 'installing' ? (
                <span className="inline-flex items-center gap-1.5 text-blue-700">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Swapping app &amp; restarting...
                </span>
              ) : (
                <span className="text-rose-700">{updateStatus.error}</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCheckUpdates}
                disabled={
                  updateStatus?.status === 'checking' || updateStatus?.status === 'downloading'
                }
                className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw className="h-3 w-3" />
                Check for Updates
              </button>

              {updateStatus?.status === 'available' && updateStatus.asset && (
                <button
                  type="button"
                  onClick={handleDownloadUpdate}
                  className="flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-blue-800"
                >
                  <Download className="h-3 w-3" />
                  Download v{updateStatus.latestVersion}
                </button>
              )}

              {updateStatus?.status === 'downloaded' && (
                <button
                  type="button"
                  onClick={handleInstallUpdate}
                  className="flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-emerald-800"
                >
                  <RefreshCw className="h-3 w-3" />
                  {updateStatus.canInPlaceInstall ? 'Install & Restart' : 'Open Installer'}
                </button>
              )}

              {updateStatus?.releaseUrl && (
                <button
                  type="button"
                  onClick={() => window.turoDocs.openReleasePage()}
                  className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  title="Open release on GitHub"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {updateStatus?.releaseNotes && (
            <div className="max-h-32 overflow-y-auto rounded border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] whitespace-pre-wrap text-slate-600">
              {updateStatus.releaseNotes}
            </div>
          )}
        </div>
      </section>

      {/* Local Data & Backup */}
      <section className="overflow-hidden rounded-md border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800">
          Local Storage &amp; Export
        </div>
        <div className="space-y-3 p-4">
          {paths && (
            <div className="space-y-0.5 rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600">
              <div>DB: {paths.dbPath}</div>
              <div>Scans: {paths.scansDir}</div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.turoDocs.openDataFolder()}
              className="flex items-center gap-1.5 rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FolderOpen className="h-3.5 w-3.5 text-slate-500" />
              Reveal Scans in Finder
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="flex items-center gap-1.5 rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              Export JSON Backup
            </button>
          </div>
        </div>
      </section>
    </form>
  );
};
