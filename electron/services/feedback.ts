import { existsSync, readFileSync } from 'node:fs';
import { release } from 'node:os';
import { join } from 'node:path';
import type { DiagnosticsSummary, FeedbackSubmission } from '../../shared/types';
import { getDashboardStats } from './dashboard';
import { getSettings } from './settings';
import { readBakedUpdateRepo } from './updater';

/**
 * Redacts potential API keys, tokens, or home directory usernames from diagnostic log lines.
 */
export function sanitizeLogText(raw: string): string {
  return raw
    .replace(/(sk-[a-zA-Z0-9_-]{10,}|xai-[a-zA-Z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,}|gh[opsu]_[A-Za-z0-9_]{15,}|github_pat_[A-Za-z0-9_]{15,})/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\/Users\/[^/\s]+/g, '/Users/[USER]');
}

export function collectDiagnostics(options: {
  appVersion: string;
  isPackaged: boolean;
  dataDir: string;
}): DiagnosticsSummary {
  const settings = getSettings();
  const stats = getDashboardStats();

  let recentLogs = '';
  const logPath = join(options.dataDir, 'app.log');
  if (existsSync(logPath)) {
    try {
      const lines = readFileSync(logPath, 'utf-8')
        .split('\n')
        .filter(Boolean)
        .slice(-25);
      recentLogs = sanitizeLogText(lines.join('\n'));
    } catch {
      recentLogs = '';
    }
  }

  return {
    appVersion: options.appVersion,
    electronVersion: process.versions.electron || 'unknown',
    osPlatform: process.platform,
    osRelease: release(),
    arch: process.arch,
    isPackaged: options.isPackaged,
    llmProvider: settings.llmProvider,
    llmModel: settings.llmModel,
    counts: {
      receipts: stats.totalReceipts,
      tolls: stats.totalTolls,
      cars: stats.carCount,
      trips: stats.tripCount,
    },
    recentLogs,
  };
}

export function formatFeedbackMarkdown(
  submission: FeedbackSubmission,
  diag: DiagnosticsSummary
): string {
  const sections: string[] = [];

  if (submission.kind === 'bug') {
    sections.push('### What happened\n' + (submission.description.trim() || '_No description provided._'));
    if (submission.steps?.trim()) {
      sections.push('### Steps to reproduce\n' + submission.steps.trim());
    }
  } else {
    sections.push('### Feature Request / Idea\n' + (submission.description.trim() || '_No description provided._'));
    if (submission.steps?.trim()) {
      sections.push('### Use case / Expected workflow\n' + submission.steps.trim());
    }
  }

  if (submission.includeDiagnostics) {
    const envLines = [
      `- **App Version:** v${diag.appVersion} (${diag.isPackaged ? 'packaged' : 'dev'})`,
      `- **OS:** ${diag.osPlatform} ${diag.osRelease} (${diag.arch})`,
      `- **Electron:** ${diag.electronVersion}`,
      `- **LLM Config:** ${diag.llmProvider} / \`${diag.llmModel}\``,
      `- **DB Counts:** ${diag.counts.receipts} receipts, ${diag.counts.tolls} tolls, ${diag.counts.cars} cars, ${diag.counts.trips} trips`,
    ];
    sections.push('### Environment (sanitized — no API keys or personal data)\n' + envLines.join('\n'));

    if (diag.recentLogs) {
      sections.push(
        '<details>\n<summary>Recent App Logs</summary>\n\n```\n' +
          diag.recentLogs.slice(-2000) +
          '\n```\n</details>'
      );
    }
  }

  return sections.join('\n\n');
}

export function buildGitHubIssueUrl(
  submission: FeedbackSubmission,
  diag: DiagnosticsSummary
): string {
  const settings = getSettings();
  const repo = (settings.updateRepo || readBakedUpdateRepo() || 'astankovic/turo-desk-assistant').trim();
  const prefix = submission.kind === 'bug' ? '[Bug] ' : '[Feature] ';
  const title = submission.title.trim().startsWith('[')
    ? submission.title.trim()
    : `${prefix}${submission.title.trim() || (submission.kind === 'bug' ? 'Issue report' : 'Feature request')}`;

  const body = formatFeedbackMarkdown(submission, diag);
  const label = submission.kind === 'bug' ? 'bug' : 'enhancement';

  const params = new URLSearchParams({
    title,
    labels: label,
    body,
  });

  // Guard against overly long URLs (GitHub supports ~8KB)
  const baseUrl = `https://github.com/${repo}/issues/new`;
  const full = `${baseUrl}?${params.toString()}`;
  if (full.length <= 7500) return full;

  const trimmedParams = new URLSearchParams({
    title,
    labels: label,
    body: body.slice(0, 4000) + '\n\n_(Diagnostics truncated for URL length)_',
  });
  return `${baseUrl}?${trimmedParams.toString()}`;
}
