/**
 * Facebook public post extractor
 *
 * Extraction chain (all within Tier 1, no browser needed):
 *   Tier 1a: SSR JSON from <script data-sjs> tags (GraphQL result data)
 *   Tier 1b: og:meta extraction (og:title, og:description, og:image)
 *   Tier 1c: Jina Reader API fallback
 *
 * Current status (2026-04):
 *   - Public Page posts: SSR JSON works, contains creation_story.message.text
 *   - Personal profile posts: auth-walled, GraphQL returns null
 *   - fb.watch URLs redirect to facebook.com (handled by fetch redirect)
 *   - pfbid format URLs may return 500 from Facebook; numeric post IDs are more reliable
 *   - Embed plugin (/plugins/post.php) is deprecated
 *   - oEmbed API requires access token (not free)
 *
 * When all tiers fail with auth-wall, error message directs to Tier 3 playwright-cli skill.
 */

import { assertPublicUrl, decodeHtmlEntities, isSafeImageUrl, safeReadText } from '../lib/security.mjs';

const TIMEOUT = 15_000;
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

// --- HTML Parsing ---

/**
 * Parse HTML for og:meta tags.
 */
function parseOgMeta(html) {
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

  return metas;
}

// --- SSR JSON Extraction ---

/**
 * Recursively find all GraphQL result.data objects in nested __bbox structures.
 * Facebook embeds GraphQL responses deep in require -> __bbox -> require chains.
 */
function findResultData(obj, depth = 0, results = []) {
  if (depth > 20 || !obj || typeof obj !== 'object') return results;

  if (obj.result?.data && typeof obj.result.data === 'object') {
    results.push(obj.result.data);
  }

  for (const v of Object.values(obj)) {
    if (typeof v === 'object') {
      findResultData(v, depth + 1, results);
    }
  }

  return results;
}

/**
 * Tier 1a: Extract post data from SSR JSON (<script data-sjs> tags).
 *
 * Facebook embeds server-side rendered GraphQL data in <script data-sjs> tags.
 * Public Page posts contain `creation_story.message.text` with the full post
 * content, plus `owner`, `title`, and `feedback` (reaction counts).
 *
 * Personal profile posts return null in the GraphQL result data (auth-walled).
 */
function extractFromSsrJson(html) {
  const scriptRe = /<script[^>]*data-sjs[^>]*>([\s\S]*?)<\/script>/g;
  let m;

  while ((m = scriptRe.exec(html)) !== null) {
    const content = m[1];
    if (content.length < 1000 || !content.includes('"message"')) continue;

    try {
      const data = JSON.parse(content);
      const resultDatas = findResultData(data);

      for (const rd of resultDatas) {
        const story = rd.creation_story;
        if (!story?.message?.text) continue;

        const text = story.message.text;
        const titleObj = rd.title;
        const postTitle = typeof titleObj === 'object' && titleObj?.text
          ? titleObj.text
          : '';

        // Extract owner/author info
        const owner = rd.owner || {};
        const pageName = owner.owner_as_page?.name || owner.name || '';

        // Extract engagement metrics
        const feedback = rd.feedback || {};
        const reactionCount = feedback.reaction_count?.count || 0;
        const reactionStr = feedback.i18n_reaction_count || '';

        const displayTitle = postTitle
          || (pageName ? `${pageName} Facebook post` : 'Facebook post');

        const sections = [
          `# ${displayTitle}`,
          '',
          pageName ? `**${pageName}**` : undefined,
          '',
          text,
        ].filter((line) => line !== undefined);

        if (reactionCount > 0) {
          sections.push('', '---', `Reactions: ${reactionStr || reactionCount}`);
        }

        return {
          title: `${displayTitle}: ${text.slice(0, 80)}`,
          content: sections.join('\n') + '\n',
          metadata: {
            author: pageName,
            extraction_method: 'ssr-json',
            reaction_count: reactionCount > 0 ? String(reactionCount) : '',
          },
        };
      }
    } catch {
      // JSON parse failed, try next script tag
    }
  }

  return null;
}

// --- Auth-Wall Detection ---

/**
 * Detect auth-wall indicators in HTML.
 * Auth-walled pages have generic title "Facebook" with no og:meta,
 * and login-related data in SSR JSON.
 */
function isAuthWallHtml(html, metas) {
  if (!html) return false;

  const hasOgContent = metas['og:description'] && metas['og:description'].length > 20;

  const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
  const genericTitle = titleMatch && titleMatch[1].trim() === 'Facebook';

  const hasLoginIndicators = html.includes('login_post_uri')
    || html.includes('"USER_ID":"0"');

  return genericTitle && !hasOgContent && hasLoginIndicators;
}

// --- Fetch Helpers ---

/**
 * Fetch HTML with browser-like headers.
 */
async function fetchHtml(url) {
  await assertPublicUrl(url);
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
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
  await assertPublicUrl(url);
  const res = await fetch(`https://r.jina.ai/${url}`, {
    headers: { Accept: 'text/markdown' },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) return null;
  const text = await safeReadText(res);
  if (!text || text.length < 30) return null;
  return text;
}

// --- Main Export ---

export async function extractFacebook(url) {
  const html = await fetchHtml(url);
  if (!html) {
    throw new Error('Failed to fetch Facebook URL');
  }

  const metas = parseOgMeta(html);
  const authWall = isAuthWallHtml(html, metas);

  // Tier 1a: SSR JSON from <script data-sjs> tags
  const ssrResult = extractFromSsrJson(html);
  if (ssrResult) return ssrResult;

  // Tier 1b: og:meta (only if not auth-walled, requires meaningful description)
  if (!authWall && metas['og:description']?.length > 20) {
    const ogTitle = metas['og:title'] || 'Facebook post';
    return {
      title: ogTitle,
      content: `# ${ogTitle}\n\n${metas['og:description']}\n`,
      metadata: {
        extraction_method: 'og-meta',
        og_image: isSafeImageUrl(metas['og:image'] || '') ? metas['og:image'] : '',
      },
    };
  }

  // Tier 1c: Jina Reader (only if not auth-walled)
  if (!authWall) {
    try {
      const jinaContent = await fetchViaJina(url);
      if (jinaContent) {
        const isJinaAuthWall = jinaContent.includes('content isn\'t available')
          || jinaContent.includes('Log in or sign up')
          || jinaContent.includes('CAPTCHA');
        if (!isJinaAuthWall) {
          const titleMatch = jinaContent.match(/^#\s+(.+)$/m);
          return {
            title: titleMatch ? titleMatch[1] : 'Facebook post',
            content: jinaContent,
            metadata: { extraction_method: 'jina-reader' },
          };
        }
      }
    } catch { /* fall through */ }
  }

  // All tiers failed
  if (authWall) {
    throw new Error(
      '[auth-wall] Facebook requires authentication for this post. '
      + 'Public Page posts work; personal profile posts are auth-walled. '
      + 'Use Tier 3 (playwright-cli skill) with browser session for private posts.',
    );
  }

  throw new Error(
    'All extraction methods failed for this Facebook post. '
    + 'The post may be deleted, private, or from a personal profile. '
    + 'Try Tier 3 (playwright-cli skill) as last resort.',
  );
}
