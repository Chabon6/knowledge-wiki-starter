/**
 * Threads post extractor
 *
 * Extraction chain (all within Tier 1, no browser needed):
 *   Tier 1a: ActivityJSON via ActivityPub protocol (Threads' native federation)
 *   Tier 1b: SSR JSON embedded in HTML <script data-sjs> tags
 *   Tier 1c: HTML og:meta extraction
 *   Tier 1d: Jina Reader API fallback
 *
 * Current status (2026-04):
 *   - Threads redirects non-authenticated requests to login page (auth-wall)
 *   - SSR JSON in the redirected page contains random feed data, not the target post
 *   - ActivityPub requires HTTP Signatures (server-to-server auth)
 *   - When all tiers fail with auth-wall, error message directs to Tier 3 playwright-cli skill
 *
 * When Tier 3 playwright-cli skill is used, the accessibility snapshot contains the full
 * post content + author replies (comments). The caller (Claude) should parse
 * the snapshot to extract structured text.
 */

import { assertPublicUrl, decodeHtmlEntities, isSafeImageUrl, safeReadText } from '../lib/security.mjs';

const TIMEOUT = 15_000;
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

/**
 * Parse HTML to find ActivityJSON link and og:meta tags.
 */
function parseHtmlMeta(html) {
  const metas = {};
  const metaRe = /<meta\s+(?:property|name)=["']([^"']+)["']\s+content=["']([^"']*)["'][^>]*>/gi;
  const metaRevRe = /<meta\s+content=["']([^"']*)["']\s+(?:property|name)=["']([^"']+)["'][^>]*>/gi;

  let m;
  while ((m = metaRe.exec(html)) !== null) {
    metas[m[1].toLowerCase()] = decodeHtmlEntities(m[2]);
  }
  while ((m = metaRevRe.exec(html)) !== null) {
    metas[m[2].toLowerCase()] = decodeHtmlEntities(m[1]);
  }

  // Find ActivityJSON link
  const linkRe = /<link\b[^>]*>/gi;
  let activityJsonHref = null;
  while ((m = linkRe.exec(html)) !== null) {
    const tag = m[0];
    if (/type=["']application\/activity\+json["']/i.test(tag)) {
      const hrefMatch = tag.match(/href=["']([^"']+)["']/i);
      if (hrefMatch) {
        activityJsonHref = decodeHtmlEntities(hrefMatch[1]);
      }
    }
  }

  return { metas, activityJsonHref };
}

function stripHtml(html) {
  return html.replace(/<[^>]+>/g, '').trim();
}

/**
 * Extract content from an ActivityPub JSON object.
 */
function parseActivityObject(obj) {
  if (!obj || typeof obj !== 'object') return null;

  let content = '';
  for (const key of ['content', 'summary', 'name']) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      content = stripHtml(decodeHtmlEntities(val));
      break;
    }
  }

  const author = obj.attributedTo || '';
  const authorName = typeof author === 'string'
    ? author.split('/').pop()
    : (author?.name || author?.preferredUsername || '');

  const images = [];
  const attachments = Array.isArray(obj.attachment) ? obj.attachment : [];
  for (const att of attachments) {
    if (typeof att === 'object' && att.url) {
      images.push(typeof att.url === 'string' ? att.url : att.url?.href);
    }
  }
  if (obj.image) {
    images.push(typeof obj.image === 'string' ? obj.image : obj.image?.url);
  }

  return {
    content,
    authorName,
    published: obj.published || '',
    images: images.filter(Boolean),
  };
}

/**
 * Recursively find ALL occurrences of a key in a deeply nested object.
 * Returns array of all matching values.
 */
function findAllKeys(obj, key, results = [], depth = 0) {
  if (depth > 20 || !obj || typeof obj !== 'object') return results;
  if (Array.isArray(obj[key])) results.push(obj[key]);
  for (const v of Object.values(obj)) {
    findAllKeys(v, key, results, depth + 1);
  }
  return results;
}

/**
 * Tier 1b: Extract post data from SSR JSON (<script data-sjs> tags).
 *
 * Threads embeds server-side rendered data as JSON in <script> tags with
 * the data-sjs attribute. The data contains "thread_items" arrays with
 * post content, user info, and engagement metrics.
 *
 * Note: As of 2026-04, auth-wall redirects mean the SSR data contains
 * random feed posts, not the target post. This tier is kept for future
 * compatibility if Threads relaxes its auth requirements.
 */
