/** Loaded only when someone opens a PDF. */
import { extractText, getDocumentProxy } from 'unpdf';
export async function pdfText(bytes: Uint8Array): Promise<string> {
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: false });
  return text.join('\n\n');
}
