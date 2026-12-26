import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  CalendarRange,
  Car as CarIcon,
  Globe,
  LayoutDashboard,
  Loader2,
  MessageSquarePlus,
  QrCode,
  Receipt as ReceiptIcon,
  RefreshCw,
  Route,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import type { Car, DashboardStats, Receipt, Toll, Trip, UpdateStatus } from '@shared/types';
import { ScanModal } from './components/ScanModal';
import { ReceiptReviewModal } from './components/ReceiptReviewModal';
import { FeedbackModal } from './components/FeedbackModal';
import { DashboardPage } from './pages/DashboardPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { TollsPage } from './pages/TollsPage';
import { CarsPage } from './pages/CarsPage';
import { TripsPage } from './pages/TripsPage';
import { TuroBrowserPage } from './pages/TuroBrowserPage';
import { SettingsPage } from './pages/SettingsPage';

type NavTab = 'dashboard' | 'receipts' | 'tolls' | 'trips' | 'cars' | 'turo-browser' | 'settings';

const TAB_META: Record<NavTab, { title: string; subtitle: string }> = {
  dashboard: { title: 'Overview', subtitle: 'Toll documentation & reimbursement status' },
  receipts: { title: 'Receipts', subtitle: 'Scanned invoices & LLM extraction queue' },
  tolls: { title: 'Tolls Ledger', subtitle: 'Itemized toll charges & trip assignments' },
  trips: { title: 'Trips', subtitle: 'Turo bookings, toll totals & PDF statements' },
  cars: { title: 'Vehicles', subtitle: 'Fleet plates & SunPass / E-Pass transponders' },
  'turo-browser': { title: 'Turo Browser', subtitle: 'Sign in & sync trips and vehicles directly' },
  settings: { title: 'Settings', subtitle: 'Vision API providers, scan server & local data' },
};

