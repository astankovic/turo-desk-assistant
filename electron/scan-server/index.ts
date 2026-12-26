import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import QRCode from 'qrcode';
import type { NetworkAddress, Receipt, ScanServerStatus } from '../../shared/types';
import { getDBContext } from '../db/index';
import { createReceiptFromBuffer } from '../services/receipts';
import { ensureLocalTlsCert } from './certs';
import { renderMobileScannerHtml } from './mobile-html';

export function getLanAddresses(): NetworkAddress[] {
  const ifaces = networkInterfaces();
  const list: NetworkAddress[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        list.push({
          name,
          address: entry.address,
          recommended: name === 'en0' || name === 'en1',
        });
      }
    }
  }

  list.sort((a, b) => Number(b.recommended) - Number(a.recommended) || a.name.localeCompare(b.name));

  if (list.length === 0) {
    list.push({ name: 'localhost', address: '127.0.0.1', recommended: true });
  }
  return list;
}

export class LocalScanServer {
  private server: HttpServer | HttpsServer | null = null;
  private setupServer: HttpServer | null = null;
  private setupPort = 47822;
  private caCertPem: Buffer | null = null;
  private protocol: 'https' | 'http' = 'https';
  private httpsAvailable = false;
  private port = 47821;
  private host = '127.0.0.1';
  private token = randomBytes(12).toString('base64url');
  private receivedCount = 0;
  private onReceiptCallback: ((receipt: Receipt) => void) | null = null;

  setOnReceipt(cb: (receipt: Receipt) => void): void {
    this.onReceiptCallback = cb;
  }

