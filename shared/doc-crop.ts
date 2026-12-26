/**
 * Pure TypeScript document edge detection and perspective homography utilities.
 * Works both in browser Canvas ImageData and in Node tests (zero DOM dependency).
 */

export interface Point2D {
  x: number;
  y: number;
}

/** Ordered clockwise: [topLeft, topRight, bottomRight, bottomLeft] in normalized [0..1] or pixel coords */
export type Quad = [Point2D, Point2D, Point2D, Point2D];

export function distance2D(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function quadArea(q: Quad): number {
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    area += q[i].x * q[j].y - q[j].x * q[i].y;
  }
  return Math.abs(area) / 2;
}

function cross(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * Andrew's monotone chain convex hull (returns vertices in counter-clockwise order).
 */
export function convexHull(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points.slice();
  const pts = points.slice().sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const lower: Point2D[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Orders 4 arbitrary corner points clockwise starting from top-left: [TL, TR, BR, BL].
 */
export function orderQuadClockwise(pts: Point2D[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = pts
    .slice(0, 4)
    .sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));

  // Rotate so top-left (minimum x+y) is index 0
  let tlIdx = 0;
  let minSum = Infinity;
  for (let i = 0; i < 4; i++) {
    const sum = sorted[i].x + sorted[i].y;
    if (sum < minSum) {
      minSum = sum;
      tlIdx = i;
    }
  }
  return [
    sorted[tlIdx],
    sorted[(tlIdx + 1) % 4],
    sorted[(tlIdx + 2) % 4],
    sorted[(tlIdx + 3) % 4],
  ];
}

/**
 * Finds the best-fitting 4-corner quadrilateral from a convex hull by starting with
 * diagonal extremes and greedily maximizing quad area across hull vertices.
 */
export function findBestQuadFromHull(hull: Point2D[]): Quad | null {
  if (hull.length < 4) return null;

  // Initial seed: diagonal extremes
  let tl = hull[0],
    tr = hull[0],
    br = hull[0],
    bl = hull[0];
  for (const p of hull) {
    if (p.x + p.y < tl.x + tl.y) tl = p;
    if (p.x - p.y > tr.x - tr.y) tr = p;
    if (p.x + p.y > br.x + br.y) br = p;
    if (p.x - p.y < bl.x - bl.y) bl = p;
  }

  let best: Quad = orderQuadClockwise([tl, tr, br, bl]);
  let bestArea = quadArea(best);

  // Coordinate ascent refinement: try moving each corner along hull vertices to maximize area
  for (let iter = 0; iter < 3; iter++) {
    let improved = false;
    for (let corner = 0; corner < 4; corner++) {
      for (const candidate of hull) {
        const trial: Quad = [best[0], best[1], best[2], best[3]];
        trial[corner] = candidate;
        const ordered = orderQuadClockwise(trial);
        const area = quadArea(ordered);
        if (area > bestArea + 1e-6) {
          bestArea = area;
          best = ordered;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  return best;
}

/**
 * Computes Otsu's optimal binarization threshold for a grayscale buffer [0..255].
 */
export function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];

  let sumBg = 0;
  let weightBg = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    weightBg += hist[t];
    if (weightBg === 0) continue;
    const weightFg = total - weightBg;
    if (weightFg === 0) break;

    sumBg += t * hist[t];
    const meanBg = sumBg / weightBg;
    const meanFg = (sumAll - sumBg) / weightFg;
    const diff = meanBg - meanFg;
    const betweenVar = weightBg * weightFg * diff * diff;
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Detects a bright paper document/receipt quadrilateral in an RGBA image buffer.
 * Returns normalized coordinates [0..1] ordered [TL, TR, BR, BL].
 */
export function detectDocumentQuad(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { quad: Quad; confidence: number } {
  const fallback: Quad = [
    { x: 0.04, y: 0.04 },
    { x: 0.96, y: 0.04 },
    { x: 0.96, y: 0.96 },
    { x: 0.04, y: 0.96 },
  ];

  const totalPixels = width * height;
  if (width < 16 || height < 16 || rgba.length < totalPixels * 4) {
    return { quad: fallback, confidence: 0 };
  }

  // 1. Grayscale luminance
  const gray = new Uint8Array(totalPixels);
  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }

  // 2. Fast 3x3 box blur (2 passes) to smooth out receipt text lines
  const blur = new Uint8Array(totalPixels);
  const pass = (src: Uint8Array, dst: Uint8Array) => {
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        dst[idx] =
          (src[idx - width - 1] +
            src[idx - width] +
            src[idx - width + 1] +
            src[idx - 1] +
            src[idx] +
            src[idx + 1] +
            src[idx + width - 1] +
            src[idx + width] +
            src[idx + width + 1]) /
          9;
      }
    }
  };
  pass(gray, blur);
  pass(blur, gray);

  // 3. Otsu threshold to isolate bright paper from darker desk/background
  const otsu = computeOtsuThreshold(gray);
  // Slightly lower threshold so envelope fold shadows on white paper remain connected
  const thresh = Math.max(60, Math.min(210, Math.round(otsu * 0.92)));

  const mask = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    mask[i] = gray[i] >= thresh ? 1 : 0;
  }

  // 4. Morphological closing (3x3 dilate then erode) to bridge dark table headers across receipt
  const dilate = new Uint8Array(totalPixels);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      if (
        mask[idx] ||
        mask[idx - 1] ||
        mask[idx + 1] ||
        mask[idx - width] ||
        mask[idx + width]
      ) {
        dilate[idx] = 1;
      }
    }
  }
  const closed = new Uint8Array(totalPixels);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      if (
        dilate[idx] &&
        dilate[idx - 1] &&
        dilate[idx + 1] &&
        dilate[idx - width] &&
        dilate[idx + width]
      ) {
        closed[idx] = 1;
      }
    }
  }

  // 5. Find largest connected component via iterative flood fill (BFS)
  const visited = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let bestCount = 0;
  let bestBoundary: Point2D[] = [];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const start = y * width + x;
      if (!closed[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      const boundary: Point2D[] = [];

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % width;
        const cy = (cur - cx) / width;

        let isEdge = false;
        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx < width - 1 ? cur + 1 : -1,
          cy > 0 ? cur - width : -1,
          cy < height - 1 ? cur + width : -1,
        ];
        for (const n of neighbors) {
          if (n === -1 || !closed[n]) {
            isEdge = true;
          } else if (!visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (isEdge) {
          boundary.push({ x: cx, y: cy });
        }
      }

      if (tail > bestCount) {
        bestCount = tail;
        bestBoundary = boundary;
      }
    }
  }

  const areaRatio = bestCount / totalPixels;
  if (areaRatio < 0.1 || areaRatio > 0.97 || bestBoundary.length < 12) {
    return { quad: fallback, confidence: 0 };
  }

  // 6. Convex hull & optimal 4-corner quadrilateral
  const hull = convexHull(bestBoundary);
  const pixelQuad = findBestQuadFromHull(hull);
  if (!pixelQuad) {
    return { quad: fallback, confidence: 0 };
  }

  const normQuad: Quad = [
    { x: Math.max(0, Math.min(1, pixelQuad[0].x / width)), y: Math.max(0, Math.min(1, pixelQuad[0].y / height)) },
    { x: Math.max(0, Math.min(1, pixelQuad[1].x / width)), y: Math.max(0, Math.min(1, pixelQuad[1].y / height)) },
    { x: Math.max(0, Math.min(1, pixelQuad[2].x / width)), y: Math.max(0, Math.min(1, pixelQuad[2].y / height)) },
    { x: Math.max(0, Math.min(1, pixelQuad[3].x / width)), y: Math.max(0, Math.min(1, pixelQuad[3].y / height)) },
  ];

  const qArea = quadArea(normQuad);
  if (qArea < 0.1 || qArea > 0.99) {
    return { quad: fallback, confidence: 0 };
  }

  // Fill ratio tells us how rectangular/clean the detected paper is
  const fillRatio = Math.min(1, areaRatio / qArea);
  return { quad: normQuad, confidence: Math.round(fillRatio * 100) / 100 };
}

