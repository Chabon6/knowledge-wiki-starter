/**
 * Twitter/X tweet extractor
 *
 * Four-tier extraction chain (all free, no auth):
 *   Tier 1a: FxTwitter API (structured tweet data)
 *   Tier 1b: Twitter Syndication API (cdn.syndication.twimg.com)
 *   Tier 1c: fixupx.com (og:meta mirror proxy)
 *   Tier 1d: Jina Reader API (general web extraction)
 *
 * FxTwitter and Syndication may return 404 for some tweets or from
 * certain IPs. fixupx.com and Jina Reader provide broader coverage.
 */

import { decodeHtmlEntities, safeReadText } from '../lib/security.mjs';

const TWEET_ID_REGEX = /status\/(\d+)/;
const TIMEOUT = 15_000;

function extractTweetId(url) {
  const match = url.match(TWEET_ID_REGEX);
  if (!match) throw new Error(`Cannot extract tweet ID from: ${url}`);
  return match[1];
}

// --- Tier 1a: FxTwitter API ---

async function fetchViaFxTwitter(tweetId) {
  const res = await fetch(`https://api.fxtwitter.com/x/status/${tweetId}`, {
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) return null;
  const data = JSON.parse(await safeReadText(res));
  if (!data.tweet) return null;

  const t = data.tweet;
  return {
    text: t.text || '',
    author: t.author?.screen_name || '',
    authorName: t.author?.name || '',
    createdAt: t.created_at || '',
    likes: t.likes || 0,
    retweets: t.retweets || 0,
    replies: t.replies || 0,
    quote: t.quote?.text || null,
    method: 'fxtwitter',
  };
}

// --- Tier 1b: Twitter Syndication API ---

async function fetchViaSyndication(tweetId) {
  const res = await fetch(
    `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=x`,
    { signal: AbortSignal.timeout(TIMEOUT) },
  );
  if (!res.ok) return null;

  const data = JSON.parse(await safeReadText(res));
  const text = data.text || '';
  if (!text) return null;

  const user = data.user || {};
  const images = [];
  for (const photo of data.photos || []) {
    if (typeof photo === 'object' && photo.url) images.push(photo.url);
  }
  for (const media of data.mediaDetails || []) {
    if (typeof media === 'object') {
      const src = media.media_url_https || media.media_url;
      if (src) images.push(src);
    }
  }

  return {
    text,
    author: user.screen_name || '',
    authorName: user.name || '',
    createdAt: data.created_at || '',
    likes: data.favorite_count || 0,
    retweets: data.retweet_count || 0,
    replies: data.reply_count || 0,
    quote: data.quoted_tweet?.text || null,
    images,
    method: 'syndication',
  };
}

// --- Tier 1c: fixupx.com og:meta proxy ---

async function fetchViaFixupx(url) {
  const parsed = new URL(url);
  const fixupUrl = `https://fixupx.com${parsed.pathname}${parsed.search || ''}`;

  const res = await fetch(fixupUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; KnowledgeWikiBot/1.0)',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) return null;

  const html = await safeReadText(res);

  // Extract og:meta from HTML
  const metas = {};
  const re = /<meta\s+(?:property|name)=["']([^"']+)["']\s+content=["']([^"']*)["'][^>]*>/gi;
  const revRe = /<meta\s+content=["']([^"']*)["']\s+(?:property|name)=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) metas[m[1].toLowerCase()] = decodeHtmlEntities(m[2]);
  while ((m = revRe.exec(html)) !== null) metas[m[2].toLowerCase()] = decodeHtmlEntities(m[1]);

  const title = metas['og:title'] || '';
  const description = metas['og:description'] || '';
  if (!description || description.length < 10) return null;

  return {
    text: description,
    author: title.match(/@(\w+)/)?.[1] || '',
    authorName: title.replace(/\s*\(@\w+\)\s*$/, '').trim(),
    createdAt: '',
    likes: 0,
    retweets: 0,
    replies: 0,
    quote: null,
    images: metas['og:image'] ? [metas['og:image']] : [],
    method: 'fixupx',
  };
}

// --- Tier 1d: Jina Reader ---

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

// --- Format structured tweet data ---

function formatTweet(tweet, tweetId) {
  const sections = [
    `# Tweet by @${tweet.author}`,
    '',
    tweet.createdAt ? `> ${tweet.createdAt}` : '',
    '',
    tweet.text,
  ].filter((line) => line !== undefined);

  if (tweet.quote) {
    sections.push('', '---', '**Quoted tweet:**', '', tweet.quote);
  }

  if (tweet.images?.length > 0) {
    sections.push('', '---', '**Images:**');
    for (const img of tweet.images) {
      sections.push(`- ${img}`);
    }
  }

  const hasStats = tweet.likes || tweet.retweets || tweet.replies;
  if (hasStats) {
    sections.push(
      '', '---',
      `Likes: ${tweet.likes} | Retweets: ${tweet.retweets} | Replies: ${tweet.replies}`,
    );
  }

  return {
    title: `Tweet by @${tweet.author}: ${tweet.text.slice(0, 80)}`,
    content: sections.join('\n') + '\n',
    metadata: {
      author: tweet.authorName,
      tweet_id: tweetId,
      extraction_method: tweet.method,
    },
  };
}

// --- Main export ---

export async function extractTweet(url) {
  const tweetId = extractTweetId(url);

  // Tier 1a: FxTwitter (best structured data)
  try {
    const tweet = await fetchViaFxTwitter(tweetId);
    if (tweet) return formatTweet(tweet, tweetId);
  } catch { /* fall through */ }

  // Tier 1b: Syndication API (Twitter's own embed endpoint)
  try {
    const tweet = await fetchViaSyndication(tweetId);
    if (tweet) return formatTweet(tweet, tweetId);
  } catch { /* fall through */ }

  // Tier 1c: fixupx.com (og:meta proxy mirror)
  try {
    const tweet = await fetchViaFixupx(url);
    if (tweet) return formatTweet(tweet, tweetId);
  } catch { /* fall through */ }

  // Tier 1d: Jina Reader (general web extraction)
  try {
    const jinaContent = await fetchViaJina(url);
    if (jinaContent) {
      const titleMatch = jinaContent.match(/^#\s+(.+)$/m);
      return {
        title: titleMatch ? titleMatch[1] : `Tweet ${tweetId}`,
        content: jinaContent,
        metadata: { tweet_id: tweetId, extraction_method: 'jina-reader' },
      };
    }
  } catch { /* fall through */ }

  throw new Error(
    'All extraction methods failed for this tweet. '
    + 'The tweet may be deleted, protected, or all APIs are blocked from this IP. '
    + 'Try Tier 3 (playwright-cli skill) as last resort.',
  );
}
