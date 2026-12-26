import { execute, queryAll } from '../db/index';
import { LLM_PROVIDER_PRESETS, type AppSettings, type LLMProvider } from '../../shared/types';

export const DEFAULT_UPDATE_REPO =
  process.env.TURO_DOCS_UPDATE_REPO || 'astankovic/turo-desk-assistant';

export const DEFAULT_SETTINGS: AppSettings = {
  llmProvider: 'openrouter',
  llmModel: LLM_PROVIDER_PRESETS.openrouter.defaultModel,
  apiKeys: {
    openrouter: process.env.OPENROUTER_API_KEY || '',
    openai: process.env.OPENAI_API_KEY || '',
    anthropic: process.env.ANTHROPIC_API_KEY || '',
    xai: process.env.XAI_API_KEY || '',
    gemini: process.env.GEMINI_API_KEY || '',
  },
  customPrompt: '',
  scanPort: 47821,
  preferredInterface: 'auto',
  autoProcessOnScan: false,
  updateRepo: DEFAULT_UPDATE_REPO,
  updateGithubToken: process.env.TURO_DOCS_GITHUB_TOKEN || '',
  autoCheckUpdates: true,
};

export function getSettings(): AppSettings {
  const rows = queryAll<{ key: string; value: string }>('SELECT key, value FROM settings');
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const rawProvider = (map.get('llmProvider') || DEFAULT_SETTINGS.llmProvider) as LLMProvider;
  const llmProvider: LLMProvider = rawProvider in LLM_PROVIDER_PRESETS ? rawProvider : 'openrouter';

  let apiKeys = { ...DEFAULT_SETTINGS.apiKeys };
  const storedKeys = map.get('apiKeys');
  if (storedKeys) {
    try {
      const parsed = JSON.parse(storedKeys) as Partial<Record<LLMProvider, string>>;
      apiKeys = { ...apiKeys, ...parsed };
    } catch {
      // keep defaults
    }
  }

  return {
    llmProvider,
    llmModel: map.get('llmModel') || LLM_PROVIDER_PRESETS[llmProvider].defaultModel,
    apiKeys,
    customPrompt: map.get('customPrompt') || '',
    scanPort: Number(map.get('scanPort')) || DEFAULT_SETTINGS.scanPort,
    preferredInterface: map.get('preferredInterface') || 'auto',
    autoProcessOnScan: map.get('autoProcessOnScan') === 'true',
    updateRepo: map.get('updateRepo') ?? DEFAULT_SETTINGS.updateRepo,
    updateGithubToken: map.get('updateGithubToken') ?? DEFAULT_SETTINGS.updateGithubToken,
    autoCheckUpdates: map.has('autoCheckUpdates')
      ? map.get('autoCheckUpdates') === 'true'
      : DEFAULT_SETTINGS.autoCheckUpdates,
  };
}

export function saveSettings(updates: Partial<AppSettings>): AppSettings {
  const current = getSettings();
  const next: AppSettings = {
    ...current,
    ...updates,
    apiKeys: {
      ...current.apiKeys,
      ...(updates.apiKeys || {}),
    },
  };

  const pairs: [string, string][] = [
    ['llmProvider', next.llmProvider],
    ['llmModel', next.llmModel],
    ['apiKeys', JSON.stringify(next.apiKeys)],
    ['customPrompt', next.customPrompt],
    ['scanPort', String(next.scanPort)],
    ['preferredInterface', next.preferredInterface],
    ['autoProcessOnScan', String(next.autoProcessOnScan)],
    ['updateRepo', next.updateRepo.trim()],
    ['updateGithubToken', next.updateGithubToken.trim()],
    ['autoCheckUpdates', String(next.autoCheckUpdates)],
  ];

  for (const [k, v] of pairs) {
    execute(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
      [k, v],
      { skipPersist: true }
    );
  }

  // Persist once at the end
  execute('SELECT 1');
  return next;
}
