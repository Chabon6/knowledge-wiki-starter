/**
 * General article extractor
 *
 * Tier 1a: Jina Reader API (free, 20 RPM without key)
 * Tier 1b: @mozilla/readability + jsdom (local fallback, no API)
 *
 * Also handles Threads, Facebook, and other general web pages.
 */

import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import { assertPublicUrl, safeReadText } from '../lib/security.mjs';

const JINA_TIMEOUT = 15_000;
const FETCH_TIMEOUT = 15_000;

/**
 * Primary: Jina Reader API - returns clean Markdown from any URL.
 * Free tier: 20 RPM without API key.
 */
async function fetchViaJina(url) {
  const res = await fetch(`https://r.jina.ai/${url}`, {
    headers: { Accept: 'text/markdown' },
    signal: AbortSignal.timeout(JINA_TIMEOUT),
  });

  if (!res.ok) {
    throw new Error(`Jina Reader returned ${res.status}`);
  }

  const text = await safeReadText(res);
  if (!text || text.length < 50) {
    throw new Error('Jina Reader returned insufficient content');
  }

  return text;
}

/**
 * Fallback: @mozilla/readability (same algorithm as Firefox Reader View).
 * Runs locally, no API calls, no rate limits.
 * SSRF check is performed before making the request.
 */
async function fetchViaReadability(url) {
  // SSRF prevention: verify URL does not resolve to private IP
  await assertPublicUrl(url);

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; KnowledgeWikiBot/1.0)',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
  });

  if (!res.ok) {
    throw new Error(`Fetch returned ${res.status}`);
  }

  const html = await safeReadText(res);
  const doc = new JSDOM(html, { url });
  const reader = new Readability(doc.window.document);
  const article = reader.parse();

  if (!article || !article.textContent || article.textContent.length < 50) {
    throw new Error('Readability could not extract meaningful content');
  }

  return {
    title: article.title || '',
    author: article.byline || '',
    content: article.textContent,
  };
}

export async function extractArticle(url) {
  // Try Jina first (better Markdown output)
  try {
    const markdown = await fetchViaJina(url);

    const titleMatch = markdown.match(/^#\s+(.+)$/m);
    const title = titleMatch ? titleMatch[1] : new URL(url).hostname;

    return {
      title,
      content: markdown,
      metadata: { extraction_method: 'jina-reader' },
    };
  } catch {
    // Jina failed, fall through to readability
  }

  // Fallback: local readability (includes SSRF check)
  const article = await fetchViaReadability(url);

  return {
    title: article.title || new URL(url).hostname,
    content: `# ${article.title}\n\n${article.content}`,
    metadata: {
      author: article.author,
      extraction_method: 'readability',
    },
  };
}
