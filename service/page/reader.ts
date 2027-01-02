/**
 * Reads words from a picture, in the browser, beside the page. The same reader as the desktop version (Tesseract, Apache
 * 2.0). Its files come from this site and are fetched only when someone opens a scan or a photo.
 */
import create from 'tesseract.js-core/tesseract-core-simd-lstm.js';

/** Tesseract's own 0 to 100 score, with the same limits as src/core/ocr.ts. */
const GOOD = 75, UNREADABLE = 50;
interface Api { Init(path: null, language: string, engine: number): number; SetVariable(name: string, value: string): void; SetImageFile(orientation: number, angle: number): number; Recognize(monitor: null): number; GetUTF8Text(): string; MeanTextConf(): number; Clear(): void }
interface Tess { FS: { writeFile(name: string, data: Uint8Array): void }; TessBaseAPI: new () => Api }

const file = async (name: string) => { const r = await fetch(`/scan/${name}`).catch(() => undefined); if (!r?.ok) throw new Error('download'); return r };
async function start() {
  const [wasm, words] = await Promise.all([file('reader.wasm').then(r => r.arrayBuffer()), file('english.gz').then(r => new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())]);
  const tess = await (create as unknown as (o: object) => Promise<Tess>)({ wasmBinary: new Uint8Array(wasm), print() {}, printErr() {} });
  tess.FS.writeFile('eng.traineddata', new Uint8Array(words));
  const api = new tess.TessBaseAPI();
  if (api.Init(null, 'eng', 1)) throw new Error('The reader did not start.');
  // Find columns and blocks by itself. The default expects a single block.
  api.SetVariable('tessedit_pageseg_mode', '3');
  return (picture: Uint8Array, way: number) => { tess.FS.writeFile('/input', picture); if (api.SetImageFile(way, 0) || api.Recognize(null)) throw new Error('bad picture'); const r = { text: api.GetUTF8Text().trim(), score: api.MeanTextConf() }; api.Clear(); return r };
}
let engine: ReturnType<typeof start> | undefined;

/** Grey, as a plain bitmap file. */
function grey({ data, width, height }: ImageData): Uint8Array {
  const head = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`), out = new Uint8Array(head.length + width * height);
  out.set(head);
  for (let i = 0, o = head.length; i < data.length; i += 4) out[o++] = .299 * data[i]! + .587 * data[i + 1]! + .114 * data[i + 2]!;
  return out;
}
addEventListener('message', async ({ data: { id, image } }: MessageEvent<{ id: number; image: ImageData }>) => {
  try {
    const read = await (engine ??= start()), picture = grey(image);
    let best = read(picture, 1);
    // Sideways pages are turned by the reader itself. Upside-down ones have to be tried.
    if (best.text && best.score < GOOD) { const turned = read(picture, 3); if (turned.score > best.score) best = turned }
    // A guess at handwriting is worse than saying that nothing was read.
    postMessage({ id, text: best.score < UNREADABLE ? '' : best.text });
  } catch (e) { engine = undefined; postMessage({ id, error: String((e as Error)?.message ?? e).slice(0, 300) }) }
});
