/** Loaded only when someone opens a PDF. */
import { extractText, getDocumentProxy } from 'unpdf';

/** Sharp enough for small print. More takes longer and reads no better. */
const DOTS = 300, MOST_PIXELS = 12_000_000;
/** The words on each page. A page that is only a picture has hardly any, and `draw` then gives the picture. */
export async function openPdf(bytes: Uint8Array): Promise<{ pages: string[]; draw(page: number): Promise<HTMLCanvasElement> }> {
  const doc = await getDocumentProxy(bytes), { text: pages } = await extractText(doc, { mergePages: false });
  return {
    pages,
    async draw(n) {
      const page = await doc.getPage(n + 1), plain = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(DOTS / 72, Math.sqrt(MOST_PIXELS / (plain.width * plain.height))) });
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
      await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport } as unknown as Parameters<typeof page.render>[0]).promise;
      return canvas;
    },
  };
}
