/**
 * Reads words from pictures: photos, scans and PDF pages that are only a picture. Only used
 * inside the locked-down process. The reader (Tesseract, as WebAssembly) is called directly
 * and not through tesseract.js, which would need permission to start worker threads.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import type { PDFPageProxy } from 'unpdf/pdfjs';

/** About an A3 page at 600 dots per inch. */
const MAX_PIXELS = 75_000_000;
/** Tesseract's own 0 to 100 score. Clean pages score 90 or more, and upside-down ones about 30. */
const GOOD = 75, UNREADABLE = 50;

interface Tess {
  FS: { writeFile(name: string, data: Uint8Array): void };
  TessBaseAPI: new () => {
    Init(path: null, language: string, engine: number): number;
    SetVariable(name: string, value: string): void;
    SetImageFile(orientation: number, angle: number): number;
    Recognize(monitor: null): number;
    GetUTF8Text(): string; MeanTextConf(): number; Clear(): void;
  };
}

let engine: Promise<(image: Uint8Array, orientation: number) => { text: string; score: number }> | undefined;
async function start() {
  const require = createRequire(import.meta.url);
  const create = require('tesseract.js-core/tesseract-core-simd-lstm.js') as (o: object) => Promise<Tess>;
  const tess = await create({ wasmBinary: readFileSync(require.resolve('tesseract.js-core/tesseract-core-simd-lstm.wasm')), print() {}, printErr() {} });
  tess.FS.writeFile('eng.traineddata', gunzipSync(readFileSync(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'))));
  const api = new tess.TessBaseAPI();
  if (api.Init(null, 'eng', 1)) throw new Error('the reader did not start');
  // Find columns and blocks by itself. The library's default expects a single block.
  api.SetVariable('tessedit_pageseg_mode', '3');
  return (image: Uint8Array, orientation: number) => {
    tess.FS.writeFile('/input', image);
    if (api.SetImageFile(orientation, 0) || api.Recognize(null)) throw new Error('bad picture');
    const read = { text: api.GetUTF8Text().trim(), score: api.MeanTextConf() };
    api.Clear();
    return read;
  };
}

/** The words in a picture file or bitmap, or '' if there are none that can be trusted. */
async function words(image: Uint8Array, orientation = 1): Promise<string> {
  const read = await (engine ??= start());
  let best = read(image, orientation);
  // Sideways pages are turned by the reader itself. Upside-down ones have to be tried.
  if (best.text && best.score < GOOD) {
    const turned = read(image, ({ 1: 3, 3: 1, 6: 8, 8: 6 } as Record<number, number>)[orientation] ?? 3);
    if (turned.score > best.score) best = turned;
  }
  // A guess at handwriting or a photo of a garden is worse than saying nothing was read.
  return best.score < UNREADABLE ? '' : best.text;
}

// ---------- Picture files ----------

/** Size and turn of a PNG or JPEG, read from its header so that a huge one is never opened. */
function inspect(b: Buffer): { pixels: number; orientation: number } {
  if (b.readUInt32BE(0) === 0x89504e47) return { pixels: b.readUInt32BE(16) * b.readUInt32BE(20), orientation: 1 };
  if (b.readUInt16BE(0) !== 0xffd8) throw new Error('not a picture');
  let orientation = 1;
  for (let at = 2; at + 9 < b.length;) {
    if (b[at] !== 0xff) throw new Error('bad jpeg');
    const marker = b[at + 1]!;
    if (marker === 0xff) { at++; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { pixels: b.readUInt16BE(at + 5) * b.readUInt16BE(at + 7), orientation };
    }
    const size = b.readUInt16BE(at + 2);
    if (marker === 0xe1 && b.toString('latin1', at + 4, at + 10) === 'Exif\0\0') orientation = turn(b.subarray(at + 10, at + 2 + size));
    at += 2 + size;
  }
  throw new Error('bad jpeg');
}

/** Phones save photos sideways and note which way is up. */
function turn(tiff: Buffer): number {
  try {
    const little = tiff.toString('latin1', 0, 2) === 'II';
    const u16 = (at: number) => little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
    const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let i = 0, n = u16(start); i < n; i++) {
      const at = start + 2 + i * 12;
      if (u16(at) === 0x0112) { const v = u16(at + 8); return v >= 1 && v <= 8 ? v : 1; }
    }
  } catch { /* A damaged note only loses the hint. */ }
  return 1;
}

export async function picture(bytes: Buffer): Promise<string> {
  const { pixels, orientation } = inspect(bytes);
  if (!pixels || pixels > MAX_PIXELS) throw new Error('picture too large');
  return words(bytes, orientation);
}

// ---------- PDF pages ----------

type Matrix = [number, number, number, number, number, number];
interface Bitmap { width: number; height: number; /** 1: one bit a pixel. 2: RGB. 3: RGBA. */ kind?: number; data?: Uint8Array | Uint8ClampedArray | null }
/** `ink` is set for a stencil: how dark its marks are. */
interface Placed { image: Bitmap; at: Matrix; ink?: number }
type Ops = Record<string, number>;

/** Applies b first, then a. */
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const area = (m: Matrix) => Math.abs(m[0] * m[3] - m[1] * m[2]);
const grey = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Every picture drawn on the page, in order, and where. pdf.js needs a graphics add-on to draw pages, which is not installed. */
async function placed(page: PDFPageProxy, OPS: Ops): Promise<Placed[]> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const out: Placed[] = [];
  const stack: { at: Matrix; ink: number }[] = [];
  let at = page.getViewport({ scale: 1 }).transform as Matrix, ink = 0;
  const named = (name: string) => new Promise<Bitmap | null>(done => { (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, done); });
  const add = async (from: string | Bitmap | null | undefined, where: Matrix, stencil: boolean) => {
    const image = typeof from === 'string' ? await named(from) : from;
    // A picture that cannot be decoded must not look like a blank page.
    if (!image?.data) throw new Error('picture not decoded');
    out.push({ image, at: where, ...(stencil && { ink }) });
  };
  for (const [i, op] of fnArray.entries()) {
    const a = argsArray[i] as any;
    switch (op) {
      case OPS.save: stack.push({ at, ink }); break;
      case OPS.restore: ({ at, ink } = stack.pop() ?? { at, ink }); break;
      case OPS.transform: at = times(at, a); break;
      case OPS.paintFormXObjectBegin: stack.push({ at, ink }); if (a[0]) at = times(at, a[0]); break;
      case OPS.paintFormXObjectEnd: ({ at, ink } = stack.pop() ?? { at, ink }); break;
      case OPS.setFillRGBColor: {
        const c = typeof a[0] === 'string' ? [1, 3, 5].map(k => parseInt(a[0].slice(k, k + 2), 16)) : a;
        ink = grey(c[0], c[1], c[2]) || 0;
        break;
      }
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: await add(a[0], at, false); break;
      case OPS.paintImageMaskXObject: await add(typeof a[0].data === 'string' ? a[0].data : a[0], at, true); break;
      case OPS.paintImageMaskXObjectGroup: for (const m of a[0]) await add(typeof m.data === 'string' ? m.data : m, times(at, m.transform), true); break;
      case OPS.paintImageXObjectRepeat: case OPS.paintImageMaskXObjectRepeat: {
        const stencil = op === OPS.paintImageMaskXObjectRepeat, [from, x, skewY, skewX, y, spots] = stencil ? a : [a[0], a[1], 0, 0, a[2], a[3]];
        for (let k = 0; k < spots.length; k += 2) await add(typeof from?.data === 'string' ? from.data : from, times(at, [x, skewY, skewX, y, spots[k], spots[k + 1]]), stencil);
        break;
      }
      case OPS.paintInlineImageXObjectGroup: for (const m of a[1]) {
        // Small pictures packed into one by pdf.js. Cut each out again.
        const all = a[0] as Bitmap, w = m.w as number, h = m.h as number, data = new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++) data.set(all.data!.subarray(((m.y + y) * all.width + m.x) * 4, ((m.y + y) * all.width + m.x + w) * 4), y * w * 4);
        await add({ width: w, height: h, kind: 3, data }, times(at, m.transform), false);
      }
    }
  }
  return out;
}

