import { existsSync, readFileSync } from 'node:fs';

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

/** Compares "1.2.3" style versions (a leading "v" is ignored). Returns -1, 0 or 1. */
export function compareVersions(a, b) {
  const parse = (v) => String(v).replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0) ? 1 : -1;
  return 0;
}

const CACHE_MS = 60 * 60_000;
// Docker creates this file in every container
const IN_DOCKER = existsSync('/.dockerenv');

/**
 * Checks GitHub for new releases and installs them through Watchtower.
 * Watchtower pulls the new image and restarts this container; this process doesn't touch Docker itself.
 */
export function createUpdater({ repo, githubToken, watchtowerUrl, watchtowerToken }) {
  let cache = null; // { at, result }
  let updating = null; // when an update was started

  async function latest(force = false) {
    if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.result;
    // The list holds every release, so the admin area can show the whole changelog
    const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=50`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'notalo-update-check',
        ...(githubToken ? { Authorization: `Bearer ${githubToken}` } : {}),
      },
      signal: AbortSignal.timeout(10_000),
    });
    let result;
    if (res.status === 401) {
      throw new Error('GitHub refused UPDATE_GITHUB_TOKEN. Create a new one with read access to the repository.');
    } else if (res.status === 404) {
      // A private repository GitHub won't show without a token
      result = { release: null, history: [], hidden: !githubToken };
    } else if (!res.ok) {
      throw new Error(`GitHub answered ${res.status}. Try again later.`);
    } else {
      const list = await res.json();
      // Drafts are releases whose image is still building; a token with write access sees them too
      const history = (Array.isArray(list) ? list : [])
        .filter((r) => !r.draft && !r.prerelease)
        .map((r) => ({
          version: String(r.tag_name).replace(/^v/i, ''),
          name: r.name || r.tag_name,
          notes: String(r.body ?? '').slice(0, 20_000),
          url: r.html_url,
          publishedAt: r.published_at,
        }))
        .sort((a, b) => compareVersions(b.version, a.version));
      result = { release: history[0] ?? null, history, hidden: !githubToken && !history.length };
    }
    cache = { at: Date.now(), result };
    return result;
  }

  return {
    canInstall: !!(watchtowerUrl && watchtowerToken),
    async status({ force = false } = {}) {
      const { release, history = [], hidden = false } = await latest(force);
      return {
        current: VERSION,
        repo,
        release,
        history,
        updateAvailable: !!release && compareVersions(release.version, VERSION) > 0,
        // GitHub found nothing and no token is set: maybe a private repository
        maybePrivate: hidden,
        canInstall: !!(watchtowerUrl && watchtowerToken),
        docker: IN_DOCKER,
        updating: updating && Date.now() - updating < 10 * 60_000 ? updating : null,
        checkedAt: cache?.at ?? null,
      };
    },
    /** Asks Watchtower to pull the newest image and restart. */
    async install() {
      if (!watchtowerUrl || !watchtowerToken) throw new Error('One-click updates need Watchtower. See the Docker section of the README.');
      const res = await fetch(`${watchtowerUrl}/v1/update`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${watchtowerToken}` },
        // Watchtower answers when it's done; the restart may end this process before that
        signal: AbortSignal.timeout(15_000),
      }).catch((err) => {
        if (err.name === 'TimeoutError') return { ok: true, status: 202 };
        throw new Error(`Could not reach Watchtower at ${watchtowerUrl}: ${err.message}`);
      });
      if (res.status === 401) throw new Error('Watchtower refused the token. Check WATCHTOWER_TOKEN in both places.');
      if (res.status === 429) throw new Error('Watchtower is already updating. Try again in a minute.');
      if (!res.ok) throw new Error(`Watchtower answered ${res.status}.`);
      // A finished answer means Notalo was not replaced, otherwise this process would have stopped
      const summary = res.json ? (await res.json().catch(() => null))?.summary : null;
      if (summary?.failed > 0 || summary?.scan_failed) throw new Error('Watchtower could not update Notalo. Check the Watchtower logs.');
      if (summary?.skipped > 0 && !summary.updated) throw new Error('Watchtower could not download the new image. Check GHCR_USER and GHCR_TOKEN (a classic token with read:packages), then redeploy so Watchtower gets them.');
      if (summary && summary.updated === 0) throw new Error('Watchtower found no newer image yet. The release image may still be building; try again in a few minutes.');
      updating = Date.now();
      return { started: true };
    },
  };
}
