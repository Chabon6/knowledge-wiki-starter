/**
 * Shared security utilities for content extraction.
 *
 * Provides: SSRF prevention, response size limiting, YAML sanitization.
 */

import { Resolver } from 'node:dns/promises';
import { resolve, relative, isAbsolute } from 'node:path';

// --- SSRF Prevention ---

const PRIVATE_IP_RANGES = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^0\./,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
  /^fd[0-9a-f]{2}:/i,
];

const ALLOWED_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'youtu.be',
  'api.fxtwitter.com', 'cdn.syndication.twimg.com', 'fixupx.com',
  'r.jina.ai',
  'threads.net', 'www.threads.net', 'threads.com', 'www.threads.com',
  'www.facebook.com', 'facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch', 'fb.com',
  'api.github.com', 'raw.githubusercontent.com', 'github.com',
  'export.arxiv.org', 'arxiv.org',
]);

/**
 * Validate URL is not targeting private/internal networks.
 * For known-safe hosts (YouTube, GitHub, etc.), skip DNS resolution.
 */
export async function assertPublicUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  const hostname = parsed.hostname.toLowerCase();

  // Known-safe API hosts: skip DNS resolution
  if (ALLOWED_HOSTS.has(hostname)) return;

  // For unknown hosts: resolve DNS and check for private IPs
  const resolver = new Resolver();
  resolver.setServers(['8.8.8.8', '1.1.1.1']);

  // Resolve both IPv4 and IPv6 to prevent dual-stack SSRF bypass
  const [v4result, v6result] = await Promise.allSettled([
    resolver.resolve4(hostname),
    resolver.resolve6(hostname),
  ]);
  const addresses = [
    ...(v4result.status === 'fulfilled' ? v4result.value : []),
    ...(v6result.status === 'fulfilled' ? v6result.value : []),
  ];
  if (addresses.length === 0) {
    throw new Error(`DNS resolution failed for ${hostname}`);
  }

  for (const addr of addresses) {
    if (PRIVATE_IP_RANGES.some((re) => re.test(addr))) {
      throw new Error(`SSRF blocked: ${hostname} resolves to private IP ${addr}`);
    }
  }
}

// --- Response Size Limiting ---

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Read fetch response body with size limit.
 */
export async function safeReadText(res, maxBytes = DEFAULT_MAX_BYTES) {
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      reader.cancel();
      throw new Error(`Response exceeded ${maxBytes} bytes limit`);
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  return new TextDecoder().decode(combined);
}

// --- HTML Entity Decoding ---

/**
 * Decode common HTML entities in attribute values.
 * Shared across extractors for og:meta and ActivityJSON parsing.
 */
export function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Validate a URL has https: protocol (for image URLs from untrusted sources).
 */
export function isSafeImageUrl(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

// --- YAML Sanitization ---

/**
 * Sanitize a value for safe YAML frontmatter insertion.
 * Removes newlines, escapes quotes.
 */
export function sanitizeYamlValue(value) {
  return String(value)
    .replace(/\r?\n/g, ' ')
    .replace(/\r/g, ' ')
    .replace(/"/g, '\\"')
    .trim();
}

// --- Output Path Validation ---

/**
 * Validate output path is within allowed directory.
 */
export function validateOutputPath(rawPath, allowedDir) {
  const resolved = resolve(rawPath);
  const rel = relative(allowedDir, resolved);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`Output path must be within ${allowedDir}`);
  }
  return resolved;
}