  async start(
    options: { host?: string; port?: number; useHttps?: boolean } = {}
  ): Promise<ScanServerStatus> {
    const addresses = getLanAddresses();
    const chosenHost =
      options.host && options.host !== 'auto'
        ? options.host
        : addresses[0]?.address || '127.0.0.1';
    const desiredPort = options.port !== undefined ? options.port : this.port;
    const wantHttps = options.useHttps !== undefined ? options.useHttps : true;

    let tlsBundle = null;
    if (wantHttps) {
      try {
        const dbCtx = getDBContext();
        const certDir = dbCtx.inMemory ? '/tmp/turo-docs-certs' : join(dirname(dbCtx.dbPath), 'certs');
        tlsBundle = ensureLocalTlsCert(certDir, chosenHost);
      } catch {
        tlsBundle = null;
      }
    }

    this.httpsAvailable = Boolean(tlsBundle) || this.httpsAvailable;
    const nextProtocol: 'https' | 'http' = wantHttps && tlsBundle ? 'https' : 'http';

    if (
      this.server &&
      this.port === desiredPort &&
      this.protocol === nextProtocol &&
      this.host === chosenHost
    ) {
      return this.getStatus();
    }

    if (this.server) {
      await this.stop();
    }

    this.host = chosenHost;
    this.port = desiredPort;
    this.protocol = nextProtocol;
    this.caCertPem = tlsBundle?.caCert ?? null;

    const handler = (req: IncomingMessage, res: ServerResponse) => {
      void this.handleRequest(req, res);
    };

    this.server =
      nextProtocol === 'https' && tlsBundle
        ? createHttpsServer(
            {
              key: tlsBundle.key,
              cert: tlsBundle.caCert
                ? Buffer.concat([tlsBundle.cert, Buffer.from('\n'), tlsBundle.caCert])
                : tlsBundle.cert,
            },
            handler
          )
        : createHttpServer(handler);

    await new Promise<void>((resolve, reject) => {
      const srv = this.server!;
      srv.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          srv.listen(0, '0.0.0.0', () => {
            const addr = srv.address();
            if (addr && typeof addr === 'object') {
              this.port = addr.port;
            }
            resolve();
          });
        } else {
          reject(err);
        }
      });
      srv.listen(this.port, '0.0.0.0', () => {
        const addr = srv.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
        }
        resolve();
      });
    });

    // When running in HTTPS mode, start a companion HTTP setup server on port+1
    // so iOS Safari can download & trust the local Root CA profile in 1 tap.
    if (this.protocol === 'https' && this.caCertPem) {
      await this.startSetupServer(this.port + 1);
    }

    return this.getStatus();
  }

  private async startSetupServer(desiredPort: number): Promise<void> {
    this.setupPort = desiredPort;
    this.setupServer = createHttpServer((req, res) => {
      const reqUrl = new URL(req.url || '/', `http://localhost:${this.setupPort}`);
      if (reqUrl.pathname === '/turo-docs-ca.cer' && this.caCertPem) {
        const pemStr = this.caCertPem.toString('utf-8');
        const b64 = pemStr
          .replace(/-----BEGIN CERTIFICATE-----/g, '')
          .replace(/-----END CERTIFICATE-----/g, '')
          .replace(/\s+/g, '');
        const der = Buffer.from(b64, 'base64');
        res.writeHead(200, {
          'Content-Type': 'application/x-x509-ca-cert',
          'Content-Disposition': 'attachment; filename="Turo-Docs-Local-CA.cer"',
          'Content-Length': der.length,
        });
        res.end(der);
        return;
      }

      const scannerUrl = `https://${this.host}:${this.port}/scan?token=${this.token}`;
      const httpFallbackUrl = `http://${this.host}:${this.port}/scan?token=${this.token}`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Turo Docs — iPhone Live Camera Setup</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; background: #f5f6f8; color: #0f172a; padding: 18px; }
  .card { max-width: 440px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px; }
  h1 { margin: 0 0 6px; font-size: 16px; }
  p { margin: 0 0 14px; font-size: 12.5px; color: #64748b; line-height: 1.45; }
  .step { display: flex; gap: 10px; padding: 10px 0; border-top: 1px solid #f1f5f9; font-size: 12.5px; line-height: 1.45; }
  .num { width: 22px; height: 22px; border-radius: 50%; background: #eff6ff; color: #1d4ed8; font-weight: 700; font-size: 12px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .btn { display: block; width: 100%; text-align: center; text-decoration: none; padding: 11px 14px; border-radius: 7px; font-weight: 600; font-size: 13.5px; margin-top: 10px; }
  .btn-blue { background: #1d4ed8; color: #fff; }
  .btn-green { background: #047857; color: #fff; }
  .note { font-size: 11px; color: #94a3b8; margin-top: 10px; text-align: center; }
</style>
</head>
<body>
  <div class="card">
    <h1>One-Time iPhone Setup for Live Camera</h1>
    <p>iOS Safari requires trusting your MacBook's local certificate once to unlock live in-browser camera segmentation on local Wi-Fi.</p>
    <a class="btn btn-blue" href="/turo-docs-ca.cer">1. Download Local Certificate</a>
    <div class="step"><div class="num">2</div><div>Tap <strong>Allow</strong>, then open iPhone <strong>Settings → Profile Downloaded → Install</strong>.</div></div>
    <div class="step"><div class="num">3</div><div>Open <strong>Settings → General → About → Certificate Trust Settings</strong> and toggle ON <strong>Turo Docs Local CA</strong>.</div></div>
    <a class="btn btn-green" href="${scannerUrl}">4. Open Live Camera Scanner →</a>
    <p class="note">Private &amp; offline: traffic stays 100% on your local Wi-Fi.</p>
  </div>
</body>
</html>`);
    });

    await new Promise<void>((resolve) => {
      const s = this.setupServer!;
      s.once('error', () => {
        s.listen(0, '0.0.0.0', () => {
          const addr = s.address();
          if (addr && typeof addr === 'object') this.setupPort = addr.port;
          resolve();
        });
      });
      s.listen(this.setupPort, '0.0.0.0', () => {
        const addr = s.address();
        if (addr && typeof addr === 'object') this.setupPort = addr.port;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (this.setupServer) {
      const s = this.setupServer;
      this.setupServer = null;
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  async rotateToken(): Promise<ScanServerStatus> {
    this.token = randomBytes(12).toString('base64url');
    return this.getStatus();
  }

  async getStatus(): Promise<ScanServerStatus> {
    const addresses = getLanAddresses();
    const url = `${this.protocol}://${this.host}:${this.port}/scan?token=${this.token}`;
    const setupUrl =
      this.protocol === 'https' && this.setupServer
        ? `http://${this.host}:${this.setupPort}/setup`
        : '';

    const qrDataUrl = this.server
      ? await QRCode.toDataURL(url, {
          width: 320,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        })
      : '';

    const setupQrDataUrl = setupUrl
      ? await QRCode.toDataURL(setupUrl, {
          width: 320,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        })
      : '';

    return {
      running: Boolean(this.server),
      protocol: this.protocol,
      httpsAvailable: this.httpsAvailable || this.protocol === 'https',
      port: this.port,
      host: this.host,
      url,
      qrDataUrl,
      setupUrl,
      setupQrDataUrl,
      token: this.token,
      addresses,
      receivedCount: this.receivedCount,
    };
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const reqUrl = new URL(req.url || '/', `${this.protocol}://localhost:${this.port}`);
      const tokenParam = reqUrl.searchParams.get('token') || '';

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (reqUrl.pathname === '/api/ping') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, app: 'Turo Docs', protocol: this.protocol }));
        return;
      }

      if (tokenParam !== this.token) {
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<!doctype html><html><body style="font-family:-apple-system,sans-serif;background:#F5F6F8;color:#0f172a;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px;">
            <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:24px;max-width:340px;">
              <h2 style="margin:0 0 8px;font-size:16px;">Session Expired</h2>
              <p style="margin:0;color:#64748b;font-size:13px;">Please scan the current QR code shown in Turo Docs on your MacBook.</p>
            </div>
          </body></html>`
        );
        return;
      }

      if (req.method === 'GET' && (reqUrl.pathname === '/' || reqUrl.pathname === '/scan')) {
        const html = renderMobileScannerHtml(this.token);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/upload') {
        const bodyStr = await this.readBody(req, 25 * 1024 * 1024);
        const parsed = JSON.parse(bodyStr) as {
          imageDataUrl?: string;
          originalDataUrl?: string;
          fileName?: string;
          batchId?: string;
        };

        if (!parsed.imageDataUrl || !parsed.imageDataUrl.startsWith('data:image/')) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Missing valid imageDataUrl' }));
          return;
        }

        const imageBuffer = dataUrlToBuffer(parsed.imageDataUrl);
        const originalBuffer =
          parsed.originalDataUrl && parsed.originalDataUrl.startsWith('data:image/')
            ? dataUrlToBuffer(parsed.originalDataUrl)
            : undefined;

        const receipt = createReceiptFromBuffer({
          imageBuffer,
          originalBuffer,
          fileName: parsed.fileName || `scan-${Date.now()}.jpg`,
          source: 'phone_scan',
          batchId: parsed.batchId || null,
        });

        this.receivedCount++;
        if (this.onReceiptCallback) {
          this.onReceiptCallback(receipt);
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, receiptId: receipt.id }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Not found' }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: message }));
    }
  }

  private readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error('Image payload too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
      req.on('error', reject);
    });
  }
}

export function dataUrlToBuffer(dataUrl: string): Buffer {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) throw new Error('Invalid data URL');
  return Buffer.from(dataUrl.slice(comma + 1), 'base64');
}
