import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  QrCode,
  RefreshCw,
  Smartphone,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react';
import type { Receipt, ScanServerStatus } from '@shared/types';

interface ScanModalProps {
  open: boolean;
  onClose: () => void;
  incomingReceipts: Receipt[];
  onOpenReceipt: (receipt: Receipt) => void;
  onProcessReceipt: (receipt: Receipt) => void;
}

export const ScanModal: React.FC<ScanModalProps> = ({
  open,
  onClose,
  incomingReceipts,
  onOpenReceipt,
  onProcessReceipt,
}) => {
  const [status, setStatus] = useState<ScanServerStatus | null>(null);
  const [useHttps, setUseHttps] = useState(true);
  const [showCertSetup, setShowCertSetup] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    window.turoDocs
      .startScanServer({ useHttps })
      .then((s) => {
        if (active) {
          setStatus(s);
          setUseHttps(s.protocol === 'https');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, useHttps]);

  useEffect(() => {
    for (const r of incomingReceipts) {
      if (!thumbs[r.id]) {
        window.turoDocs.getReceiptImageDataUrl(r.id).then((url) => {
          if (url) {
            setThumbs((prev) => ({ ...prev, [r.id]: url }));
          }
        });
      }
    }
  }, [incomingReceipts, thumbs]);

  if (!open) return null;

  const handleInterfaceChange = async (host: string) => {
    setLoading(true);
    try {
      const next = await window.turoDocs.startScanServer({ host, useHttps });
      setStatus(next);
    } finally {
      setLoading(false);
    }
  };

  const handleRotateToken = async () => {
    const next = await window.turoDocs.rotateScanToken();
    setStatus(next);
  };

  const activeUrl = showCertSetup && status?.setupUrl ? status.setupUrl : status?.url || '';
  const activeQr = showCertSetup && status?.setupQrDataUrl ? status.setupQrDataUrl : status?.qrDataUrl || '';

  const handleCopy = () => {
    if (!activeUrl) return;
    navigator.clipboard.writeText(activeUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <QrCode className="h-4 w-4 text-blue-700" />
            <div>
              <h2 className="text-[13px] font-semibold text-slate-900">Mobile Receipt Scanner</h2>
              <p className="text-[11px] text-slate-500">
                Scan QR on the same Wi-Fi network — photos are auto-cropped on your phone and sent here.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
          {/* Left: QR & Connection */}
          <div className="flex flex-col items-center rounded-md border border-slate-200 bg-slate-50/70 p-4">
            {/* Mode Switcher: Live Camera (HTTPS) vs Native Photo (HTTP) */}
            <div className="mb-3 flex w-full rounded-md border border-slate-200 bg-white p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => {
                  setUseHttps(true);
                  setShowCertSetup(false);
                }}
                className={`flex-1 rounded py-1 transition ${
                  useHttps && !showCertSetup ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Live Camera (HTTPS)
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseHttps(true);
                  setShowCertSetup(true);
                }}
                className={`flex-1 rounded py-1 transition ${
                  useHttps && showCertSetup ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                1-Time iPhone Trust
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseHttps(false);
                  setShowCertSetup(false);
                }}
                className={`flex-1 rounded py-1 transition ${
                  !useHttps ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Simple (HTTP)
              </button>
            </div>

            {loading || !activeQr ? (
              <div className="flex h-52 w-52 items-center justify-center rounded border border-slate-200 bg-white text-xs text-slate-400">
                Starting server...
              </div>
            ) : (
              <div className="rounded-md border border-slate-200 bg-white p-2.5 shadow-xs">
                <img src={activeQr} alt="QR code" className="h-52 w-52" />
              </div>
            )}

            <div className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
              {showCertSetup
                ? 'One-time iPhone certificate setup (HTTP)'
                : `Listening on port ${status?.port ?? '...'} (${status?.protocol.toUpperCase() ?? ''})`}
            </div>

            {status && (
              <div className="mt-3 w-full space-y-2">
                <div className="flex items-center gap-1.5">
                  <input
                    readOnly
                    value={activeUrl}
                    className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700"
                  />
                  <button
                    onClick={handleCopy}
                    title="Copy URL"
                    className="rounded border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="flex flex-1 items-center gap-1.5 rounded border border-slate-200 bg-white px-2 py-1">
                    <Wifi className="h-3.5 w-3.5 text-slate-400" />
                    <select
                      value={status.host}
                      onChange={(e) => handleInterfaceChange(e.target.value)}
                      className="w-full bg-transparent text-[11px] text-slate-700 focus:outline-none"
                    >
                      {status.addresses.map((addr) => (
                        <option key={`${addr.name}-${addr.address}`} value={addr.address}>
                          {addr.name} — {addr.address} {addr.recommended ? '(Wi-Fi)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    onClick={handleRotateToken}
                    className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <RefreshCw className="h-3 w-3" />
                    New QR
                  </button>
                </div>

                <ol className="space-y-1 rounded border border-slate-200/80 bg-white px-3 py-2 text-[11px] text-slate-500">
                  {showCertSetup ? (
                    <>
                      <li>1. Scan this HTTP QR on iPhone and tap <strong className="text-slate-700">Download Local Certificate</strong>.</li>
                      <li>2. iPhone <strong className="text-slate-700">Settings → Profile Downloaded → Install</strong>.</li>
                      <li>3. <strong className="text-slate-700">Settings → General → About → Certificate Trust Settings</strong> → enable <strong className="text-slate-700">Turo Docs Local CA</strong>.</li>
                    </>
                  ) : status.protocol === 'https' ? (
                    <>
                      <li>1. First time on iPhone? Use <strong className="text-amber-700">1-Time iPhone Trust</strong> tab above (takes 15s once).</li>
                      <li>2. Live camera opens in-app with real-time receipt segmentation &amp; auto-snap.</li>
                      <li>3. Tap <strong className="text-slate-700">Send &amp; Next</strong> for multi-page toll invoices.</li>
                    </>
                  ) : (
                    <>
                      <li>1. Point phone camera at QR code (no certificate needed).</li>
                      <li>2. Photograph invoice on a darker desk for auto-crop.</li>
                      <li>3. Tap <strong className="text-slate-700">Send &amp; Next</strong> for multi-page mail.</li>
                    </>
                  )}
                </ol>
              </div>
            )}
          </div>

          {/* Right: Live Incoming Feed */}
          <div className="flex flex-col rounded-md border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-3 py-2">
              <span className="text-xs font-semibold text-slate-800">
                Received ({incomingReceipts.length})
              </span>
              <span className="text-[11px] text-slate-400">Live inbox</span>
            </div>

            {incomingReceipts.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                <Smartphone className="mb-2 h-6 w-6 text-slate-300" />
                <p className="text-xs font-medium text-slate-600">Waiting for phone uploads</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Cropped scans appear here immediately.
                </p>
              </div>
            ) : (
              <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
                {incomingReceipts.map((r) => (
                  <div key={r.id} className="flex items-center gap-2.5 p-2.5 hover:bg-slate-50">
                    {thumbs[r.id] ? (
                      <img
                        src={thumbs[r.id]}
                        alt={r.file_name}
                        className="h-12 w-9 rounded border border-slate-200 object-cover"
                      />
                    ) : (
                      <div className="h-12 w-9 rounded bg-slate-100" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-900">#{r.id}</span>
                        <span className="truncate text-xs text-slate-600">{r.file_name}</span>
                      </div>
                      <span className="mt-0.5 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                        {r.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          onClose();
                          onProcessReceipt(r);
                        }}
                        className="flex items-center gap-1 rounded bg-blue-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-800"
                      >
                        <Sparkles className="h-3 w-3" />
                        Extract
                      </button>
                      <button
                        onClick={() => {
                          onClose();
                          onOpenReceipt(r);
                        }}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        Open
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