function extractFromSsrJson(html, targetUrl) {
  const scriptRe = /<script[^>]*data-sjs[^>]*>([\s\S]*?)<\/script>/g;
  let m;

  // Extract the post code from URL for matching
  const codeMatch = targetUrl.match(/\/post\/([A-Za-z0-9_-]+)/);
  const targetCode = codeMatch ? codeMatch[1] : null;

  while ((m = scriptRe.exec(html)) !== null) {
    const content = m[1];
    if (!content.includes('thread_items')) continue;

    try {
      const data = JSON.parse(content);
      // SSR JSON may contain multiple thread_items arrays:
      // - First array: main post
      // - Subsequent arrays: author replies / thread continuation
      const allThreadItemArrays = findAllKeys(data, 'thread_items');
      if (allThreadItemArrays.length === 0) continue;

      // Collect all posts across all thread_items arrays
      const posts = [];
      for (const threadItems of allThreadItemArrays) {
        for (const item of threadItems) {
          const post = item.post || {};
          const user = post.user || {};
          const caption = post.caption || {};
          const text = caption.text || '';
          if (!text) continue;

          posts.push({
            username: user.username || '',
            text,
            code: post.code || '',
            likeCount: post.like_count || 0,
            takenAt: post.taken_at || 0,
          });
        }
      }

      if (posts.length === 0) continue;

      // Check if any post matches the target URL's code
      const matchesTarget = targetCode && posts.some((p) => p.code === targetCode);
      if (!matchesTarget && targetCode) continue;

      // Build output: main post + author replies
      const mainUser = posts[0].username;
      const sections = [`# Threads post by @${mainUser}`, ''];

      for (const post of posts) {
        const isAuthorReply = post !== posts[0] && post.username === mainUser;
        if (isAuthorReply) {
          sections.push('', '---', `**@${post.username} (author reply):**`, '');
        }
        sections.push(post.text);
      }

      return {
        title: `Threads post by @${mainUser}: ${posts[0].text.slice(0, 80)}`,
        content: sections.join('\n') + '\n',
        metadata: {
          author: mainUser,
          extraction_method: 'ssr-json',
          like_count: String(posts[0].likeCount),
        },
      };
    } catch {
      // JSON parse failed, try next script
    }
  }

  return null;
}

/**
 * Fetch HTML and attempt all non-browser extraction methods.
 */
async function fetchHtml(url) {
  await assertPublicUrl(url);
  // Threads requires browser-like headers to return full SSR HTML with
  // embedded JSON data. Without Sec-Fetch-* and Accept-Encoding, it returns
  // a minimal SPA shell (~267KB) without thread_items data.
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7',
      'Accept-Encoding': 'gzip, deflate, br',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Sec-Fetch-User': '?1',
    },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) return null;
  return safeReadText(res);
}

/**
 * Jina Reader fallback.
 */
async function fetchViaJina(url) {
  const res = await fetch(`https://r.jina.ai/${url}`, {
    headers: { Accept: 'text/markdown' },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) return null;
  const text = await safeReadText(res);
  if (!text || text.length < 30) return null;
  return text;
}

/**
 * Detect auth-wall indicators in HTML.
 */
function isAuthWallHtml(html) {
  if (!html) return false;
  return html.includes('Log in or sign up')
    || html.includes('?error=invalid_post')
    || html.includes('login?show_choice_screen');
}

export async function extractThreads(url) {
  const html = await fetchHtml(url);
  if (!html) {
    throw new Error('Failed to fetch Threads URL');
  }

  const { metas, activityJsonHref } = parseHtmlMeta(html);
  const authWall = isAuthWallHtml(html);

  // Tier 1a: ActivityJSON (ActivityPub federation endpoint)
  // SSRF check: activityJsonHref is extracted from HTML <link> tag,
  // which could be injected by a malicious page.
  if (activityJsonHref) {
    try {
      await assertPublicUrl(activityJsonHref);
      const jsonRes = await fetch(activityJsonHref, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/activity+json, application/ld+json',
        },
        signal: AbortSignal.timeout(TIMEOUT),
      });
      if (jsonRes.ok) {
        const activityJson = JSON.parse(await safeReadText(jsonRes));
        const parsed = parseActivityObject(activityJson);
        if (parsed?.content) {
          const title = metas['og:title'] || `Threads post by @${parsed.authorName}`;
          const sections = [
            `# ${title}`,
            '',
            parsed.published ? `> ${parsed.published}` : '',
            '',
            parsed.content,
          ].filter((line) => line !== undefined);

          if (parsed.images.length > 0) {
            sections.push('', '---', '**Images:**');
            for (const img of parsed.images.filter(isSafeImageUrl)) sections.push(`- ${img}`);
          }

          return {
            title,
            content: sections.join('\n') + '\n',
            metadata: {
              author: parsed.authorName,
              extraction_method: 'activityjson',
              published: parsed.published,
            },
          };
        }
      }
    } catch {
      // ActivityJSON failed, continue to next tier
    }
  }

  // Tier 1b: SSR JSON from <script data-sjs> tags
  const ssrResult = extractFromSsrJson(html, url);
  if (ssrResult) return ssrResult;

  // Tier 1c: og:meta (only if not auth-walled)
  if (!authWall && metas['og:description']?.length > 20) {
    const ogTitle = metas['og:title'] || 'Threads post';
    return {
      title: ogTitle,
      content: `# ${ogTitle}\n\n${metas['og:description']}\n`,
      metadata: { extraction_method: 'og-meta' },
    };
  }

  // Tier 1d: Jina Reader (only if not auth-walled)
  if (!authWall) {
    const jinaContent = await fetchViaJina(url);
    if (jinaContent) {
      const isJinaAuthWall = jinaContent.includes('Log in or sign up')
        || jinaContent.includes('Post unavailable');
      if (!isJinaAuthWall) {
        const titleMatch = jinaContent.match(/^#\s+(.+)$/m);
        return {
          title: titleMatch ? titleMatch[1] : 'Threads post',
          content: jinaContent,
          metadata: { extraction_method: 'jina-reader' },
        };
      }
    }
  }

  // All tiers failed
  if (authWall) {
    throw new Error(
      '[auth-wall] Threads requires authentication for this post. '
      + 'Tier 1 extraction cannot bypass login. '
      + 'Use Tier 3 (playwright-cli skill) with browser session, then parse the '
      + 'accessibility snapshot for post content and author replies.',
    );
  }

  throw new Error(
    'All extraction methods failed for this Threads post. '
    + 'The post may be deleted or private. '
    + 'Try Tier 3 (playwright-cli skill) as last resort.',
  );
}
