// Writes the signature and text into the PDF, or builds image pages where needed.
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

const INK = rgb(0.07, 0.07, 0.1);

/** Convert a preview rectangle (points, top left origin) to PDF coordinates, including page rotation. */
export function toPdfRect(viewport, r) {
  const [x0, y0] = viewport.convertToPdfPoint(r.x, r.y + r.h);
  const [x1, y1] = viewport.convertToPdfPoint(r.x + r.w, r.y + r.h);
  const [x2, y2] = viewport.convertToPdfPoint(r.x, r.y);
  return { x: x0, y: y0, w: Math.hypot(x1 - x0, y1 - y0), h: Math.hypot(x2 - x0, y2 - y0), angle: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI };
}

/** Baseline of a text inside its box, measured from the top. */
export const textBaseline = (item) => item.h / 2 + item.size * 0.355;

/**
 * Open the original PDF and add only the given items. Everything else stays as it is.
 * viewports[i] is the pdf.js viewport of page i at scale 1.
 * An item can bring its own `png`, used for text the standard font cannot write.
 */
export async function stampPdf({ bytes, png, items, viewports }) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = doc.getPages();
  let signature, font;
  for (const item of items) {
    const page = pages[item.page], viewport = viewports[item.page], r = toPdfRect(viewport, item);
    if (item.type === 'sig' || item.png) {
      const image = item.png ? await doc.embedPng(item.png) : (signature ||= await doc.embedPng(png));
      page.drawImage(image, { x: r.x, y: r.y, width: r.w, height: r.h, rotate: degrees(r.angle) });
      continue;
    }
    font ||= await doc.embedFont(StandardFonts.Helvetica);
    const width = font.widthOfTextAtSize(item.text, item.size);
    const [x, y] = viewport.convertToPdfPoint(item.x + (item.w - width) / 2, item.y + textBaseline(item));
    page.drawText(item.text, { x, y, size: item.size * (r.w / item.w), font, color: INK, rotate: degrees(r.angle) });
  }
  return doc.save({ updateFieldAppearances: false });
}

/**
 * Replace single pages with finished images. This builds a new PDF, so the signature
 * exists nowhere in it as a separate, cut out image.
 */
export async function replaceWithImages({ bytes, images, sizes }) {
  const out = await PDFDocument.create({ updateMetadata: false });
  const keep = sizes.map((_, i) => i).filter((i) => !images.has(i)), copied = new Map();
  if (keep.length) {
    const src = await PDFDocument.load(bytes, { updateMetadata: false });
    (await out.copyPages(src, keep)).forEach((page, k) => copied.set(keep[k], page));
  }
  for (const [i, [width, height]] of sizes.entries()) {
    if (copied.has(i)) { out.addPage(copied.get(i)); continue; }
    out.addPage([width, height]).drawImage(await out.embedJpg(images.get(i)), { x: 0, y: 0, width, height });
  }
  return out.save();
}

/** A small made up agreement to try the app with. */
export async function samplePdf() {
  const doc = await PDFDocument.create(), regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595.28, 841.89]), color = rgb(0.1, 0.1, 0.12);
  const text = (s, x, y, size = 10.5, font = regular) => page.drawText(s, { x, y, size, font, color });
  const line = (x1, x2, y) => page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.7, color });
  text('Bicycle Loan Agreement (Sample)', 62, 762, 20, bold);
  text('between Emma Example (lender) and Sam Sample (borrower)', 62, 728);
  const body = [
    ['1  The bicycle', ['The lender hands over one blue touring bicycle with two panniers, a lock and', 'a working bell.']],
    ['2  Loan period', ['The loan starts on the day of signing and ends after fourteen days. Both parties', 'may agree on a longer period in writing.']],
    ['3  Care', ['The borrower keeps the bicycle locked and dry, and returns it clean and with', 'air in both tyres.']],
    ['4  Damage', ['The borrower reports any damage right away and pays for repairs that go beyond', 'normal wear.']],
  ];
  let y = 684;
  for (const [title, lines] of body) { text(title, 62, y, 11.5, bold); y -= 18; for (const l of lines) { text(l, 62, y); y -= 15; } y -= 16; }
  for (const [x, who] of [[62, 'Emma Example, lender'], [333, 'Sam Sample, borrower']]) { line(x, x + 200, 330); text('Date', x, 317, 8.5); line(x, x + 200, 240); text(who, x, 227, 8.5); }
  return doc.save();
}