export default function App() {
  const [tab, setTab] = useState<NavTab>('dashboard');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [tolls, setTolls] = useState<Toll[]>([]);
  const [cars, setCars] = useState<Car[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);

  const [scanOpen, setScanOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [incomingScans, setIncomingScans] = useState<Receipt[]>([]);
  const [activeReceipt, setActiveReceipt] = useState<Receipt | null>(null);
  const [autoRunLLM, setAutoRunLLM] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3500);
  }, []);

  const refreshAll = useCallback(async () => {
    const [s, r, t, c, tr] = await Promise.all([
      window.turoDocs.getDashboardStats(),
      window.turoDocs.listReceipts('all'),
      window.turoDocs.listTolls(),
      window.turoDocs.listCars(),
      window.turoDocs.listTrips(),
    ]);
    setStats(s);
    setReceipts(r);
    setTolls(t);
    setCars(c);
    setTrips(tr);
  }, []);

  useEffect(() => {
    void refreshAll();
    window.turoDocs.getUpdateStatus().then(setUpdateStatus);
  }, [refreshAll]);

  useEffect(() => {
    const unsubUpdate = window.turoDocs.onUpdateStatus((next) => {
      setUpdateStatus(next);
      if (next.status === 'available' || next.status === 'downloaded') {
        setBannerDismissed(false);
      }
    });
    const unsubFeedback = window.turoDocs.onOpenFeedback(() => {
      setFeedbackOpen(true);
    });
    return () => {
      unsubUpdate();
      unsubFeedback();
    };
  }, []);

  useEffect(() => {
    const unsub = window.turoDocs.onReceiptScanned((receipt) => {
      setIncomingScans((prev) => {
        const exists = prev.some((x) => x.id === receipt.id);
        return exists
          ? prev.map((x) => (x.id === receipt.id ? receipt : x))
          : [receipt, ...prev];
      });
      void refreshAll();
      notify(`Received receipt #${receipt.id} from phone`);
    });
    return unsub;
  }, [refreshAll, notify]);

  const openReceipt = (receipt: Receipt, autoRun = false) => {
    setAutoRunLLM(autoRun);
    setActiveReceipt(receipt);
  };

  const handleUploadReceipts = async () => {
    const added = await window.turoDocs.uploadReceiptFiles();
    if (added.length > 0) {
      await refreshAll();
      notify(`Imported ${added.length} receipt image(s)`);
      setTab('receipts');
    }
  };

  const handleImportTollsCsv = async () => {
    const res = await window.turoDocs.importTollsCsv();
    if (res.imported > 0 || res.skipped > 0) {
      await refreshAll();
      notify(res.message);
      setTab('tolls');
    }
  };

  const handleImportTuroHtml = async () => {
    const res = await window.turoDocs.importTuroHtml();
    if (res.imported > 0 || res.skipped > 0) {
      await refreshAll();
      notify(res.message);
      setTab('trips');
    }
  };

  const pendingBadge = (stats?.pendingReceipts ?? 0) + (stats?.extractedReceipts ?? 0);

  const navGroups: {
    label: string;
    items: {
      id: NavTab;
      label: string;
      icon: React.FC<{ className?: string }>;
      badge?: number;
    }[];
  }[] = [
    {
      label: 'Operations',
      items: [
        { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
        { id: 'receipts', label: 'Receipts', icon: ReceiptIcon, badge: pendingBadge || undefined },
        { id: 'tolls', label: 'Tolls Ledger', icon: Route, badge: stats?.unmappedTollCount || undefined },
      ],
    },
    {
      label: 'Fleet & Turo',
      items: [
        { id: 'trips', label: 'Trips', icon: CalendarRange },
        { id: 'cars', label: 'Vehicles', icon: CarIcon },
        { id: 'turo-browser', label: 'Turo Browser', icon: Globe },
      ],
    },
    {
      label: 'System',
      items: [{ id: 'settings', label: 'Settings', icon: Settings }],
    },
  ];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F5F6F8] text-slate-900">
      {/* Compact macOS Native Light Sidebar */}
      <aside className="flex w-52 shrink-0 flex-col border-r border-slate-200/90 bg-[#EFEFF2]">
        {/* Traffic light drag spacer */}
        <div className="app-drag flex h-10 items-center justify-end px-3.5 pt-1">
          <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Turo Docs
          </span>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-2">
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setTab(item.id)}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[12.5px] font-medium transition ${
                        active
                          ? 'border border-slate-200/90 bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                          : 'border border-transparent text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Icon
                          className={`h-3.5 w-3.5 ${
                            active ? 'text-blue-700' : 'text-slate-400'
                          }`}
                        />
                        {item.label}
                      </span>
                      {item.badge !== undefined && (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                            active
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-slate-200/90 text-slate-600'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Compact Status Footer */}
        <div className="border-t border-slate-200/90 bg-slate-100/80 px-3 py-2.5 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Logged Tolls</span>
            <span className="font-mono font-semibold tabular-nums text-slate-800">
              ${(stats?.totalTollAmount ?? 0).toFixed(2)}
            </span>
          </div>
          <div className="mt-0.5 flex items-center justify-between text-slate-500">
            <span>Fleet / Trips</span>
            <span className="font-mono tabular-nums text-slate-700">
              {stats?.carCount ?? 0} / {stats?.tripCount ?? 0}
            </span>
          </div>
          <button
            onClick={() => setFeedbackOpen(true)}
            className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          >
            <MessageSquarePlus className="h-3 w-3 text-slate-400" />
            Report Bug / Idea
          </button>
          {updateStatus && (
            <div className="mt-1 flex items-center justify-between border-t border-slate-200/80 pt-1 text-[10.5px] text-slate-400">
              <span>v{updateStatus.currentVersion}</span>
              <button
                onClick={() => setTab('settings')}
                className="font-medium text-blue-700 hover:underline"
              >
                {updateStatus.status === 'available' || updateStatus.status === 'downloaded'
                  ? `Update v${updateStatus.latestVersion}`
                  : 'Updates'}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Unified Top Bar (macOS Toolbar style) */}
        <header className="app-drag flex h-11 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[14px] font-semibold tracking-tight text-slate-900">
              {TAB_META[tab].title}
            </h1>
            <span className="hidden text-[11.5px] text-slate-400 sm:inline">
              {TAB_META[tab].subtitle}
            </span>
          </div>

          <div className="app-no-drag flex items-center gap-2">
            <button
              onClick={handleUploadReceipts}
              className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5 text-slate-500" />
              Import Photos
            </button>
            <button
              onClick={() => setScanOpen(true)}
              className="flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1 text-[12px] font-medium text-white shadow-xs hover:bg-blue-800"
            >
              <QrCode className="h-3.5 w-3.5" />
              Scan Receipts
            </button>
          </div>
        </header>

        {/* Compact Enterprise Update Notification Bar */}
        {!bannerDismissed &&
          updateStatus &&
          (updateStatus.status === 'available' ||
            updateStatus.status === 'downloading' ||
            updateStatus.status === 'downloaded' ||
            updateStatus.status === 'installing') && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50 px-5 py-1.5 text-xs text-blue-900">
              <div className="flex items-center gap-2">
                {updateStatus.status === 'downloading' || updateStatus.status === 'installing' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
                ) : (
                  <ArrowDownCircle className="h-3.5 w-3.5 text-blue-700" />
                )}
                <span className="font-medium">
                  {updateStatus.status === 'available' &&
                    `Update v${updateStatus.latestVersion} is available`}
                  {updateStatus.status === 'downloading' &&
                    `Downloading v${updateStatus.latestVersion}... ${updateStatus.progressPercent ?? 0}%`}
                  {updateStatus.status === 'downloaded' &&
                    `v${updateStatus.latestVersion} downloaded and ready to install`}
                  {updateStatus.status === 'installing' && 'Installing update & restarting...'}
                </span>
                {updateStatus.status === 'downloading' && (
                  <div className="h-1.5 w-28 overflow-hidden rounded-full bg-blue-200">
                    <div
                      className="h-full bg-blue-700 transition-all"
                      style={{ width: `${updateStatus.progressPercent ?? 0}%` }}
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {updateStatus.status === 'available' && (
                  <button
                    onClick={() => {
                      void window.turoDocs.downloadUpdate();
                    }}
                    className="rounded bg-blue-700 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-blue-800"
                  >
                    Download Update
                  </button>
                )}
                {updateStatus.status === 'downloaded' && (
                  <button
                    onClick={async () => {
                      try {
                        const res = await window.turoDocs.installUpdate();
                        notify(res.message);
                      } catch (err) {
                        notify(err instanceof Error ? err.message : String(err), 'error');
                      }
                    }}
                    className="flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-800"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {updateStatus.canInPlaceInstall ? 'Install & Restart' : 'Open Installer'}
                  </button>
                )}
                <button
                  onClick={() => setTab('settings')}
                  className="rounded border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-medium text-blue-800 hover:bg-blue-100"
                >
                  Details
                </button>
                <button
                  onClick={() => setBannerDismissed(true)}
                  className="rounded p-0.5 text-blue-500 hover:bg-blue-100 hover:text-blue-900"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

        <main
          className={`min-h-0 flex-1 ${
            tab === 'turo-browser' ? 'overflow-hidden p-3' : 'overflow-y-auto p-4'
          }`}
        >
          {tab === 'dashboard' && (
            <DashboardPage
              stats={stats}
              onOpenScanModal={() => setScanOpen(true)}
              onNavigate={(next) => setTab(next as NavTab)}
              onOpenReceipt={(r) => openReceipt(r, false)}
              onUploadReceipts={handleUploadReceipts}
              onImportTollsCsv={handleImportTollsCsv}
              onImportTuroHtml={handleImportTuroHtml}
            />
          )}

          {tab === 'receipts' && (
            <ReceiptsPage
              receipts={receipts}
              onRefresh={refreshAll}
              onOpenScanModal={() => setScanOpen(true)}
              onOpenReceipt={openReceipt}
              onNotify={notify}
            />
          )}

          {tab === 'tolls' && (
            <TollsPage
              tolls={tolls}
              cars={cars}
              trips={trips}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}

          {tab === 'trips' && (
            <TripsPage
              trips={trips}
              cars={cars}
              onRefresh={refreshAll}
              onOpenTuroBrowser={() => setTab('turo-browser')}
              onNotify={notify}
            />
          )}

          {tab === 'cars' && (
            <CarsPage cars={cars} onRefresh={refreshAll} onNotify={notify} />
          )}

          {tab === 'turo-browser' && (
            <TuroBrowserPage onSynced={refreshAll} onNotify={notify} />
          )}

          {tab === 'settings' && <SettingsPage onNotify={notify} />}
        </main>
      </div>

      {/* Scan Receipts QR Modal */}
      <ScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        incomingReceipts={incomingScans}
        onOpenReceipt={(r) => openReceipt(r, false)}
        onProcessReceipt={(r) => openReceipt(r, true)}
      />

      {/* Side-by-side Receipt Zoom / LLM Extract / Edit Modal */}
      <ReceiptReviewModal
        receipt={activeReceipt}
        autoRunLLM={autoRunLLM}
        onClose={() => {
          setActiveReceipt(null);
          setAutoRunLLM(false);
        }}
        onUpdated={(msg) => {
          void refreshAll();
          if (msg) notify(msg);
        }}
      />

      {/* Bug Report / Feature Request Modal */}
      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        onNotify={notify}
      />

      {/* Crisp Light Business Toast */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 rounded-md border px-3.5 py-2 text-xs font-medium shadow-md ${
            toast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-slate-200 bg-slate-900 text-white'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