/** The pictures of one page laid out as they are seen, as a grey PGM file. */
function draw(pictures: Placed[], width: number, height: number): Buffer {
  // As sharp as the sharpest picture, between 150 and 300 dots per inch. A point is 1/72 inch.
  const sharpest = Math.max(...pictures.map(p => Math.sqrt(p.image.width * p.image.height / (area(p.at) || 1))));
  const scale = Math.min(Math.max(sharpest, 150 / 72), 300 / 72, Math.sqrt(MAX_PIXELS / (width * height)));
  const W = Math.max(1, Math.round(width * scale)), H = Math.max(1, Math.round(height * scale));
  const head = Buffer.from(`P5\n${W} ${H}\n255\n`), out = Buffer.alloc(head.length + W * H, 255), canvas = out.subarray(head.length);
  head.copy(out);
  for (const { image: { width: w, height: h, kind, data }, at, ink } of pictures) {
    const m = at.map(v => v * scale) as Matrix, det = m[0] * m[3] - m[1] * m[2];
    if (!det || !data) continue;
    const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
    const row = (w + 7) >> 3;
    /** How bright a pixel is, and how much it covers what is under it. */
    const shade = (x: number, y: number): [number, number] => {
      if (ink !== undefined || kind === 1) {
        const bit = data[y * row + (x >> 3)]! >> (7 - (x & 7)) & 1;
        return ink === undefined ? [bit * 255, 1] : [ink, bit ? 0 : 1];
      }
      const i = (y * w + x) * (kind === 3 ? 4 : 3);
      return [grey(data[i]!, data[i + 1]!, data[i + 2]!), kind === 3 ? data[i + 3]! / 255 : 1];
    };
    // Several samples a dot when shrinking, or thin strokes would vanish.
    const n = Math.min(4, Math.max(1, Math.round(Math.sqrt(w * h / Math.abs(det)))));
    for (let py = Math.max(0, Math.floor(Math.min(...ys))); py < Math.min(H, Math.ceil(Math.max(...ys))); py++) {
      for (let px = Math.max(0, Math.floor(Math.min(...xs))); px < Math.min(W, Math.ceil(Math.max(...xs))); px++) {
        const under = canvas[py * W + px]!;
        let sum = 0;
        for (let s = 0; s < n * n; s++) {
          const dx = px + (s % n + 0.5) / n - m[4], dy = py + (Math.floor(s / n) + 0.5) / n - m[5];
          // A picture fills the unit square, with its first row at the top, y = 1.
          const x = Math.floor((m[3] * dx - m[2] * dy) / det * w), y = Math.floor((1 - (m[0] * dy - m[1] * dx) / det) * h);
          if (x < 0 || y < 0 || x >= w || y >= h) { sum += under; continue; }
          const [value, cover] = shade(x, y);
          sum += value * cover + under * (1 - cover);
        }
        canvas[py * W + px] = sum / (n * n);
      }
    }
  }
  return out;
}

/** What is pictured on a PDF page. `any`: there is a picture. `scan`: pictures cover at least half the page. */
export async function pdfPage(page: PDFPageProxy, OPS: Ops): Promise<{ any: boolean; scan: boolean; read(): Promise<string> }> {
  const pictures = await placed(page, OPS), { width, height } = page.getViewport({ scale: 1 });
  return {
    any: pictures.length > 0,
    scan: pictures.reduce((sum, p) => sum + area(p.at), 0) >= width * height / 2,
    read: async () => pictures.length ? words(draw(pictures, width, height)) : '',
  };
}
