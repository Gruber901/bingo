// Reads the 24 numbers from a photo of the card, entirely on the device.
import Tesseract from '../vendor/tesseract/tesseract.esm.min.js';
import { unitToQuad } from './geometry.js';
import { FREE, inColumn, badSquares } from './game.js';

const CELL = 160;
const SIZE = CELL * 5;
const base = new URL('../vendor/tesseract/', import.meta.url).href;
let workerPromise;

export function warmUp() {
  workerPromise ??= Tesseract.createWorker('eng', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}tesseract-core-simd-lstm.wasm.js`,
    langPath: base.replace(/\/$/, ''),
    workerBlobURL: false,
  }).then(async (w) => {
    await w.setParameters({ tessedit_char_whitelist: '0123456789' });
    return w;
  });
  workerPromise.catch(() => (workerPromise = undefined));
  return workerPromise;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Straightens the quad (in 0..1 frame coordinates) into a square picture.
export function flatten(frame, quad) {
  const { width: W, height: H } = frame;
  const src = frame.getContext('2d').getImageData(0, 0, W, H).data;
  const out = makeCanvas(SIZE, SIZE);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  const img = ctx.createImageData(SIZE, SIZE);
  const at = unitToQuad(quad.map((p) => ({ x: p.x * W, y: p.y * H })));
  for (let y = 0, o = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, o += 4) {
      const p = at((x + 0.5) / SIZE, (y + 0.5) / SIZE);
      const fx = Math.min(Math.max(p.x - 0.5, 0), W - 1.001), fy = Math.min(Math.max(p.y - 0.5, 0), H - 1.001);
      const x0 = fx | 0, y0 = fy | 0, dx = fx - x0, dy = fy - y0;
      const i = (y0 * W + x0) * 4, j = i + W * 4;
      for (let k = 0; k < 3; k++) {
        img.data[o + k] =
          (src[i + k] * (1 - dx) + src[i + 4 + k] * dx) * (1 - dy) + (src[j + k] * (1 - dx) + src[j + 4 + k] * dx) * dy;
      }
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

function otsu(gray) {
  const hist = new Array(256).fill(0);
  gray.forEach((g) => hist[g]++);
  let sum = 0;
  hist.forEach((n, v) => (sum += n * v));
  let below = 0, sumBelow = 0, best = 0, cut = 127;
  for (let v = 0; v < 256; v++) {
    below += hist[v];
    sumBelow += v * hist[v];
    const above = gray.length - below;
    if (!below || !above) continue;
    const gap = sumBelow / below - (sum - sumBelow) / above;
    const score = below * above * gap * gap;
    if (score > best) [best, cut] = [score, v];
  }
  return cut;
}

// Isolates the digits in one square: black on white, grid lines and specks removed.
function cleanCell(flat, index) {
  const pad = 8, S = CELL - pad * 2;
  const x = (index % 5) * CELL + pad, y = Math.floor(index / 5) * CELL + pad;
  const { data } = flat.getContext('2d').getImageData(x, y, S, S);
  const gray = new Uint8Array(S * S);
  for (let i = 0; i < gray.length; i++) gray[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  const cut = otsu(gray);
  const dark = Uint8Array.from(gray, (g) => (g <= cut ? 1 : 0));

  const seen = new Uint8Array(S * S);
  const parts = [];
  for (let s = 0; s < dark.length; s++) {
    if (!dark[s] || seen[s]) continue;
    const part = { px: [s], x0: S, x1: 0, y0: S, y1: 0 };
    seen[s] = 1;
    for (let k = 0; k < part.px.length; k++) {
      const p = part.px[k], px = p % S, py = (p / S) | 0;
      part.x0 = Math.min(part.x0, px); part.x1 = Math.max(part.x1, px);
      part.y0 = Math.min(part.y0, py); part.y1 = Math.max(part.y1, py);
      for (const [nx, ny] of [[px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]]) {
        const n = ny * S + nx;
        if (nx >= 0 && ny >= 0 && nx < S && ny < S && dark[n] && !seen[n]) { seen[n] = 1; part.px.push(n); }
      }
    }
    parts.push(part);
  }
  const height = (p) => p.y1 - p.y0 + 1;
  const inside = parts.filter((p) => p.x0 > 0 && p.y0 > 0 && p.x1 < S - 1 && p.y1 < S - 1 && height(p) > S * 0.18);
  if (!inside.length) return null;
  const tallest = Math.max(...inside.map(height));
  const digits = inside.filter((p) => height(p) > tallest * 0.65);

  const x0 = Math.min(...digits.map((p) => p.x0)), x1 = Math.max(...digits.map((p) => p.x1));
  const y0 = Math.min(...digits.map((p) => p.y0)), y1 = Math.max(...digits.map((p) => p.y1));
  const cell = makeCanvas(S, S);
  const ctx = cell.getContext('2d');
  const img = ctx.createImageData(S, S);
  img.data.fill(255);
  for (const d of digits) {
    for (const p of d.px) img.data[p * 4] = img.data[p * 4 + 1] = img.data[p * 4 + 2] = gray[p] * 0.5;
  }
  ctx.putImageData(img, 0, 0);

  const h = 56, w = Math.round(((x1 - x0 + 1) / (y1 - y0 + 1)) * h), m = 24;
  const out = makeCanvas(w + m * 2, h + m * 2);
  const o = out.getContext('2d');
  o.fillStyle = '#fff';
  o.fillRect(0, 0, out.width, out.height);
  o.imageSmoothingQuality = 'high';
  o.drawImage(cell, x0, y0, x1 - x0 + 1, y1 - y0 + 1, m, m, w, h);
  return out;
}

// Returns { card, doubtful }: 25 numbers (null where unreadable) and squares worth checking.
export async function readCard(flat, onProgress = () => {}) {
  const worker = await warmUp();
  const card = new Array(25).fill(null);
  const doubtful = new Set();
  card[FREE] = 0;
  let done = 0;
  for (let i = 0; i < 25; i++) {
    if (i === FREE) continue;
    const cell = cleanCell(flat, i);
    let best = null;
    if (cell) {
      for (const mode of ['8', '7', '13']) {
        await worker.setParameters({ tessedit_pageseg_mode: mode });
        const { data } = await worker.recognize(cell);
        const n = Number.parseInt(data.text.replace(/\D/g, ''), 10);
        if (inColumn(n, i % 5) && (!best || data.confidence > best.confidence)) best = { n, confidence: data.confidence };
        if (best?.confidence > 80) break;
      }
    }
    card[i] = best?.n ?? null;
    if (!best || best.confidence < 75) doubtful.add(i);
    onProgress(++done / 24);
  }
  badSquares(card).forEach((i) => doubtful.add(i));
  return { card, doubtful };
}
