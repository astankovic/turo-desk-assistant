import { describe, expect, it } from 'vitest';
import {
  applyHomography,
  computeOtsuThreshold,
  computeWarpedDimensions,
  detectDocumentQuad,
  orderQuadClockwise,
  solveHomography,
  type Quad,
} from './doc-crop';

describe('doc-crop geometry & document detection', () => {
  it('orders 4 arbitrary points clockwise starting from top-left', () => {
    const unordered = [
      { x: 0.9, y: 0.85 },
      { x: 0.1, y: 0.12 },
      { x: 0.12, y: 0.88 },
      { x: 0.88, y: 0.1 },
    ];
    const ordered = orderQuadClockwise(unordered);
    expect(ordered[0]).toEqual({ x: 0.1, y: 0.12 }); // TL
    expect(ordered[1]).toEqual({ x: 0.88, y: 0.1 }); // TR
    expect(ordered[2]).toEqual({ x: 0.9, y: 0.85 }); // BR
    expect(ordered[3]).toEqual({ x: 0.12, y: 0.88 }); // BL
  });

  it('solves 2D projective homography accurately between trapezoid and rectangle', () => {
    const src: Quad = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 1400 },
      { x: 0, y: 1400 },
    ];
    const dst: Quad = [
      { x: 120, y: 80 },
      { x: 890, y: 110 },
      { x: 940, y: 1320 },
      { x: 70, y: 1290 },
    ];
    const H = solveHomography(src, dst);
    for (let i = 0; i < 4; i++) {
      const mapped = applyHomography(H, src[i].x, src[i].y);
      expect(mapped.x).toBeCloseTo(dst[i].x, 4);
      expect(mapped.y).toBeCloseTo(dst[i].y, 4);
    }
  });

  it('computes warped dimensions capped at maxLongEdge', () => {
    const q: Quad = [
      { x: 0, y: 0 },
      { x: 3000, y: 0 },
      { x: 3000, y: 4000 },
      { x: 0, y: 4000 },
    ];
    const dims = computeWarpedDimensions(q, 2000);
    expect(dims.width).toBe(1500);
    expect(dims.height).toBe(2000);
  });

  it('detects a white receipt sheet on a dark desk accurately', () => {
    const w = 160;
    const h = 200;
    const rgba = new Uint8ClampedArray(w * h * 4);

    // Fill dark desk (RGB 30, 28, 25)
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 30;
      rgba[i * 4 + 1] = 28;
      rgba[i * 4 + 2] = 25;
      rgba[i * 4 + 3] = 255;
    }

    // Draw bright paper sheet inside x=[24..136], y=[20..180]
    for (let y = 20; y <= 180; y++) {
      for (let x = 24; x <= 136; x++) {
        const idx = (y * w + x) * 4;
        // Include a dark header stripe inside the paper like FDOT invoice
        const isStripe = y >= 42 && y <= 46 && x >= 32 && x <= 128;
        const val = isStripe ? 45 : 235;
        rgba[idx] = val;
        rgba[idx + 1] = val;
        rgba[idx + 2] = val;
      }
    }

    const { quad, confidence } = detectDocumentQuad(rgba, w, h);
    expect(confidence).toBeGreaterThan(0.8);
    expect(quad[0].x).toBeCloseTo(24 / w, 1);
    expect(quad[0].y).toBeCloseTo(20 / h, 1);
    expect(quad[2].x).toBeCloseTo(136 / w, 1);
    expect(quad[2].y).toBeCloseTo(180 / h, 1);
  });

  it('computes sensible Otsu threshold for bimodal image', () => {
    const gray = new Uint8Array(1000);
    gray.fill(30, 0, 500);
    gray.fill(220, 500, 1000);
    const t = computeOtsuThreshold(gray);
    expect(t).toBeGreaterThanOrEqual(30);
    expect(t).toBeLessThanOrEqual(220);
  });
});
