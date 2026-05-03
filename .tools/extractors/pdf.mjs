/**
 * PDF text extractor
 *
 * Tier 1: pdfjs-dist (Mozilla maintained, most reliable, 0 vulnerabilities)
 * Downloads PDF from URL and extracts text content.
 */

import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const PDF_TIMEOUT = 30_000;
const MAX_PDF_SIZE = 50 * 1024 * 1024; // 50 MB
const MAX_PAGES = 500;
const MAX_TEXT_PER_PAGE = 50_000;

export async function extractPdf(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(PDF_TIMEOUT),
  });

  if (!res.ok) {
    throw new Error(`PDF fetch returned ${res.status}`);
  }

  const contentLength = res.headers.get('content-length');
  if (contentLength && parseInt(contentLength, 10) > MAX_PDF_SIZE) {
    throw new Error(`PDF too large: ${contentLength} bytes (max ${MAX_PDF_SIZE})`);
  }

  const buffer = await res.arrayBuffer();
  if (buffer.byteLength > MAX_PDF_SIZE) {
    throw new Error(`PDF too large: ${buffer.byteLength} bytes`);
  }

  const pdf = await getDocument({ data: new Uint8Array(buffer) }).promise;
  const totalPages = pdf.numPages;

  if (totalPages > MAX_PAGES) {
    throw new Error(`PDF has ${totalPages} pages, exceeds limit of ${MAX_PAGES}`);
  }

  const pages = [];
  for (let i = 1; i <= totalPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item) => item.str).join(' ').slice(0, MAX_TEXT_PER_PAGE);
    pages.push(pageText);
  }

  const text = pages.join('\n\n');

  if (!text || text.trim().length < 20) {
    throw new Error('PDF contains no extractable text (may be scanned/image-only)');
  }

  const firstLine = text.trim().split('\n')[0].trim();
  const title = firstLine.length > 10 && firstLine.length < 200
    ? firstLine
    : new URL(url).pathname.split('/').pop().replace('.pdf', '');

  const content = [
    `# ${title}`,
    '',
    `> Pages: ${totalPages}`,
    '',
    text.trim(),
    '',
  ].join('\n');

  return {
    title,
    content,
    metadata: { pages: totalPages },
  };
}
