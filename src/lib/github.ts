// Build-time "last updated" lookup from the GitHub REST API. Server-side only:
// import it from page frontmatter, never from a client <script>. It reads
// `process.env` (never `import.meta.env` or a PUBLIC_ name) so the token can't
// reach the built site.
import { type Locale, locales } from './locales';

export type LastUpdated = {
  author: string;
  updatedAt: string;
  createdAt?: string;
  historyUrl: string;
};

type Deps = {
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
  warn: (message: string) => void;
};

const API = 'https://api.github.com';
const TIMEOUT_MS = 5000;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

type CommitItem = { commit?: { author?: { name?: unknown; date?: unknown } } };

/** A list call failed in a way that should stop all further lookups. */
class GitHubError extends Error {}

const trimmed = (value: string | undefined) => value?.trim() || undefined;

/** Reads the `rel="last"` URL out of a GitHub `Link` header. */
const lastPageUrl = (link: string | null) =>
  link?.match(/<([^>]+)>\s*;\s*rel="last"/)?.[1];

const validDate = (value: unknown) =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value))
    ? value
    : undefined;

/**
 * Creates a lookup with its own per-path cache and "give up" flag. After the
 * first failed list call it makes no more requests and warns exactly once.
 */
export function createLastUpdated({ env, fetch, warn }: Deps) {
  const token = trimmed(env.GITHUB_TOKEN);
  const owner = trimmed(env.GITHUB_OWNER) ?? trimmed(env.VERCEL_GIT_REPO_OWNER);
  const repo = trimmed(env.GITHUB_REPO) ?? trimmed(env.VERCEL_GIT_REPO_SLUG);
  const ref = trimmed(env.VERCEL_GIT_COMMIT_SHA);
  const cache = new Map<string, Promise<LastUpdated | undefined>>();
  let gaveUp = false;

  const get = async (url: string) => {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'tina-docs-astro',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new GitHubError(`HTTP ${response.status}`);
    const items: unknown = await response.json();
    if (!Array.isArray(items)) throw new GitHubError('unexpected response');
    return { items: items as CommitItem[], link: response.headers.get('link') };
  };

  const lookup = async (repoPath: string) => {
    if (gaveUp) return undefined;
    const query = new URLSearchParams({ path: repoPath, per_page: '1' });
    if (ref) query.set('sha', ref);
    try {
      const first = await get(
        `${API}/repos/${owner}/${repo}/commits?${query.toString().replaceAll('+', '%20')}`
      );
      if (first.items.length === 0) return undefined;
      const latest = first.items[0]?.commit?.author;
      const author = latest?.name;
      const updatedAt = validDate(latest?.date);
      if (typeof author !== 'string' || !author || !updatedAt) {
        throw new GitHubError('commit without author or date');
      }

      let createdAt: string | undefined = updatedAt;
      const lastUrl = lastPageUrl(first.link);
      if (lastUrl) {
        // Only follow the link to GitHub's API, so the token goes nowhere else.
        createdAt = undefined;
        try {
          if (new URL(lastUrl).origin === API) {
            const oldest = await get(lastUrl);
            createdAt = validDate(oldest.items[0]?.commit?.author?.date);
          }
        } catch {
          // Silent: the line still renders without a created date.
        }
      }

      const path = repoPath.split('/').map(encodeURIComponent).join('/');
      return {
        author,
        updatedAt,
        ...(createdAt && { createdAt }),
        historyUrl: `https://github.com/${owner}/${repo}/commits/${ref ?? 'HEAD'}/${path}`,
      };
    } catch (error) {
      gaveUp = true;
      const kind =
        error instanceof GitHubError
          ? error.message
          : error instanceof Error &&
              (error.name === 'TimeoutError' || error.name === 'AbortError')
            ? 'timeout'
            : error instanceof SyntaxError
              ? 'invalid JSON'
              : 'network error';
      warn(
        `[last-updated] GitHub lookup failed for ${owner}/${repo} (${kind}); skipping the "Last updated" line for the rest of this run.`
      );
      return undefined;
    }
  };

  /** Latest and first commit touching a docs page's source file, or undefined. */
  return function lastUpdatedOf(locale: Locale, relativePath: string) {
    if (!token || !owner || !repo) return Promise.resolve(undefined);
    const repoPath = `${locales[locale].dir}/${relativePath}`;
    let pending = cache.get(repoPath);
    if (!pending) {
      pending = lookup(repoPath);
      cache.set(repoPath, pending);
    }
    return pending;
  };
}

export const lastUpdatedOf = createLastUpdated({
  env: process.env,
  fetch: (...args) => fetch(...args),
  warn: (message) => console.warn(message),
});

const DAY = 86_400_000;

/**
 * "3 days ago" against `now`, in `locale`; `justNow` under a minute or in the
 * future. Defaults to English.
 */
export function relativeTime(
  date: Date | string,
  now: Date = new Date(),
  { locale = 'en', justNow = 'just now' } = {}
) {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
  const ms = now.getTime() - new Date(date).getTime();
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return justNow;
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return rtf.format(-hours, 'hour');
  const days = Math.floor(ms / DAY);
  if (days < 30) return rtf.format(-days, 'day');
  if (days < 365) return rtf.format(-Math.floor(days / 30), 'month');
  return rtf.format(-Math.floor(days / 365), 'year');
}

const dayOf = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** Tooltip for the history link: absolute UTC dates, one per line. */
export function historyTitle({
  createdAt,
  updatedAt,
}: Pick<LastUpdated, 'createdAt' | 'updatedAt'>) {
  const updated = `Last updated ${dayOf(updatedAt)}`;
  return createdAt ? `Created ${dayOf(createdAt)}\n${updated}` : updated;
}
