/**
 * GitHub content extractor
 *
 * Tier 1: GitHub raw content API (free, no auth for public repos)
 * Extracts README, file content, or repo overview.
 */

import { safeReadText } from '../lib/security.mjs';

const GH_TIMEOUT = 10_000;
const SAFE_PATH_RE = /^[\w.\-/]+$/;

// Match: github.com/owner/repo[/tree|blob/branch/path]
const GH_REGEX = /github\.com\/([\w.-]+)\/([\w.-]+)(?:\/(tree|blob)\/([\w.-]+)\/(.+))?/;

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { Accept: 'application/vnd.github.v3+json' },
    signal: AbortSignal.timeout(GH_TIMEOUT),
  });
  if (!res.ok) throw new Error(`GitHub API returned ${res.status}`);
  return res.json();
}

async function fetchRaw(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(GH_TIMEOUT),
  });
  if (!res.ok) throw new Error(`GitHub raw fetch returned ${res.status}`);
  return safeReadText(res);
}

export async function extractGitHub(url) {
  const match = url.match(GH_REGEX);
  if (!match) throw new Error(`Cannot parse GitHub URL: ${url}`);

  const [, owner, repo, refType, branch, path] = match;

  // If URL points to a specific file, fetch that
  if (refType === 'blob' && path) {
    if (!SAFE_PATH_RE.test(path)) {
      throw new Error(`Invalid GitHub file path: ${path}`);
    }
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`;
    const content = await fetchRaw(rawUrl);

    return {
      title: `${owner}/${repo}: ${path}`,
      content: `# ${owner}/${repo}\n\n## ${path}\n\n\`\`\`\n${content}\n\`\`\`\n`,
      metadata: { owner, repo, file: path },
    };
  }

  // Otherwise fetch repo info + README
  const [repoInfo, readme] = await Promise.allSettled([
    fetchJson(`https://api.github.com/repos/${owner}/${repo}`),
    fetchRaw(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.md`)
      .catch(() => fetchRaw(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/readme.md`))
      .catch(() => fetchRaw(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.rst`))
      .catch(() => '(No README found)'),
  ]);

  const info = repoInfo.status === 'fulfilled' ? repoInfo.value : {};
  const readmeText = readme.status === 'fulfilled' ? readme.value : '(No README found)';

  const sections = [
    `# ${info.full_name || `${owner}/${repo}`}`,
    '',
    info.description ? `> ${info.description}` : null,
    '',
    `- Stars: ${info.stargazers_count ?? 'N/A'}`,
    `- Language: ${info.language ?? 'N/A'}`,
    `- License: ${info.license?.spdx_id ?? 'N/A'}`,
    `- Last updated: ${info.updated_at?.slice(0, 10) ?? 'N/A'}`,
    '',
    '## README',
    '',
    readmeText,
    '',
  ].filter((line) => line !== null).join('\n');

  return {
    title: info.full_name || `${owner}/${repo}`,
    content: sections,
    metadata: {
      owner,
      repo,
      stars: info.stargazers_count,
      language: info.language,
    },
  };
}
