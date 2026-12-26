import React, { useEffect, useState } from 'react';
import {
  Bug,
  Check,
  Copy,
  ExternalLink,
  Lightbulb,
  MessageSquarePlus,
  X,
} from 'lucide-react';
import type { DiagnosticsSummary, FeedbackKind } from '@shared/types';

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const FeedbackModal: React.FC<FeedbackModalProps> = ({ open, onClose, onNotify }) => {
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState('');
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [diag, setDiag] = useState<DiagnosticsSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    window.turoDocs.getDiagnostics().then(setDiag);
  }, [open]);

  if (!open) return null;

  const buildPayload = () => ({
    kind,
    title: title.trim(),
    description: description.trim(),
    steps: steps.trim(),
    includeDiagnostics,
  });

  const handleOpenGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onNotify('Please enter a short summary title', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await window.turoDocs.openFeedbackIssue(buildPayload());
      onNotify('Opened pre-filled GitHub Issue in your browser');
      setTitle('');
      setDescription('');
      setSteps('');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyReport = async () => {
    const markdown = await window.turoDocs.formatFeedbackReport(buildPayload());
    const header = `${kind === 'bug' ? '[Bug]' : '[Feature]'} ${title.trim() || 'Feedback'}\n\n`;
    await navigator.clipboard.writeText(header + markdown);
    setCopied(true);
    onNotify('Copied report + sanitized diagnostics to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
      <form
        onSubmit={handleOpenGitHub}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="h-4 w-4 text-blue-700" />
            <div>
              <h2 className="text-[13px] font-semibold text-slate-900">
                Report a Bug or Request a Feature
              </h2>
              <p className="text-[11px] text-slate-500">
                Submit directly to GitHub Issues or copy a formatted report to send via chat/email.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3 overflow-y-auto p-4">
          {/* Type Switcher */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setKind('bug')}
              className={`flex items-center justify-center gap-1.5 rounded-md border py-2 text-xs font-medium transition ${
                kind === 'bug'
                  ? 'border-rose-300 bg-rose-50 text-rose-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Bug className="h-3.5 w-3.5" />
              Bug Report
            </button>
            <button
              type="button"
              onClick={() => setKind('feature')}
              className={`flex items-center justify-center gap-1.5 rounded-md border py-2 text-xs font-medium transition ${
                kind === 'feature'
                  ? 'border-blue-300 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" />
              Feature Request
            </button>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Short Summary *
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === 'bug'
                  ? 'e.g. SunPass toll amount misread on folded invoice'
                  : 'e.g. Export monthly summary to Excel'
              }
              className="h-8 w-full rounded border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              {kind === 'bug' ? 'What happened?' : 'Describe the feature or improvement'}
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                kind === 'bug'
                  ? 'Describe what went wrong and what you expected to happen...'
                  : 'Explain what problem this solves and how you would use it...'
              }
              className="w-full rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              {kind === 'bug' ? 'Steps to reproduce (optional)' : 'Expected workflow (optional)'}
            </label>
            <textarea
              rows={2}
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              placeholder={
                kind === 'bug'
                  ? '1. Open Scan Receipts\n2. Click Extract...'
                  : 'Optional details or examples...'
              }
              className="w-full rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {/* Diagnostics Toggle + Preview */}
          <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={includeDiagnostics}
                onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              Attach sanitized diagnostics (app version, macOS, recent error logs)
            </label>
            <p className="mt-1 pl-5 text-[10.5px] text-slate-500">
              API keys, passwords, and personal file usernames are automatically redacted.
            </p>
            {includeDiagnostics && diag && (
              <div className="mt-2 ml-5 rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[10.5px] text-slate-500">
                v{diag.appVersion} • {diag.osPlatform} {diag.osRelease} ({diag.arch}) •{' '}
                {diag.llmProvider}/{diag.llmModel} • {diag.counts.receipts} receipts /{' '}
                {diag.counts.tolls} tolls
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <button
            type="button"
            onClick={handleCopyReport}
            className="flex items-center gap-1.5 rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-slate-500" />
            )}
            {copied ? 'Copied!' : 'Copy Report'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-1.5 rounded bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open on GitHub
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
