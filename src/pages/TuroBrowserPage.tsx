import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Car,
  CheckCircle2,
  Database,
  Eye,
  Globe,
  Loader2,
  LogOut,
  RotateCw,
  X,
} from 'lucide-react';
import type { TuroSyncPreview, TuroSyncResult } from '@shared/types';

interface TuroBrowserPageProps {
  onSynced: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface ElectronWebviewElement extends HTMLElement {
  src: string;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  loadURL: (url: string) => void;
  getURL: () => string;
  executeJavaScript: <T = unknown>(code: string) => Promise<T>;
}

const BOOKMARKS = [
  { label: 'Trips History', url: 'https://turo.com/us/en/trips/history' },
  { label: 'Booked Trips', url: 'https://turo.com/us/en/trips/booked' },
  { label: 'Vehicles', url: 'https://turo.com/us/en/vehicles' },
  { label: 'Host Home', url: 'https://turo.com/us/en/host' },
];

export const TuroBrowserPage: React.FC<TuroBrowserPageProps> = ({ onSynced, onNotify }) => {
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const [urlInput, setUrlInput] = useState(BOOKMARKS[0].url);
  const [currentUrl, setCurrentUrl] = useState(BOOKMARKS[0].url);
  const [isLoading, setIsLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [preview, setPreview] = useState<TuroSyncPreview | null>(null);
  const [lastResult, setLastResult] = useState<TuroSyncResult | null>(null);

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv) return;

    const onStart = () => setIsLoading(true);
    const onStop = () => {
      setIsLoading(false);
      try {
        const u = wv.getURL();
        if (u) {
          setCurrentUrl(u);
          setUrlInput(u);
        }
      } catch {
        // ignore
      }
    };
    const onNav = (e: Event) => {
      const ev = e as CustomEvent & { url?: string };
      if (ev.url) {
        setCurrentUrl(ev.url);
        setUrlInput(ev.url);
      }
    };

    wv.addEventListener('did-start-loading', onStart);
    wv.addEventListener('did-stop-loading', onStop);
    wv.addEventListener('did-navigate', onNav);
    wv.addEventListener('did-navigate-in-page', onNav);

    return () => {
      wv.removeEventListener('did-start-loading', onStart);
      wv.removeEventListener('did-stop-loading', onStop);
      wv.removeEventListener('did-navigate', onNav);
      wv.removeEventListener('did-navigate-in-page', onNav);
    };
  }, []);

  const navigateTo = (url: string) => {
    let target = url.trim();
    if (!target) return;
    if (!/^https?:\/\//i.test(target)) target = `https://${target}`;
    setUrlInput(target);
    webviewRef.current?.loadURL(target);
  };

  const captureCurrentPage = async () => {
    const wv = webviewRef.current;
    if (!wv) throw new Error('Browser view not ready');
    return wv.executeJavaScript<{ url: string; html: string; text: string }>(`
      (() => ({
        url: window.location.href,
        html: document.documentElement.outerHTML,
        text: document.body ? document.body.innerText : ''
      }))()
    `);
  };

  const handlePreview = async () => {
    setScanning(true);
    setLastResult(null);
    try {
      const page = await captureCurrentPage();
      const res = await window.turoDocs.previewTuroPage(page);
      setPreview(res);
      if (res.trips.length === 0 && res.cars.length === 0) {
        onNotify(
          'No trips or vehicles detected on this page. Open Turo Trips History or Vehicles first.',
          'error'
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const page = await captureCurrentPage();
      const res = await window.turoDocs.syncTuroPage(page);
      setLastResult(res);
      setPreview(null);
      await onSynced();
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleLoadMore = async () => {
    const wv = webviewRef.current;
    if (!wv) return;
    setScrolling(true);
    try {
      await wv.executeJavaScript(`
        (async () => {
          window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
          await new Promise((r) => setTimeout(r, 500));
          const buttons = Array.from(document.querySelectorAll('button'));
          const loadMore = buttons.find((b) => /load more|show more|see more/i.test(b.innerText || ''));
          if (loadMore) loadMore.click();
        })()
      `);
    } finally {
      setTimeout(() => setScrolling(false), 600);
    }
  };

  const handleClearSession = async () => {
    if (!window.confirm('Sign out of Turo and clear saved cookies in this browser?')) return;
    await window.turoDocs.clearTuroSession();
    webviewRef.current?.reload();
    onNotify('Cleared Turo browser session');
  };

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Slim Native Browser Toolbar */}
      <div className="flex flex-col gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => webviewRef.current?.goBack()}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title="Back"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => webviewRef.current?.goForward()}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title="Forward"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => webviewRef.current?.reload()}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title="Reload"
          >
            <RotateCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin text-blue-700' : ''}`} />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              navigateTo(urlInput);
            }}
            className="flex h-7 min-w-[200px] flex-1 items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 focus-within:border-blue-600 focus-within:bg-white"
          >
            <Globe className="h-3.5 w-3.5 text-slate-400" />
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              className="w-full bg-transparent font-mono text-[11.5px] text-slate-700 focus:outline-none"
            />
          </form>

          <button
            onClick={handleLoadMore}
            disabled={scrolling}
            title="Scroll down & click Load More"
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {scrolling ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <ArrowDownToLine className="h-3 w-3 text-slate-500" />
            )}
            Load More
          </button>
          <button
            onClick={handlePreview}
            disabled={scanning || syncing}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {scanning ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
            Preview
          </button>
          <button
            onClick={handleSyncNow}
            disabled={syncing || scanning}
            className="flex items-center gap-1 rounded bg-emerald-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {syncing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Database className="h-3 w-3" />
            )}
            Sync Page to DB
          </button>
          <button
            onClick={handleClearSession}
            title="Clear Turo cookies / sign out"
            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Bookmarks Row */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {BOOKMARKS.map((bm) => (
              <button
                key={bm.url}
                onClick={() => navigateTo(bm.url)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                  currentUrl.startsWith(bm.url)
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {bm.label}
              </button>
            ))}
          </div>
          {lastResult && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{lastResult.message}</span>
            </div>
          )}
        </div>
      </div>

      {/* Browser Viewport + Optional Preview Drawer */}
      <div className="flex min-h-0 flex-1 gap-2 overflow-hidden">
        <div className="relative flex-1 overflow-hidden rounded-md border border-slate-200 bg-white">
          <webview
            ref={webviewRef as React.RefObject<never>}
            src={BOOKMARKS[0].url}
            partition="persist:turo"
            allowpopups={true as unknown as undefined}
            style={{ width: '100%', height: '100%', display: 'flex' }}
          />
        </div>

        {preview && (
          <div className="flex w-72 shrink-0 flex-col overflow-hidden rounded-md border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2">
              <h3 className="text-xs font-semibold text-slate-800">Detected on Page</h3>
              <button onClick={() => setPreview(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
              <div>
                <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                  <Car className="h-3.5 w-3.5 text-blue-700" />
                  Vehicles ({preview.cars.length})
                </div>
                {preview.cars.length === 0 ? (
                  <p className="text-[11px] text-slate-400">None detected</p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded border border-slate-200">
                    {preview.cars.map((c) => (
                      <div key={c.license_plate} className="flex items-center justify-between px-2 py-1.5">
                        <span className="truncate text-[11px] font-medium text-slate-800">
                          {c.name}
                        </span>
                        <span className="ml-2 font-mono text-[10.5px] font-semibold text-blue-700">
                          {c.license_plate}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-700">
                  Trips ({preview.trips.length})
                </div>
                {preview.trips.length === 0 ? (
                  <p className="text-[11px] text-slate-400">None detected</p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded border border-slate-200">
                    {preview.trips.map((t, i) => (
                      <div key={t.turo_trip_id || i} className="px-2 py-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-slate-800">{t.guest_name}</span>
                          <span className="font-mono text-[10px] text-slate-400">
                            #{t.turo_trip_id}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-500">
                          {t.car_name} {t.license_plate ? `• ${t.license_plate}` : ''}
                        </div>
                        <div className="font-mono text-[10.5px] text-emerald-700">
                          {t.start_date} → {t.end_date}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="border-t border-slate-200 bg-slate-50 p-2.5">
              <button
                onClick={handleSyncNow}
                disabled={syncing}
                className="w-full rounded bg-emerald-700 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
              >
                Import {preview.trips.length} Trip(s) &amp; {preview.cars.length} Car(s)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
