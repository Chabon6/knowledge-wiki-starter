#!/usr/bin/env node
/**
 * knowledge-wiki content extraction CLI
 *
 * Usage:
 *   node extract.mjs <url> [--output <path>] [--type <type>]
 *
 * Supported types (auto-detected from URL):
 *   youtube, twitter, threads, facebook, article, pdf, github, arxiv
 *
 * Three-tier strategy:
 *   Tier 1: Platform-specific API/npm (this script)
 *   Tier 2: NotebookLM (external, fallback)
 *   Tier 3: playwright-cli skill (~/.claude/skills/playwright-cli/, last resort)
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { assertPublicUrl, sanitizeYamlValue, validateOutputPath } from './lib/security.mjs';
import { extractYouTube } from './extractors/youtube.mjs';
import { extractTweet } from './extractors/twitter.mjs';
import { extractThreads } from './extractors/threads.mjs';
import { extractFacebook } from './extractors/facebook.mjs';
import { extractArticle } from './extractors/article.mjs';
import { extractPdf } from './extractors/pdf.mjs';
import { extractGitHub } from './extractors/github.mjs';
import { extractArxiv } from './extractors/arxiv.mjs';

// --- URL type detection ---

const TYPE_PATTERNS = [
  { type: 'youtube', test: (u) => /(?:youtube\.com\/watch|youtu\.be\/|youtube\.com\/shorts\/)/.test(u) },
  { type: 'twitter', test: (u) => /(?:twitter\.com|x\.com)\/\w+\/status\//.test(u) },
  { type: 'threads', test: (u) => /threads\.(?:net|com)\//.test(u) },
  { type: 'facebook', test: (u) => /(?:facebook\.com|fb\.watch|fb\.com)\//.test(u) },
  { type: 'github', test: (u) => /github\.com\/[\w.-]+\/[\w.-]+/.test(u) },
  { type: 'arxiv', test: (u) => /arxiv\.org\/(?:abs|pdf)\//.test(u) },
  { type: 'pdf', test: (u) => /\.pdf(?:\?|$)/i.test(u) },
];

function detectType(url) {
  for (const { type, test } of TYPE_PATTERNS) {
    if (test(url)) return type;
  }
  return 'article';
}

// --- Extractors map ---

const VALID_TYPES = new Set(['youtube', 'twitter', 'threads', 'facebook', 'article', 'pdf', 'github', 'arxiv']);

const EXTRACTORS = {
  youtube: extractYouTube,
  twitter: extractTweet,
  threads: extractThreads,
  facebook: extractFacebook,
  article: extractArticle,
  pdf: extractPdf,
  github: extractGitHub,
  arxiv: extractArxiv,
};

// --- Output path default allowed directory ---

const DEFAULT_OUTPUT_DIR = resolve(process.env.WIKI_DIR || '.', 'raw', 'articles');

// --- Main ---

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help')) {
    console.log('Usage: node extract.mjs <url> [--output <path>] [--type <type>]');
    console.log(`Types: ${[...VALID_TYPES].join(', ')}`);
    process.exit(0);
  }

  const url = args.find((a) => !a.startsWith('--'));
  if (!url) {
    console.error('Error: URL is required');
    process.exit(1);
  }

  // Validate URL format
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http/https URLs are supported');
    }
  } catch (err) {
    console.error(`Error: Invalid URL - ${err.message}`);
    process.exit(1);
  }

  // SSRF prevention: block private/internal IPs
  try {
    await assertPublicUrl(url);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  const typeIdx = args.indexOf('--type');
  const type = typeIdx !== -1 ? args[typeIdx + 1] : detectType(url);

  // Validate type against whitelist (no user input reflection)
  if (!VALID_TYPES.has(type)) {
    console.error(`Error: Unknown type. Supported: ${[...VALID_TYPES].join(', ')}`);
    process.exit(1);
  }

  // Validate output path (path traversal prevention)
  const outputIdx = args.indexOf('--output');
  let outputPath = null;
  if (outputIdx !== -1) {
    try {
      outputPath = validateOutputPath(args[outputIdx + 1], DEFAULT_OUTPUT_DIR);
    } catch (err) {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    }
  }

  const extractor = EXTRACTORS[type];

  try {
    const result = await extractor(url);
    const output = formatOutput(result, url, type);

    if (outputPath) {
      writeFileSync(outputPath, output, 'utf-8');
      console.log(`OK: Saved to ${outputPath} (${output.length} chars)`);
    } else {
      process.stdout.write(output);
    }
  } catch (err) {
    console.error(`EXTRACT_ERROR [${type}]: ${err.message}`);
    process.exit(2);
  }
}

function formatOutput(result, url, type) {
  const now = new Date().toISOString().slice(0, 10);
  const frontmatter = [
    '---',
    `source_url: "${sanitizeYamlValue(url)}"`,
    `fetched: ${now}`,
    `content_type: ${type}`,
    `title: "${sanitizeYamlValue(result.title || '')}"`,
  ];

  if (result.metadata) {
    for (const [key, value] of Object.entries(result.metadata)) {
      if (value != null && value !== '') {
        frontmatter.push(`${key}: "${sanitizeYamlValue(value)}"`);
      }
    }
  }

  frontmatter.push('---', '');
  return frontmatter.join('\n') + (result.content || '');
}

main();
