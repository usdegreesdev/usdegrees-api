import { PDFDocument } from "pdf-lib";

/** Page count of a PDF buffer, or null if it can't be parsed. Never throws. */
export async function countPdfPages(pdf: Buffer): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(pdf, { updateMetadata: false, ignoreEncryption: true });
    const n = doc.getPageCount();
    return n > 0 ? n : null;
  } catch (err) {
    console.warn("pdf page count failed", err);
    return null;
  }
}
