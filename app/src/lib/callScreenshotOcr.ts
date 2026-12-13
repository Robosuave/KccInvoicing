/**
 * Dan, Dec 13: OCR for the call screenshot. tesseract.js is lazy-loaded
 * (dynamic import) so the invoicing app and first paint never pay for it;
 * the worker/core/language data download from the CDN on first use and
 * are cached by the browser afterwards. Fail-soft: returns '' on any
 * error so the crew can still type the call time by hand.
 */
import { parseCallScreenshotText } from './callScreenshot';

/** OCR an image (File/Blob or URL) and return the raw recognized text. */
export async function ocrImageText(source: Blob | string): Promise<string> {
  try {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng');
    try {
      const { data } = await worker.recognize(source as never);
      return data.text ?? '';
    } finally {
      await worker.terminate().catch(() => undefined);
    }
  } catch {
    return '';
  }
}

/**
 * Read the call date/time from a call screenshot image.
 * Returns a `datetime-local` value or '' when nothing could be read.
 * `jobDate` ("YYYY-MM-DD") anchors Today/Yesterday/weekday mentions.
 */
export async function readCallTimeFromScreenshot(
  source: Blob | string,
  jobDate: string,
): Promise<string> {
  const text = await ocrImageText(source);
  if (!text) return '';
  return parseCallScreenshotText(text, jobDate);
}
