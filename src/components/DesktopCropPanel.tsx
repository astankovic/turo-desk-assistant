import React, { useEffect, useRef, useState } from 'react';
import { Check, Maximize2, Sparkles, X } from 'lucide-react';
import {
  computeWarpedDimensions,
  detectDocumentQuad,
  orderQuadClockwise,
  solveHomography,
  type Quad,
} from '@shared/doc-crop';

interface DesktopCropPanelProps {
  imageDataUrl: string;
  onApply: (croppedDataUrl: string) => Promise<void>;
  onCancel: () => void;
}

type FilterMode = 'enhance' | 'color' | 'bw';

export const DesktopCropPanel: React.FC<DesktopCropPanelProps> = ({
  imageDataUrl,
  onApply,
  onCancel,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [quad, setQuad] = useState<Quad>([
    { x: 0.05, y: 0.05 },
    { x: 0.95, y: 0.05 },
    { x: 0.95, y: 0.95 },
    { x: 0.05, y: 0.95 },
  ]);
  const [filterMode, setFilterMode] = useState<FilterMode>('enhance');
  const [draggingIdx, setDraggingIdx] = useState<number>(-1);
  const [confidence, setConfidence] = useState<number>(0);
  const [applying, setApplying] = useState(false);

  const runAutoDetect = (srcCanvas: HTMLCanvasElement) => {
    const maxDim = 360;
    const scale = Math.min(1, maxDim / Math.max(srcCanvas.width, srcCanvas.height));
    const w = Math.max(32, Math.round(srcCanvas.width * scale));
    const h = Math.max(32, Math.round(srcCanvas.height * scale));
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext('2d')!;
    tctx.drawImage(srcCanvas, 0, 0, w, h);
    const rgba = tctx.getImageData(0, 0, w, h).data;
    const res = detectDocumentQuad(rgba, w, h);
    setQuad(res.quad);
    setConfidence(res.confidence);
  };

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const maxEdge = 2200;
      const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      sourceCanvasRef.current = c;
      runAutoDetect(c);
    };
    img.src = imageDataUrl;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageDataUrl]);

  useEffect(() => {
    const src = sourceCanvasRef.current;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!src || !canvas || !stage) return;

    const rect = stage.getBoundingClientRect();
    const scale = Math.min(
      Math.max(100, rect.width - 20) / src.width,
      Math.max(100, rect.height - 20) / src.height
    );
    const cw = Math.max(120, Math.round(src.width * scale));
    const ch = Math.max(120, Math.round(src.height * scale));
    canvas.width = cw;
    canvas.height = ch;

    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(src, 0, 0, cw, ch);

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.beginPath();
    ctx.rect(0, 0, cw, ch);
    ctx.moveTo(quad[0].x * cw, quad[0].y * ch);
    ctx.lineTo(quad[3].x * cw, quad[3].y * ch);
    ctx.lineTo(quad[2].x * cw, quad[2].y * ch);
    ctx.lineTo(quad[1].x * cw, quad[1].y * ch);
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.restore();

    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(quad[0].x * cw, quad[0].y * ch);
    for (let i = 1; i < 4; i++) ctx.lineTo(quad[i].x * cw, quad[i].y * ch);
    ctx.closePath();
    ctx.stroke();

    for (let i = 0; i < 4; i++) {
      const px = quad[i].x * cw;
      const py = quad[i].y * ch;
      ctx.beginPath();
      ctx.arc(px, py, draggingIdx === i ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = draggingIdx === i ? '#059669' : '#1d4ed8';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }, [quad, draggingIdx, confidence]);

  const getNormPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = getNormPos(e);
    let best = -1;
    let bestD = 0.08;
    for (let i = 0; i < 4; i++) {
      const d = Math.hypot(quad[i].x - p.x, quad[i].y - p.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best !== -1) setDraggingIdx(best);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (draggingIdx === -1) return;
    const p = getNormPos(e);
    setQuad((prev) => {
      const next: Quad = [prev[0], prev[1], prev[2], prev[3]];
      next[draggingIdx] = p;
      return next;
    });
  };

  const handleMouseUp = () => setDraggingIdx(-1);

  const handleApplyCrop = async () => {
    const src = sourceCanvasRef.current;
    if (!src) return;
    setApplying(true);
    try {
      const sw = src.width;
      const sh = src.height;
      const ordered = orderQuadClockwise(quad);
      const pq: Quad = [
        { x: ordered[0].x * sw, y: ordered[0].y * sh },
        { x: ordered[1].x * sw, y: ordered[1].y * sh },
        { x: ordered[2].x * sw, y: ordered[2].y * sh },
        { x: ordered[3].x * sw, y: ordered[3].y * sh },
      ];

      const { width: dw, height: dh } = computeWarpedDimensions(pq, 2000);
      const dstQuad: Quad = [
        { x: 0, y: 0 },
        { x: dw - 1, y: 0 },
        { x: dw - 1, y: dh - 1 },
        { x: 0, y: dh - 1 },
      ];
      const H = solveHomography(dstQuad, pq);

      const srcData = src.getContext('2d')!.getImageData(0, 0, sw, sh).data;
      const outCanvas = document.createElement('canvas');
      outCanvas.width = dw;
      outCanvas.height = dh;
      const octx = outCanvas.getContext('2d')!;
      const dstImg = octx.createImageData(dw, dh);
      const dst = dstImg.data;

      for (let y = 0; y < dh; y++) {
        for (let x = 0; x < dw; x++) {
          const denom = H[6] * x + H[7] * y + H[8];
          const sx = (H[0] * x + H[1] * y + H[2]) / denom;
          const sy = (H[3] * x + H[4] * y + H[5]) / denom;
          const x0 = Math.floor(sx);
          const y0 = Math.floor(sy);
          const outIdx = (y * dw + x) * 4;

          if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) {
            dst[outIdx] = 255;
            dst[outIdx + 1] = 255;
            dst[outIdx + 2] = 255;
            dst[outIdx + 3] = 255;
            continue;
          }

          const fx = sx - x0;
          const fy = sy - y0;
          const i00 = (y0 * sw + x0) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + sw * 4;
          const i11 = i01 + 4;
          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;

          let r = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
          let g =
            srcData[i00 + 1] * w00 +
            srcData[i10 + 1] * w10 +
            srcData[i01 + 1] * w01 +
            srcData[i11 + 1] * w11;
          let b =
            srcData[i00 + 2] * w00 +
            srcData[i10 + 2] * w10 +
            srcData[i01 + 2] * w01 +
            srcData[i11 + 2] * w11;

          if (filterMode === 'enhance') {
            r = Math.max(0, Math.min(255, (r - 128) * 1.24 + 140));
            g = Math.max(0, Math.min(255, (g - 128) * 1.24 + 140));
            b = Math.max(0, Math.min(255, (b - 128) * 1.24 + 140));
          } else if (filterMode === 'bw') {
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const v = Math.max(0, Math.min(255, (lum - 125) * 1.75 + 145));
            r = g = b = v;
          }

          dst[outIdx] = r;
          dst[outIdx + 1] = g;
          dst[outIdx + 2] = b;
          dst[outIdx + 3] = 255;
        }
      }

      octx.putImageData(dstImg, 0, 0);
      const dataUrl = outCanvas.toDataURL('image/jpeg', 0.9);
      await onApply(dataUrl);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#E8ECF1]">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px]">
        <span className="font-medium text-slate-700">
          Drag corners onto receipt edges {confidence > 0 ? `(${Math.round(confidence * 100)}%)` : ''}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => sourceCanvasRef.current && runAutoDetect(sourceCanvasRef.current)}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <Sparkles className="h-3 w-3 text-blue-700" />
            Auto
          </button>
          <button
            type="button"
            onClick={() =>
              setQuad([
                { x: 0.01, y: 0.01 },
                { x: 0.99, y: 0.01 },
                { x: 0.99, y: 0.99 },
                { x: 0.01, y: 0.99 },
              ])
            }
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <Maximize2 className="h-3 w-3" />
            Full
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2.5"
      >
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className="cursor-crosshair rounded border border-slate-300 shadow-sm"
        />
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2">
        <div className="flex items-center gap-1">
          {(['enhance', 'color', 'bw'] as FilterMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setFilterMode(m)}
              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                filterMode === m
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {m === 'enhance' ? 'Enhance' : m === 'color' ? 'Original' : 'B&W'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <X className="h-3 w-3" />
            Cancel
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={handleApplyCrop}
            className="flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Check className="h-3 w-3" />
            {applying ? 'Cropping...' : 'Apply Crop'}
          </button>
        </div>
      </div>
    </div>
  );
};
