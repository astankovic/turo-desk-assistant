/**
 * Self-contained light business Mobile Receipt Scanner (zero external CDN dependencies).
 *
 * Features:
 * - Clean light macOS/iOS business UI matching Turo Docs Desktop
 * - Live in-app camera (<video> via getUserMedia over local HTTPS) with real-time on-the-fly
 *   document segmentation overlay & temporally smoothed 4-corner tracking
 * - Optional Auto-Snap stability lock (auto-captures & warps when receipt is steady)
 * - Manual shutter, torch toggle, native 12MP camera & photo library fallback
 * - Instant perspective homography warp + Enhance / Original / B&W filters + corner fine-tuning with loupe
 * - Multi-page batch workflow ("Send & Scan Next")
 */
export function renderMobileScannerHtml(token: string): string {
  const safeToken = token.replace(/[^a-zA-Z0-9_-]/g, '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<title>Turo Docs — Scanner</title>
<style>
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  :root {
    --bg: #f5f6f8;
    --surface: #ffffff;
    --canvas: #e8ecf1;
    --border: #e2e8f0;
    --text: #0f172a;
    --muted: #64748b;
    --accent: #1d4ed8;
    --accent-hover: #1e40af;
    --green: #047857;
    --green-soft: #ecfdf5;
    --amber: #b45309;
    --danger: #be123c;
  }
  html, body {
    margin: 0; padding: 0; height: 100%; background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    overflow: hidden;
  }
  .app {
    display: flex; flex-direction: column; height: 100dvh; max-width: 560px; margin: 0 auto;
    background: var(--bg);
    padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom) 0;
  }
  header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 10px 14px; border-bottom: 1px solid var(--border); background: var(--surface);
    flex-shrink: 0;
  }
  .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 14px; letter-spacing: -0.01em; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: #10b981; }
  .header-right { display: flex; align-items: center; gap: 8px; }
  .badge {
    font-size: 11px; font-weight: 600; color: var(--accent); background: #eff6ff;
    border: 1px solid #bfdbfe; padding: 3px 8px; border-radius: 5px;
    font-variant-numeric: tabular-nums;
  }
  main { flex: 1; display: flex; flex-direction: column; overflow: hidden; position: relative; }

  /* Live Camera Screen */
  .view { display: none; flex-direction: column; height: 100%; }
  .view.active { display: flex; }

  .camera-stage {
    flex: 1; position: relative; background: #0f172a; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
  }
  #videoEl {
    width: 100%; height: 100%; object-fit: cover; display: block;
  }
  #liveOverlay {
    position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none;
  }
  .hud-top {
    position: absolute; top: 10px; left: 10px; right: 10px;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    pointer-events: none;
  }
  .status-chip {
    pointer-events: auto;
    display: inline-flex; align-items: center; gap: 6px;
    background: rgba(255, 255, 255, 0.94); color: var(--text);
    border: 1px solid rgba(15, 23, 42, 0.12);
    padding: 5px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.14);
    backdrop-filter: blur(8px);
  }
  .status-chip.locked {
    background: rgba(236, 253, 245, 0.96); color: var(--green); border-color: #a7f3d0;
  }
  .hud-btn {
    pointer-events: auto;
    background: rgba(255, 255, 255, 0.92); color: var(--text);
    border: 1px solid rgba(15, 23, 42, 0.12); border-radius: 6px;
    padding: 5px 9px; font-size: 11px; font-weight: 600; cursor: pointer;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.12);
  }
  .hud-btn.active { background: var(--accent); color: #fff; border-color: var(--accent); }

  .stability-track {
    position: absolute; bottom: 0; left: 0; right: 0; height: 4px;
    background: rgba(255, 255, 255, 0.2);
  }
  .stability-fill {
    height: 100%; width: 0%; background: #10b981; transition: width 0.08s linear;
  }

  .cam-bar {
    background: var(--surface); border-top: 1px solid var(--border);
    padding: 10px 14px 12px; display: flex; flex-direction: column; gap: 8px; flex-shrink: 0;
  }
  .cam-controls {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
  }
  .shutter-btn {
    width: 60px; height: 60px; border-radius: 50%; border: 3px solid var(--accent);
    background: #fff; padding: 4px; cursor: pointer; display: flex; align-items: center;
    justify-content: center; flex-shrink: 0;
  }
  .shutter-inner {
    width: 100%; height: 100%; border-radius: 50%; background: var(--accent);
    transition: transform 0.1s ease;
  }
  .shutter-btn:active .shutter-inner { transform: scale(0.9); }
  .mini-action {
    flex: 1; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--border);
    background: var(--surface); color: var(--text); font-size: 12px; font-weight: 600;
    cursor: pointer; text-align: center;
  }
  .mini-action:active { background: #f1f5f9; }

  /* Fallback / Home view (when camera permission denied or plain HTTP) */
  .fallback-wrap {
    flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: 20px; gap: 14px;
  }
  .card {
    width: 100%; background: var(--surface); border: 1px solid var(--border);
    border-radius: 8px; padding: 18px; text-align: center;
  }
  .card h1 { margin: 0; font-size: 16px; font-weight: 700; color: var(--text); }
  .card p { margin: 6px 0 0; font-size: 12.5px; color: var(--muted); line-height: 1.45; }
  .btn-primary {
    width: 100%; padding: 11px 14px; border-radius: 6px; border: none;
    background: var(--accent); color: #fff; font-size: 13.5px; font-weight: 600;
    cursor: pointer;
  }
  .btn-primary:active { background: var(--accent-hover); }
  .btn-secondary {
    width: 100%; padding: 10px 14px; border-radius: 6px; border: 1px solid var(--border);
    background: var(--surface); color: var(--text); font-size: 13px; font-weight: 600;
    cursor: pointer;
  }
  .btn-green {
    flex: 1; padding: 11px 14px; border-radius: 6px; border: none;
    background: var(--green); color: #fff; font-size: 13.5px; font-weight: 600;
    cursor: pointer;
  }
  .sent-strip {
    display: flex; gap: 6px; overflow-x: auto; padding-top: 2px;
  }
  .sent-thumb {
    width: 38px; height: 48px; border-radius: 4px; object-fit: cover;
    border: 1px solid #a7f3d0; flex-shrink: 0;
  }

  /* Corner Editor & Preview (macOS Preview neutral light canvas) */
  .canvas-stage {
    flex: 1; position: relative; background: var(--canvas); display: flex;
    align-items: center; justify-content: center; overflow: hidden; touch-action: none;
    padding: 10px;
  }
  #cropCanvas { max-width: 100%; max-height: 100%; display: block; touch-action: none; border-radius: 4px; box-shadow: 0 2px 10px rgba(15,23,42,.15); }
  #loupe {
    position: absolute; top: 10px; right: 10px; width: 104px; height: 104px;
    border-radius: 50%; border: 2.5px solid var(--accent); box-shadow: 0 4px 16px rgba(15,23,42,.28);
    display: none; pointer-events: none; background: #fff;
  }
  #previewImg {
    max-width: 100%; max-height: 100%; border-radius: 4px; border: 1px solid #cbd5e1;
    box-shadow: 0 4px 16px rgba(15, 23, 42, 0.12); background: #fff;
  }
  .controls {
    background: var(--surface); border-top: 1px solid var(--border);
    padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px; flex-shrink: 0;
  }
  .tool-row { display: flex; gap: 6px; }
  .tool-btn {
    flex: 1; padding: 7px 6px; border-radius: 5px; border: 1px solid var(--border);
    background: var(--surface); color: var(--muted); font-size: 11.5px; font-weight: 600; cursor: pointer;
  }
  .tool-btn.active { border-color: var(--accent); background: #eff6ff; color: var(--accent); }
  .action-row { display: flex; gap: 8px; }
  .btn-cancel {
    padding: 10px 14px; border-radius: 6px; border: 1px solid var(--border);
    background: var(--surface); color: var(--text); font-size: 13px; font-weight: 600; cursor: pointer;
  }

  .toast {
    position: fixed; top: 52px; left: 50%; transform: translateX(-50%);
    background: #0f172a; color: #fff; padding: 8px 14px; border-radius: 6px;
    font-size: 12.5px; font-weight: 600; box-shadow: 0 6px 20px rgba(15,23,42,.22);
    opacity: 0; pointer-events: none; transition: opacity .18s ease; z-index: 50; white-space: nowrap;
  }
  .toast.error { background: var(--danger); }
  .toast.show { opacity: 1; }

  .spinner-overlay {
    position: fixed; inset: 0; background: rgba(245, 246, 248, 0.84); display: none;
    align-items: center; justify-content: center; flex-direction: column; gap: 10px; z-index: 60;
    font-size: 13px; font-weight: 600; color: var(--text); backdrop-filter: blur(4px);
  }
  .spinner-overlay.active { display: flex; }
  .spinner {
    width: 28px; height: 28px; border: 2.5px solid #cbd5e1;
    border-top-color: var(--accent); border-radius: 50%; animation: spin .7s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="brand">
      <span class="dot"></span>
      <span>Turo Docs Scanner</span>
    </div>
    <div class="header-right">
      <span class="badge" id="sentCountBadge">0 sent</span>
    </div>
  </header>

  <main>
    <input id="cameraInput" type="file" accept="image/*" capture="environment" style="display:none" />
    <input id="galleryInput" type="file" accept="image/*" style="display:none" />

    <!-- 1. Live Camera Viewfinder with Real-Time Segmentation -->
    <section class="view" id="cameraView">
      <div class="camera-stage" id="cameraStage">
        <video id="videoEl" autoplay playsinline muted></video>
        <canvas id="liveOverlay"></canvas>
        <div class="hud-top">
          <div class="status-chip" id="liveStatusChip">Align receipt on darker surface</div>
          <div style="display:flex; gap:6px;">
            <button class="hud-btn active" id="btnAutoSnap">Auto: ON</button>
            <button class="hud-btn" id="btnTorch" style="display:none">Flash</button>
          </div>
        </div>
        <div class="stability-track"><div class="stability-fill" id="stabilityFill"></div></div>
      </div>

      <div class="cam-bar">
        <div class="cam-controls">
          <button class="mini-action" id="btnCamGallery">Photos</button>
          <button class="shutter-btn" id="btnShutter" aria-label="Capture receipt">
            <span class="shutter-inner"></span>
          </button>
          <button class="mini-action" id="btnNativeCam">12MP Cam</button>
        </div>
        <div class="sent-strip" id="sentStripCam"></div>
      </div>
    </section>

    <!-- 2. Fallback Home View (HTTP mode or if user denies live camera) -->
    <section class="view" id="fallbackView">
      <div class="fallback-wrap">
        <div class="card">
          <h1>Receipt Document Scanner</h1>
          <p id="fallbackMsg">Place the toll invoice on a dark desk or table. The receipt extent is detected and cropped before sending to your MacBook.</p>
          <div style="margin-top:14px; display:flex; flex-direction:column; gap:8px;">
            <button class="btn-primary" id="btnTryLive" style="display:none">Start Live Camera Scanner</button>
            <button class="btn-primary" id="btnFallbackCam">Take Receipt Photo</button>
            <button class="btn-secondary" id="btnFallbackGallery">Choose from Photo Library</button>
          </div>
        </div>
        <div class="sent-strip" id="sentStripFallback" style="width:100%;"></div>
      </div>
    </section>

    <!-- 3. Cropped Preview & Send Screen -->
    <section class="view" id="previewView">
      <div class="canvas-stage">
        <img id="previewImg" alt="Cropped receipt preview" />
      </div>
      <div class="controls">
        <div class="tool-row">
          <button class="tool-btn active" data-filter="enhance">Enhance</button>
          <button class="tool-btn" data-filter="color">Original</button>
          <button class="tool-btn" data-filter="bw">B&amp;W Crisp</button>
        </div>
        <div class="action-row">
          <button class="btn-cancel" id="btnRetake">Retake</button>
          <button class="btn-cancel" id="btnAdjustCorners">Corners</button>
          <button class="btn-green" id="btnSendNext">Send &amp; Next</button>
        </div>
        <button class="btn-secondary" id="btnSendDone" style="padding:8px;">Send &amp; Finish</button>
      </div>
    </section>

    <!-- 4. Manual 4-Corner Adjust Screen -->
    <section class="view" id="editorView">
      <div class="canvas-stage" id="editorStage">
        <canvas id="cropCanvas"></canvas>
        <canvas id="loupe" width="104" height="104"></canvas>
      </div>
      <div class="controls">
        <div class="tool-row">
          <button class="tool-btn" id="btnAuto">Auto Detect</button>
          <button class="tool-btn" id="btnFull">Full Frame</button>
          <button class="tool-btn" id="btnRotate">Rotate 90°</button>
        </div>
        <div class="action-row">
          <button class="btn-cancel" id="btnEditorBack">Cancel</button>
          <button class="btn-primary" id="btnApplyCorners" style="flex:1;">Apply Crop →</button>
        </div>
      </div>
    </section>
  </main>
</div>

<div class="toast" id="toast"></div>
<div class="spinner-overlay" id="spinner">
  <div class="spinner"></div>
  <div id="spinnerText">Processing...</div>
</div>

<script>
(() => {
  const TOKEN = "${safeToken}";
  const BATCH_ID = "batch-" + Date.now().toString(36);

  const cameraView = document.getElementById("cameraView");
  const fallbackView = document.getElementById("fallbackView");
  const previewView = document.getElementById("previewView");
  const editorView = document.getElementById("editorView");

  const videoEl = document.getElementById("videoEl");
  const liveOverlay = document.getElementById("liveOverlay");
  const liveCtx = liveOverlay.getContext("2d");
  const liveStatusChip = document.getElementById("liveStatusChip");
  const stabilityFill = document.getElementById("stabilityFill");
  const btnAutoSnap = document.getElementById("btnAutoSnap");
  const btnTorch = document.getElementById("btnTorch");

  const cameraInput = document.getElementById("cameraInput");
  const galleryInput = document.getElementById("galleryInput");
  const cropCanvas = document.getElementById("cropCanvas");
  const cropCtx = cropCanvas.getContext("2d");
  const loupe = document.getElementById("loupe");
  const loupeCtx = loupe.getContext("2d");
  const previewImg = document.getElementById("previewImg");
  const sentCountBadge = document.getElementById("sentCountBadge");
  const sentStripCam = document.getElementById("sentStripCam");
  const sentStripFallback = document.getElementById("sentStripFallback");
  const toastEl = document.getElementById("toast");
  const spinner = document.getElementById("spinner");
  const spinnerText = document.getElementById("spinnerText");

  const detectCanvas = document.createElement("canvas");
  const detectCtx = detectCanvas.getContext("2d", { willReadFrequently: true });

  let mediaStream = null;
  let videoTrack = null;
  let torchOn = false;
  let liveActive = false;
  let liveTimer = null;
  let autoSnapEnabled = true;

  let smoothedQuad = null;
  let stableFrames = 0;
  let missedFrames = 0;
  const STABLE_TARGET = 9;

  let sourceCanvas = null;
  let currentFileName = "receipt.jpg";
  let quad = [{x:0.05,y:0.05},{x:0.95,y:0.05},{x:0.95,y:0.95},{x:0.05,y:0.95}];
  let filterMode = "enhance";
  let croppedDataUrl = "";
  let sentCount = 0;
  let draggingIdx = -1;

  function showToast(msg, isError) {
    toastEl.textContent = msg;
    toastEl.className = "toast show" + (isError ? " error" : "");
    setTimeout(() => { toastEl.className = "toast"; }, 2400);
  }
  function showSpinner(text) {
    spinnerText.textContent = text || "Working...";
    spinner.classList.add("active");
  }
  function hideSpinner() { spinner.classList.remove("active"); }

  function showScreen(name) {
    [cameraView, fallbackView, previewView, editorView].forEach((el) => el.classList.remove("active"));
    if (name === "camera") cameraView.classList.add("active");
    if (name === "fallback") fallbackView.classList.add("active");
    if (name === "preview") previewView.classList.add("active");
    if (name === "editor") editorView.classList.add("active");
    liveActive = name === "camera" && Boolean(mediaStream);
    if (liveActive) {
      stableFrames = 0;
      stabilityFill.style.width = "0%";
      scheduleLiveLoop();
    } else if (liveTimer) {
      clearTimeout(liveTimer);
      liveTimer = null;
    }
  }

  // ---- Geometry & Document Edge Detection ----
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function quadArea(q) {
    let a = 0;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      a += q[i].x * q[j].y - q[j].x * q[i].y;
    }
    return Math.abs(a) / 2;
  }
  function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
  function convexHull(pts) {
    if (pts.length <= 3) return pts.slice();
    const s = pts.slice().sort((a, b) => a.x === b.x ? a.y - b.y : a.x - b.x);
    const lo = [], up = [];
    for (const p of s) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = s.length - 1; i >= 0; i--) {
      const p = s[i];
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    lo.pop(); up.pop();
    return lo.concat(up);
  }
  function orderQuad(pts) {
    const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
    const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
    const sorted = pts.slice(0, 4).sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    let tlIdx = 0, minSum = Infinity;
    for (let i = 0; i < 4; i++) {
      const sum = sorted[i].x + sorted[i].y;
      if (sum < minSum) { minSum = sum; tlIdx = i; }
    }
    return [sorted[tlIdx], sorted[(tlIdx + 1) % 4], sorted[(tlIdx + 2) % 4], sorted[(tlIdx + 3) % 4]];
  }
  function computeOtsu(gray) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
    const total = gray.length;
    let sumAll = 0;
    for (let i = 0; i < 256; i++) sumAll += i * hist[i];
    let sumBg = 0, wBg = 0, maxVar = -1, thr = 128;
    for (let t = 0; t < 256; t++) {
      wBg += hist[t];
      if (!wBg) continue;
      const wFg = total - wBg;
      if (!wFg) break;
      sumBg += t * hist[t];
      const mBg = sumBg / wBg;
      const mFg = (sumAll - sumBg) / wFg;
      const diff = mBg - mFg;
      const v = wBg * wFg * diff * diff;
      if (v > maxVar) { maxVar = v; thr = t; }
    }
    return thr;
  }

  function detectDocumentFromSource(src, maxDim) {
    const sw = src.videoWidth || src.width;
    const sh = src.videoHeight || src.height;
    if (!sw || !sh) return { detected: false, confidence: 0, quad: null };
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const w = Math.max(32, Math.round(sw * scale));
    const h = Math.max(32, Math.round(sh * scale));
    if (detectCanvas.width !== w || detectCanvas.height !== h) {
      detectCanvas.width = w; detectCanvas.height = h;
    }
    detectCtx.drawImage(src, 0, 0, w, h);
    const rgba = detectCtx.getImageData(0, 0, w, h).data;
    const n = w * h;
    const gray = new Uint8Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    }
    const blur = new Uint8Array(n);
    const boxBlur = (s, d) => {
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const i = row + x;
          d[i] = (s[i-w-1]+s[i-w]+s[i-w+1]+s[i-1]+s[i]+s[i+1]+s[i+w-1]+s[i+w]+s[i+w+1]) / 9;
        }
      }
    };
    boxBlur(gray, blur); boxBlur(blur, gray);

    const thr = Math.max(60, Math.min(212, Math.round(computeOtsu(gray) * 0.92)));
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) mask[i] = gray[i] >= thr ? 1 : 0;

    // Morphological closing to bridge dark invoice table banners
    const dil = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) {
      const r = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = r + x;
        if (mask[i] || mask[i-1] || mask[i+1] || mask[i-w] || mask[i+w]) dil[i] = 1;
      }
    }
    const closed = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) {
      const r = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = r + x;
        if (dil[i] && dil[i-1] && dil[i+1] && dil[i-w] && dil[i+w]) closed[i] = 1;
      }
    }

    const vis = new Uint8Array(n);
    const q = new Int32Array(n);
    let bestCount = 0, bestBoundary = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const st = y * w + x;
        if (!closed[st] || vis[st]) continue;
        let hd = 0, tl = 0;
        q[tl++] = st; vis[st] = 1;
        const bnd = [];
        while (hd < tl) {
          const cur = q[hd++];
          const cx = cur % w, cy = (cur - cx) / w;
          let edge = false;
          const ns = [cx>0?cur-1:-1, cx<w-1?cur+1:-1, cy>0?cur-w:-1, cy<h-1?cur+w:-1];
          for (const nb of ns) {
            if (nb === -1 || !closed[nb]) edge = true;
            else if (!vis[nb]) { vis[nb] = 1; q[tl++] = nb; }
          }
          if (edge) bnd.push({ x: cx, y: cy });
        }
        if (tl > bestCount) { bestCount = tl; bestBoundary = bnd; }
      }
    }

    const ratio = bestCount / n;
    if (ratio < 0.14 || ratio > 0.94 || bestBoundary.length < 16) {
      return { detected: false, confidence: 0, quad: null };
    }
    const hull = convexHull(bestBoundary);
    if (hull.length < 4) return { detected: false, confidence: 0, quad: null };

    let tl = hull[0], tr = hull[0], br = hull[0], bl = hull[0];
    for (const p of hull) {
      if (p.x + p.y < tl.x + tl.y) tl = p;
      if (p.x - p.y > tr.x - tr.y) tr = p;
      if (p.x + p.y > br.x + br.y) br = p;
      if (p.x - p.y < bl.x - bl.y) bl = p;
    }
    let best = orderQuad([tl, tr, br, bl]);
    let bestArea = quadArea(best);
    for (let it = 0; it < 2; it++) {
      let imp = false;
      for (let c = 0; c < 4; c++) {
        for (const cand of hull) {
          const trial = [best[0], best[1], best[2], best[3]];
          trial[c] = cand;
          const ord = orderQuad(trial);
          const ar = quadArea(ord);
          if (ar > bestArea + 1e-6) { bestArea = ar; best = ord; imp = true; }
        }
      }
      if (!imp) break;
    }
    const normQuad = best.map((p) => ({
      x: Math.max(0, Math.min(1, p.x / w)),
      y: Math.max(0, Math.min(1, p.y / h)),
    }));
    const qArea = quadArea(normQuad);
    const fillRatio = qArea > 0 ? Math.min(1, ratio / qArea) : 0;
    if (fillRatio < 0.62) return { detected: false, confidence: fillRatio, quad: null };
    return { detected: true, confidence: fillRatio, quad: normQuad };
  }

  function solveHomography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i], { x: u, y: v } = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u*x, -u*y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v*x, -v*y]); b.push(v);
    }
    const n = 8;
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
      [A[col], A[piv]] = [A[piv], A[col]];
      [b[col], b[piv]] = [b[piv], b[col]];
      const pv = A[col][col];
      for (let j = col; j < n; j++) A[col][j] /= pv;
      b[col] /= pv;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = A[r][col];
        for (let j = col; j < n; j++) A[r][j] -= f * A[col][j];
        b[r] -= f * b[col];
      }
    }
    return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
  }

  function warpReceipt(srcCanvas, normQuad, mode) {
    const sw = srcCanvas.width, sh = srcCanvas.height;
    const pq = normQuad.map((p) => ({ x: p.x * sw, y: p.y * sh }));
    const topW = dist(pq[0], pq[1]), botW = dist(pq[3], pq[2]);
    const leftH = dist(pq[0], pq[3]), rightH = dist(pq[1], pq[2]);
    let dw = Math.max(200, Math.round(Math.max(topW, botW)));
    let dh = Math.max(200, Math.round(Math.max(leftH, rightH)));
    const maxEdge = 2000;
    if (Math.max(dw, dh) > maxEdge) {
      const s = maxEdge / Math.max(dw, dh);
      dw = Math.round(dw * s);
      dh = Math.round(dh * s);
    }

    const srcImg = srcCanvas.getContext("2d").getImageData(0, 0, sw, sh).data;
    const outCanvas = document.createElement("canvas");
    outCanvas.width = dw; outCanvas.height = dh;
    const octx = outCanvas.getContext("2d");
    const dstImg = octx.createImageData(dw, dh);
    const dst = dstImg.data;
    const dstQuad = [{x:0,y:0},{x:dw-1,y:0},{x:dw-1,y:dh-1},{x:0,y:dh-1}];
    const H = solveHomography(dstQuad, pq);

    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        const denom = H[6] * x + H[7] * y + H[8];
        const sx = (H[0] * x + H[1] * y + H[2]) / denom;
        const sy = (H[3] * x + H[4] * y + H[5]) / denom;
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        const outIdx = (y * dw + x) * 4;
        if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) {
          dst[outIdx] = 255; dst[outIdx+1] = 255; dst[outIdx+2] = 255; dst[outIdx+3] = 255;
          continue;
        }
        const fx = sx - x0, fy = sy - y0;
        const i00 = (y0 * sw + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sw * 4;
        const i11 = i01 + 4;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        let r = srcImg[i00]*w00 + srcImg[i10]*w10 + srcImg[i01]*w01 + srcImg[i11]*w11;
        let g = srcImg[i00+1]*w00 + srcImg[i10+1]*w10 + srcImg[i01+1]*w01 + srcImg[i11+1]*w11;
        let b = srcImg[i00+2]*w00 + srcImg[i10+2]*w10 + srcImg[i01+2]*w01 + srcImg[i11+2]*w11;

        if (mode === "enhance") {
          r = Math.max(0, Math.min(255, (r - 128) * 1.24 + 140));
          g = Math.max(0, Math.min(255, (g - 128) * 1.24 + 140));
          b = Math.max(0, Math.min(255, (b - 128) * 1.24 + 140));
        } else if (mode === "bw") {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const v = Math.max(0, Math.min(255, (lum - 125) * 1.75 + 145));
          r = g = b = v;
        }
        dst[outIdx] = r; dst[outIdx+1] = g; dst[outIdx+2] = b; dst[outIdx+3] = 255;
      }
    }
    octx.putImageData(dstImg, 0, 0);
    return outCanvas.toDataURL("image/jpeg", 0.89);
  }

  // ---- Live Camera & On-The-Fly Segmentation Loop ----
  function mapVideoToOverlay(nx, ny, vw, vh, ow, oh) {
    // Account for object-fit: cover scaling on <video>
    const scale = Math.max(ow / vw, oh / vh);
    const dispW = vw * scale;
    const dispH = vh * scale;
    const offsetX = (ow - dispW) / 2;
    const offsetY = (oh - dispH) / 2;
    return { x: offsetX + nx * dispW, y: offsetY + ny * dispH };
  }

  function drawLiveOverlay(q, isLocked) {
    const rect = liveOverlay.getBoundingClientRect();
    const ow = Math.max(1, Math.round(rect.width));
    const oh = Math.max(1, Math.round(rect.height));
    if (liveOverlay.width !== ow || liveOverlay.height !== oh) {
      liveOverlay.width = ow; liveOverlay.height = oh;
    }
    liveCtx.clearRect(0, 0, ow, oh);
    if (!q || !videoEl.videoWidth) return;

    const pts = q.map((p) => mapVideoToOverlay(p.x, p.y, videoEl.videoWidth, videoEl.videoHeight, ow, oh));

    // Translucent segmentation fill
    liveCtx.fillStyle = isLocked ? "rgba(16, 185, 129, 0.18)" : "rgba(29, 78, 216, 0.16)";
    liveCtx.strokeStyle = isLocked ? "#10b981" : "#3b82f6";
    liveCtx.lineWidth = 3;
    liveCtx.beginPath();
    liveCtx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < 4; i++) liveCtx.lineTo(pts[i].x, pts[i].y);
    liveCtx.closePath();
    liveCtx.fill();
    liveCtx.stroke();

    // Corner markers
    for (const pt of pts) {
      liveCtx.beginPath();
      liveCtx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
      liveCtx.fillStyle = isLocked ? "#10b981" : "#2563eb";
      liveCtx.fill();
      liveCtx.lineWidth = 2;
      liveCtx.strokeStyle = "#ffffff";
      liveCtx.stroke();
    }
  }

  function scheduleLiveLoop() {
    if (!liveActive) return;
    liveTimer = setTimeout(() => {
      if (!liveActive) return;
      if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        const res = detectDocumentFromSource(videoEl, 220);
        if (res.detected && res.quad) {
          missedFrames = 0;
          if (!smoothedQuad) {
            smoothedQuad = res.quad;
            stableFrames = 1;
          } else {
            let maxMove = 0;
            for (let i = 0; i < 4; i++) {
              maxMove = Math.max(maxMove, dist(smoothedQuad[i], res.quad[i]));
            }
            const alpha = maxMove > 0.12 ? 0.55 : 0.35;
            smoothedQuad = smoothedQuad.map((p, i) => ({
              x: p.x + (res.quad[i].x - p.x) * alpha,
              y: p.y + (res.quad[i].y - p.y) * alpha,
            }));
            if (maxMove < 0.022) {
              stableFrames = Math.min(STABLE_TARGET, stableFrames + 1);
            } else {
              stableFrames = Math.max(0, stableFrames - 2);
            }
          }

          const locked = stableFrames >= 3;
          liveStatusChip.className = "status-chip" + (locked ? " locked" : "");
          liveStatusChip.textContent = autoSnapEnabled
            ? (locked ? "Locked — hold steady..." : "Receipt detected")
            : "Receipt detected — tap shutter";
          stabilityFill.style.width = autoSnapEnabled
            ? Math.round((stableFrames / STABLE_TARGET) * 100) + "%"
            : "0%";
          drawLiveOverlay(smoothedQuad, locked);

          if (autoSnapEnabled && stableFrames >= STABLE_TARGET) {
            captureFromLiveVideo();
            return;
          }
        } else {
          missedFrames++;
          stableFrames = 0;
          stabilityFill.style.width = "0%";
          if (missedFrames > 4) {
            smoothedQuad = null;
            liveCtx.clearRect(0, 0, liveOverlay.width, liveOverlay.height);
            liveStatusChip.className = "status-chip";
            liveStatusChip.textContent = "Align receipt on darker surface";
          }
        }
      }
      scheduleLiveLoop();
    }, 110);
  }

  function captureFromLiveVideo() {
    if (!videoEl.videoWidth) return;
    liveActive = false;
    if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }

    showSpinner("Cropping receipt...");
    setTimeout(() => {
      const c = document.createElement("canvas");
      c.width = videoEl.videoWidth;
      c.height = videoEl.videoHeight;
      c.getContext("2d").drawImage(videoEl, 0, 0, c.width, c.height);
      sourceCanvas = c;
      currentFileName = "scan-" + Date.now() + ".jpg";

      // Refine edge detection on captured frame, or keep live smoothedQuad
      const refined = detectDocumentFromSource(sourceCanvas, 340);
      quad = (refined.detected && refined.quad)
        ? refined.quad
        : (smoothedQuad || [{x:0.04,y:0.04},{x:0.96,y:0.04},{x:0.96,y:0.96},{x:0.04,y:0.96}]);

      renderCroppedPreview();
      hideSpinner();
      showScreen("preview");
    }, 20);
  }

  function renderCroppedPreview() {
    if (!sourceCanvas) return;
    croppedDataUrl = warpReceipt(sourceCanvas, orderQuad(quad), filterMode);
    previewImg.src = croppedDataUrl;
  }

  async function startLiveCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      document.getElementById("fallbackMsg").textContent =
        "Live camera requires HTTPS mode in Turo Docs on your MacBook. You can still use the native camera button below — auto-crop works identically.";
      showScreen("fallback");
      return;
    }
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 2560 },
          height: { ideal: 1920 },
        },
        audio: false,
      });
      videoEl.srcObject = mediaStream;
      await videoEl.play();
      videoTrack = mediaStream.getVideoTracks()[0] || null;
      if (videoTrack && typeof videoTrack.getCapabilities === "function") {
        const caps = videoTrack.getCapabilities();
        if (caps && caps.torch) {
          btnTorch.style.display = "inline-block";
        }
      }
      showScreen("camera");
    } catch (err) {
      document.getElementById("btnTryLive").style.display = "block";
      document.getElementById("fallbackMsg").textContent =
        "Camera permission needed for live segmentation (" + (err.message || "blocked") + "). Tap below to retry or use native camera.";
      showScreen("fallback");
    }
  }

  // ---- Interactive Corner Editor ----
  function drawEditor() {
    if (!sourceCanvas) return;
    const stage = document.getElementById("editorStage");
    const rect = stage.getBoundingClientRect();
    const scale = Math.min((rect.width - 16) / sourceCanvas.width, (rect.height - 16) / sourceCanvas.height);
    const cw = Math.max(100, Math.round(sourceCanvas.width * scale));
    const ch = Math.max(100, Math.round(sourceCanvas.height * scale));
    if (cropCanvas.width !== cw || cropCanvas.height !== ch) {
      cropCanvas.width = cw; cropCanvas.height = ch;
    }
    cropCtx.clearRect(0, 0, cw, ch);
    cropCtx.drawImage(sourceCanvas, 0, 0, cw, ch);

    cropCtx.save();
    cropCtx.fillStyle = "rgba(15, 23, 42, 0.45)";
    cropCtx.beginPath();
    cropCtx.rect(0, 0, cw, ch);
    cropCtx.moveTo(quad[0].x * cw, quad[0].y * ch);
    cropCtx.lineTo(quad[3].x * cw, quad[3].y * ch);
    cropCtx.lineTo(quad[2].x * cw, quad[2].y * ch);
    cropCtx.lineTo(quad[1].x * cw, quad[1].y * ch);
    cropCtx.closePath();
    cropCtx.fill("evenodd");
    cropCtx.restore();

    cropCtx.strokeStyle = "#1d4ed8";
    cropCtx.lineWidth = 2.5;
    cropCtx.beginPath();
    cropCtx.moveTo(quad[0].x * cw, quad[0].y * ch);
    for (let i = 1; i < 4; i++) cropCtx.lineTo(quad[i].x * cw, quad[i].y * ch);
    cropCtx.closePath();
    cropCtx.stroke();

    for (let i = 0; i < 4; i++) {
      const px = quad[i].x * cw, py = quad[i].y * ch;
      cropCtx.beginPath();
      cropCtx.arc(px, py, draggingIdx === i ? 15 : 12, 0, Math.PI * 2);
      cropCtx.fillStyle = draggingIdx === i ? "#047857" : "#1d4ed8";
      cropCtx.fill();
      cropCtx.lineWidth = 2.5;
      cropCtx.strokeStyle = "#ffffff";
      cropCtx.stroke();
    }
  }

  function updateLoupe(nx, ny) {
    if (!sourceCanvas) return;
    loupe.style.display = "block";
    loupe.style.right = nx > 0.55 && ny < 0.35 ? "auto" : "10px";
    loupe.style.left = nx > 0.55 && ny < 0.35 ? "10px" : "auto";
    const sx = nx * sourceCanvas.width, sy = ny * sourceCanvas.height;
    const z = Math.min(sourceCanvas.width, sourceCanvas.height) * 0.14;
    loupeCtx.clearRect(0, 0, 104, 104);
    loupeCtx.drawImage(sourceCanvas, sx - z / 2, sy - z / 2, z, z, 0, 0, 104, 104);
    loupeCtx.strokeStyle = "#1d4ed8";
    loupeCtx.lineWidth = 1.5;
    loupeCtx.beginPath();
    loupeCtx.moveTo(52, 34); loupeCtx.lineTo(52, 70);
    loupeCtx.moveTo(34, 52); loupeCtx.lineTo(70, 52);
    loupeCtx.stroke();
  }

  function getPointerNorm(e) {
    const rect = cropCanvas.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: Math.max(0, Math.min(1, (cx - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (cy - rect.top) / rect.height)),
    };
  }
  function onDown(e) {
    if (!sourceCanvas) return;
    const p = getPointerNorm(e);
    let best = -1, bestD = 0.11;
    for (let i = 0; i < 4; i++) {
      const d = Math.hypot(quad[i].x - p.x, quad[i].y - p.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best !== -1) { e.preventDefault(); draggingIdx = best; updateLoupe(quad[best].x, quad[best].y); drawEditor(); }
  }
  function onMove(e) {
    if (draggingIdx === -1) return;
    e.preventDefault();
    const p = getPointerNorm(e);
    quad[draggingIdx] = p;
    updateLoupe(p.x, p.y);
    drawEditor();
  }
  function onUp() {
    if (draggingIdx !== -1) { draggingIdx = -1; loupe.style.display = "none"; drawEditor(); }
  }

  cropCanvas.addEventListener("touchstart", onDown, { passive: false });
  cropCanvas.addEventListener("touchmove", onMove, { passive: false });
  cropCanvas.addEventListener("touchend", onUp);
  cropCanvas.addEventListener("mousedown", onDown);
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);

  // ---- File Upload Fallback Handler ----
  function handleFile(file) {
    if (!file) return;
    currentFileName = file.name || ("scan-" + Date.now() + ".jpg");
    showSpinner("Segmenting receipt...");
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 2200;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        sourceCanvas = c;
        const res = detectDocumentFromSource(sourceCanvas, 340);
        quad = (res.detected && res.quad)
          ? res.quad
          : [{x:0.04,y:0.04},{x:0.96,y:0.04},{x:0.96,y:0.96},{x:0.04,y:0.96}];
        renderCroppedPreview();
        hideSpinner();
        showScreen("preview");
      };
      img.onerror = () => { hideSpinner(); showToast("Failed to read photo", true); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  async function uploadCropped(scanNext) {
    if (!croppedDataUrl) return;
    showSpinner("Sending to MacBook...");
    try {
      const resp = await fetch("/api/upload?token=" + encodeURIComponent(TOKEN), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl: croppedDataUrl,
          fileName: currentFileName,
          batchId: BATCH_ID,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) throw new Error(json.error || "Upload failed");

      sentCount++;
      sentCountBadge.textContent = sentCount + " sent";
      [sentStripCam, sentStripFallback].forEach((strip) => {
        const img = document.createElement("img");
        img.src = croppedDataUrl;
        img.className = "sent-thumb";
        strip.prepend(img);
      });

      hideSpinner();
      showToast("Sent Receipt #" + json.receiptId + " to MacBook");

      if (mediaStream) {
        showScreen("camera");
      } else {
        showScreen("fallback");
        if (scanNext) {
          setTimeout(() => { cameraInput.value = ""; cameraInput.click(); }, 300);
        }
      }
    } catch (err) {
      hideSpinner();
      showToast("Error: " + err.message, true);
    }
  }

  // ---- Controls Wiring ----
  btnAutoSnap.onclick = () => {
    autoSnapEnabled = !autoSnapEnabled;
    btnAutoSnap.textContent = autoSnapEnabled ? "Auto: ON" : "Auto: OFF";
    btnAutoSnap.classList.toggle("active", autoSnapEnabled);
    stabilityFill.style.width = "0%";
  };
  btnTorch.onclick = async () => {
    if (!videoTrack) return;
    torchOn = !torchOn;
    try {
      await videoTrack.applyConstraints({ advanced: [{ torch: torchOn }] });
      btnTorch.classList.toggle("active", torchOn);
    } catch {}
  };
  document.getElementById("btnShutter").onclick = captureFromLiveVideo;
  document.getElementById("btnCamGallery").onclick = () => { galleryInput.value = ""; galleryInput.click(); };
  document.getElementById("btnNativeCam").onclick = () => { cameraInput.value = ""; cameraInput.click(); };
  document.getElementById("btnFallbackCam").onclick = () => { cameraInput.value = ""; cameraInput.click(); };
  document.getElementById("btnFallbackGallery").onclick = () => { galleryInput.value = ""; galleryInput.click(); };
  document.getElementById("btnTryLive").onclick = startLiveCamera;
  cameraInput.onchange = (e) => handleFile(e.target.files[0]);
  galleryInput.onchange = (e) => handleFile(e.target.files[0]);

  document.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.onclick = () => {
      filterMode = btn.dataset.filter;
      document.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      showSpinner("Updating filter...");
      setTimeout(() => { renderCroppedPreview(); hideSpinner(); }, 20);
    };
  });

  document.getElementById("btnRetake").onclick = () => showScreen(mediaStream ? "camera" : "fallback");
  document.getElementById("btnAdjustCorners").onclick = () => {
    showScreen("editor");
    requestAnimationFrame(drawEditor);
  };
  document.getElementById("btnEditorBack").onclick = () => showScreen("preview");
  document.getElementById("btnApplyCorners").onclick = () => {
    showSpinner("Applying crop...");
    setTimeout(() => {
      renderCroppedPreview();
      hideSpinner();
      showScreen("preview");
    }, 20);
  };

  document.getElementById("btnAuto").onclick = () => {
    if (!sourceCanvas) return;
    const res = detectDocumentFromSource(sourceCanvas, 340);
    quad = (res.detected && res.quad)
      ? res.quad
      : [{x:0.04,y:0.04},{x:0.96,y:0.04},{x:0.96,y:0.96},{x:0.04,y:0.96}];
    drawEditor();
  };
  document.getElementById("btnFull").onclick = () => {
    quad = [{x:0.01,y:0.01},{x:0.99,y:0.01},{x:0.99,y:0.99},{x:0.01,y:0.99}];
    drawEditor();
  };
  document.getElementById("btnRotate").onclick = () => {
    if (!sourceCanvas) return;
    const rot = document.createElement("canvas");
    rot.width = sourceCanvas.height; rot.height = sourceCanvas.width;
    const rctx = rot.getContext("2d");
    rctx.translate(rot.width / 2, rot.height / 2);
    rctx.rotate(Math.PI / 2);
    rctx.drawImage(sourceCanvas, -sourceCanvas.width / 2, -sourceCanvas.height / 2);
    sourceCanvas = rot;
    const res = detectDocumentFromSource(sourceCanvas, 340);
    quad = (res.detected && res.quad)
      ? res.quad
      : [{x:0.04,y:0.04},{x:0.96,y:0.04},{x:0.96,y:0.96},{x:0.04,y:0.96}];
    drawEditor();
  };

  document.getElementById("btnSendNext").onclick = () => uploadCropped(true);
  document.getElementById("btnSendDone").onclick = () => uploadCropped(false);

  // Start live camera automatically if secure context (HTTPS), else fallback cleanly
  startLiveCamera();
})();
</script>
</body>
</html>`;
}
