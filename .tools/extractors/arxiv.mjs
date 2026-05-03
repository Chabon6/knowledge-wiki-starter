/**
 * arXiv paper extractor
 *
 * Tier 1a: arXiv API (free, structured metadata)
 * Tier 1b: PDF extraction via unpdf (full paper text)
 */

import { extractPdf } from './pdf.mjs';

const ARXIV_TIMEOUT = 10_000;
const ARXIV_ID_REGEX = /arxiv\.org\/(?:abs|pdf)\/([\d.]+)/;

function extractArxivId(url) {
  const match = url.match(ARXIV_ID_REGEX);
  if (!match) throw new Error(`Cannot extract arXiv ID from: ${url}`);
  return match[1];
}

/**
 * Fetch structured metadata from arXiv Atom API.
 */
async function fetchArxivMeta(arxivId) {
  const res = await fetch(
    `https://export.arxiv.org/api/query?id_list=${arxivId}`,
    { signal: AbortSignal.timeout(ARXIV_TIMEOUT) },
  );

  if (!res.ok) throw new Error(`arXiv API returned ${res.status}`);

  const xml = await res.text();

  // Extract the <entry> block first to avoid matching feed-level tags
  const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/);
  if (!entryMatch) throw new Error('No entry found in arXiv API response');
  const entry = entryMatch[1];

  const get = (tag) => {
    const match = entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
    return match ? match[1].trim() : '';
  };

  const authorNames = [...entry.matchAll(/<author>\s*<name>([^<]+)<\/name>/g)]
    .map((m) => m[1].trim());

  const categories = [...entry.matchAll(/category term="([^"]+)"/g)]
    .map((m) => m[1]);

  return {
    title: get('title').replace(/\s+/g, ' '),
    summary: get('summary').replace(/\s+/g, ' '),
    authors: authorNames,
    published: get('published').slice(0, 10),
    categories,
  };
}

export async function extractArxiv(url) {
  const arxivId = extractArxivId(url);
  const meta = await fetchArxivMeta(arxivId);

  // Try to get full paper text via PDF
  let pdfContent = '';
  try {
    const pdfUrl = `https://arxiv.org/pdf/${arxivId}.pdf`;
    const pdfResult = await extractPdf(pdfUrl);
    pdfContent = pdfResult.content;
  } catch {
    pdfContent = '(PDF extraction failed - abstract only)';
  }

  const sections = [
    `# ${meta.title || `arXiv:${arxivId}`}`,
    '',
    meta.authors.length ? `**Authors:** ${meta.authors.join(', ')}` : null,
    meta.published ? `**Published:** ${meta.published}` : null,
    meta.categories.length ? `**Categories:** ${meta.categories.join(', ')}` : null,
    '',
    '## Abstract',
    '',
    meta.summary || '(No abstract available)',
    '',
    '## Full Paper',
    '',
    pdfContent,
    '',
  ].filter((line) => line !== null).join('\n');

  return {
    title: meta.title || `arXiv:${arxivId}`,
    content: sections,
    metadata: {
      arxiv_id: arxivId,
      authors: meta.authors.join('; '),
      published: meta.published,
    },
  };
}