/**
 * Solves for the 3x3 projective homography matrix H mapping srcQuad -> dstQuad.
 * Returns 9 numbers [h0..h8] with h8 = 1.
 */
export function solveHomography(src: Quad, dst: Quad): number[] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const x = src[i].x;
    const y = src[i].y;
    const u = dst[i].x;
    const v = dst[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivotRow][col])) {
        pivotRow = row;
      }
    }
    [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
    [b[col], b[pivotRow]] = [b[pivotRow], b[col]];

    const pivot = A[col][col];
    if (Math.abs(pivot) < 1e-12) {
      throw new Error('Singular homography matrix');
    }
    for (let j = col; j < n; j++) A[col][j] /= pivot;
    b[col] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      for (let j = col; j < n; j++) A[row][j] -= factor * A[col][j];
      b[row] -= factor * b[col];
    }
  }

  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

export function applyHomography(H: number[], x: number, y: number): Point2D {
  const w = H[6] * x + H[7] * y + H[8];
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w,
  };
}

/**
 * Computes output dimensions for perspective-warping a pixel quadrilateral.
 */
export function computeWarpedDimensions(
  pixelQuad: Quad,
  maxLongEdge = 2200
): { width: number; height: number } {
  const topW = distance2D(pixelQuad[0], pixelQuad[1]);
  const botW = distance2D(pixelQuad[3], pixelQuad[2]);
  const leftH = distance2D(pixelQuad[0], pixelQuad[3]);
  const rightH = distance2D(pixelQuad[1], pixelQuad[2]);

  let w = Math.max(100, Math.round(Math.max(topW, botW)));
  let h = Math.max(100, Math.round(Math.max(leftH, rightH)));

  const longEdge = Math.max(w, h);
  if (longEdge > maxLongEdge) {
    const scale = maxLongEdge / longEdge;
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  return { width: w, height: h };
}
