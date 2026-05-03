/**
 * YouTube transcript extractor
 *
 * Zero-dependency implementation using YouTube Innertube API.
 * Strategy: Android client API -> Web page fallback.
 * Based on reverse-engineered approach from youtube-transcript package.
 */

const VIDEO_ID_REGEX = /(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/;
const INNERTUBE_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const CLIENT_VERSION = '20.10.38';
const ANDROID_UA = `com.google.android.youtube/${CLIENT_VERSION} (Linux; U; Android 14)`;
const WEB_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_4) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/85.0.4183.83 Safari/537.36,gzip(gfe)';
const TIMEOUT = 15_000;

function extractVideoId(url) {
  if (url.length === 11 && /^[\w-]+$/.test(url)) return url;
  const match = url.match(VIDEO_ID_REGEX);
  if (!match) throw new Error(`Cannot extract video ID from: ${url}`);
  return match[1];
}

/**
 * Fetch metadata via oEmbed (free, no API key).
 */
async function fetchMetadata(url) {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

/**
 * Try Android client Innertube API first (more reliable for captions).
 */
async function fetchCaptionTracksViaInnerTube(videoId) {
  const res = await fetch(INNERTUBE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': ANDROID_UA },
    body: JSON.stringify({
      context: { client: { clientName: 'ANDROID', clientVersion: CLIENT_VERSION } },
      videoId,
    }),
    signal: AbortSignal.timeout(TIMEOUT),
  });

  if (!res.ok) return null;
  const data = await res.json();
  return data?.captions?.playerCaptionsTracklistRenderer?.captionTracks || null;
}

/**
 * Fallback: parse web page for caption tracks.
 */
async function fetchCaptionTracksViaWebPage(videoId) {
  const res = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
    headers: { 'User-Agent': WEB_UA },
    signal: AbortSignal.timeout(TIMEOUT),
  });

  if (!res.ok) throw new Error(`YouTube page returned ${res.status}`);
  const html = await res.text();

  if (html.includes('class="g-recaptcha"')) {
    throw new Error('YouTube requires CAPTCHA - too many requests from this IP');
  }

  // Parse ytInitialPlayerResponse from inline script
  const marker = 'var ytInitialPlayerResponse = ';
  const start = html.indexOf(marker);
  if (start === -1) throw new Error('Cannot find player response in page');

  const jsonStart = start + marker.length;
  let depth = 0;
  for (let i = jsonStart; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}') {
      depth--;
      if (depth === 0) {
        try {
          const player = JSON.parse(html.slice(jsonStart, i + 1));
          return player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Download and parse caption XML to transcript segments.
 */
async function fetchTranscriptFromTrack(track) {
  // Validate URL is from youtube.com
  const trackUrl = new URL(track.baseUrl);
  if (!trackUrl.hostname.endsWith('.youtube.com')) {
    throw new Error('Caption track URL is not from youtube.com');
  }

  const res = await fetch(track.baseUrl, {
    headers: { 'User-Agent': WEB_UA },
    signal: AbortSignal.timeout(TIMEOUT),
  });

  if (!res.ok) throw new Error(`Caption fetch returned ${res.status}`);
  const xml = await res.text();

  // Try new format first: <p t="ms" d="ms"><s>text</s></p>
  const segments = [];
  const pRegex = /<p\s+t="(\d+)"\s+d="(\d+)"[^>]*>([\s\S]*?)<\/p>/g;
  let match;

  while ((match = pRegex.exec(xml)) !== null) {
    const offset = parseInt(match[1], 10);
    const duration = parseInt(match[2], 10);
    const inner = match[3];

    // Extract text from <s> tags or raw content
    let text = '';
    const sRegex = /<s[^>]*>([^<]*)<\/s>/g;
    let sMatch;
    while ((sMatch = sRegex.exec(inner)) !== null) {
      text += sMatch[1];
    }
    if (!text) text = inner.replace(/<[^>]+>/g, '');
    text = decodeXmlEntities(text).trim();

    if (text) {
      segments.push({ text, offset, duration });
    }
  }

  if (segments.length > 0) return segments;

  // Fallback: old format <text start="sec" dur="sec">text</text>
  const textRegex = /<text start="([^"]*)" dur="([^"]*)">([^<]*)<\/text>/g;
  while ((match = textRegex.exec(xml)) !== null) {
    const offset = Math.round(parseFloat(match[1]) * 1000);
    const duration = Math.round(parseFloat(match[2]) * 1000);
    const text = decodeXmlEntities(match[3]).trim();
    if (text) {
      segments.push({ text, offset, duration });
    }
  }

  return segments;
}

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

export async function extractYouTube(url) {
  const videoId = extractVideoId(url);
  const canonicalUrl = `https://youtube.com/watch?v=${videoId}`;

  // Try Innertube first, then web page
  let tracks = await fetchCaptionTracksViaInnerTube(videoId);
  if (!tracks || tracks.length === 0) {
    tracks = await fetchCaptionTracksViaWebPage(videoId);
  }

  if (!tracks || tracks.length === 0) {
    throw new Error('No transcript available for this video (no captions found)');
  }

  // Prefer the first track (usually default language)
  const segments = await fetchTranscriptFromTrack(tracks[0]);

  if (!segments || segments.length === 0) {
    throw new Error('Transcript track found but no content could be parsed');
  }

  // Fetch metadata in parallel (non-blocking)
  const meta = await fetchMetadata(canonicalUrl);

  // Format transcript with timestamps
  const lines = segments.map((seg) => {
    const totalSec = Math.floor(seg.offset / 1000);
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    return `[${mm}:${ss}] ${seg.text}`;
  });

  const title = meta.title || 'YouTube Video';

  const content = [
    `# ${title}`,
    '',
    `> Source: ${canonicalUrl}`,
    meta.author_name ? `> Channel: ${meta.author_name}` : null,
    `> Available caption tracks: ${tracks.map((t) => t.languageCode).join(', ')}`,
    '',
    '## Transcript',
    '',
    ...lines,
    '',
  ].filter((line) => line !== null).join('\n');

  return {
    title,
    content,
    metadata: {
      video_id: videoId,
      author: meta.author_name || '',
      segments: segments.length,
      language: tracks[0].languageCode || '',
    },
  };
}
