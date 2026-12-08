import { QueryType } from 'discord-player';
import { searchWithFallback } from './utils.js';

// How many songs Auto DJ keeps lined up, so listeners can see (and veto) what's next
const LOOKAHEAD = 2;
// Songs and artists Auto DJ avoids repeating
const RECENT_TRACKS = 150;
const RECENT_ARTISTS = 4;
// Skip mixes, full albums and very short clips
const MIN_MS = 60_000;
const MAX_MS = 10 * 60_000;
// (YouTube often leaves out the length of related videos, so titles have to give these away)
const NOT_A_SONG = /\b(full album|mix|megamix|playlist|compilation|\d+\s*(hour|hr|h)s?|non[- ]?stop|live stream|reaction|tutorial|karaoke|songs|hits|24\s*\/\s*7|best of|top \d+|of all time|music for|for (studying|sleep|sleeping|relaxing|work))\b/i;

const isYouTube = (url) => /(^https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(url ?? '');

// "Song (Official Video) [4K]" and "song - topic" count as the same song
function songKey(t) {
  const clean = (s) => String(s ?? '')
    .toLowerCase()
    .replace(/[([{].*?[)\]}]/g, ' ')
    .replace(/\b(official|music|lyric|lyrics|video|audio|hd|4k|visualizer|remaster(ed)?|explicit)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return `${clean(t.author).replace(/ topic$/, '')}|${clean(t.cleanTitle || t.title)}`;
}
const artistKey = (t) => String(t.author ?? '').toLowerCase().replace(/\s*-\s*topic$/, '').replace(/vevo$/, '').trim();

/**
 * Auto DJ: keeps the music going by lining up songs that fit what's been playing.
 *
 * Unlike a plain "play something similar when the queue is empty", it
 * - keeps a couple of picks visible in the queue, so they can be skipped or removed in advance,
 * - draws from several recent songs (not just the last one), favouring what people added themselves,
 * - avoids repeats and the same artist back-to-back,
 * - always lets songs people add jump ahead of its own picks.
 */
export function createAutoDj(player) {
  const guilds = new Map(); // guildId -> { enabled, vibe, round, timer, busy, recentArtists }
  const picks = new Map(); // trackId -> why it was picked ("because you played …")

  const stateOf = (id) => guilds.get(id);
  const isPick = (track) => picks.has(track?.id);

  function remember(trackId, because) {
    picks.set(trackId, because);
    if (picks.size > 500) picks.delete(picks.keys().next().value);
  }

  // Songs to base the next picks on: the current one first, then recent ones people chose
  function seedsFor(queue) {
    const recent = [queue.currentTrack, ...queue.history.tracks.toArray().slice(0, 8)].filter(Boolean);
    const chosen = recent.filter((t) => !isPick(t));
    const ordered = [...new Set([...recent.slice(0, 1), ...chosen, ...recent])];
    return ordered.slice(0, 4);
  }

  async function related(seed, queue) {
    let source = seed;
    // Related songs come from YouTube, so find a YouTube match for Spotify/SoundCloud songs first
    if (!isYouTube(seed.url)) {
      const found = await player.search(`${seed.author} ${seed.cleanTitle || seed.title}`, { searchEngine: QueryType.YOUTUBE_SEARCH }).catch(() => null);
      source = found?.tracks?.[0];
    }
    if (source?.extractor?.getRelatedTracks) {
      const res = await source.extractor.getRelatedTracks(source, queue.history).catch(() => null);
      if (res?.tracks?.length) return res.tracks;
    }
    // Fallback: more from the same artist
    const res = await player.search(seed.author, { searchEngine: QueryType.YOUTUBE_SEARCH }).catch(() => null);
    return res?.tracks ?? [];
  }

  // Related videos often come without their length; look the video up to get it
  async function withDetails(track) {
    if (track.durationMS) return track;
    const res = await player.search(track.url, { searchEngine: QueryType.YOUTUBE_VIDEO }).catch(() => null);
    return res?.tracks?.[0] ?? track;
  }
  const rightLength = (t) => !t.durationMS || (t.durationMS >= MIN_MS && t.durationMS <= MAX_MS);

  async function choose(candidates, queue, state, count) {
    const seen = new Set([queue.currentTrack, ...queue.tracks.toArray(), ...queue.history.tracks.toArray().slice(0, RECENT_TRACKS)].filter(Boolean).map(songKey));
    const usable = [];
    for (const { track, seed } of candidates) {
      const key = songKey(track);
      if (seen.has(key)) continue;
      if (!rightLength(track)) continue;
      if (NOT_A_SONG.test(track.title)) continue;
      seen.add(key);
      usable.push({ track, seed });
    }

    const chosen = [];
    const artists = [...state.recentArtists];
    while (chosen.length < count) {
      // Prefer a new artist; take one of the closest matches, with a little randomness
      const fresh = usable.filter((c) => !artists.includes(artistKey(c.track)));
      const pool = (fresh.length ? fresh : usable).slice(0, 5);
      if (!pool.length) break;
      const pick = pool[Math.floor(Math.random() ** 1.6 * pool.length)];
      usable.splice(usable.indexOf(pick), 1);
      pick.track = await withDetails(pick.track);
      if (!rightLength(pick.track) || NOT_A_SONG.test(pick.track.title)) continue;
      artists.push(artistKey(pick.track));
      chosen.push(pick);
    }
    state.recentArtists = artists.slice(-RECENT_ARTISTS);
    return chosen;
  }

  async function topUp(queue) {
    const state = stateOf(queue.guild.id);
    if (!state?.enabled || state.busy || queue.deleted) return;
    const missing = LOOKAHEAD - queue.tracks.size;
    if (missing <= 0) return;

    state.busy = true;
    try {
      const seeds = seedsFor(queue);
      const candidates = [];
      if (seeds.length) {
        // Take turns between recent songs, so the mood follows the whole session, not one song
        const order = seeds.map((_, i) => seeds[(i + state.round) % seeds.length]).slice(0, 2);
        state.round++;
        for (const seed of order) {
          for (const track of await related(seed, queue)) candidates.push({ track, seed });
        }
      } else if (state.vibe) {
        const res = await searchWithFallback(player, state.vibe).catch(() => null);
        for (const track of res?.tracks ?? []) candidates.push({ track, seed: null });
      }

      if (queue.deleted || !state.enabled) return;
      const chosen = await choose(candidates, queue, state, missing);
      if (queue.deleted || !state.enabled) return;
      const me = queue.player.client.user;
      for (const { track, seed } of chosen) {
        track.requestedBy = me;
        remember(track.id, seed ? `because you played ${seed.cleanTitle || seed.title}` : `fits the vibe "${state.vibe}"`);
        queue.addTrack(track);
      }
      // The queue ran out while we were picking: start the first pick
      if (chosen.length && !queue.currentTrack && !queue.node.isPlaying()) await queue.node.play();
    } catch (err) {
      console.error('[autodj] Could not pick songs:', err?.message ?? err);
    } finally {
      state.busy = false;
    }
  }

  function schedule(queue, delay = 400) {
    const state = stateOf(queue.guild.id);
    if (!state?.enabled) return;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => topUp(queue), delay);
  }

  // Songs people add go before Auto DJ's picks
  function keepPicksLast(queue) {
    const state = stateOf(queue.guild.id);
    if (!state?.enabled) return;
    const store = queue.tracks.store;
    const own = store.filter((t) => !isPick(t));
    const auto = store.filter((t) => isPick(t));
    if (!auto.length || !own.length) return;
    store.splice(0, store.length, ...own, ...auto);
  }

  player.events.on('playerStart', (queue) => schedule(queue));
  player.events.on('audioTrackRemove', (queue) => schedule(queue));
  player.events.on('audioTrackAdd', (queue, track) => !isPick(track) && keepPicksLast(queue));
  player.events.on('audioTracksAdd', (queue) => keepPicksLast(queue));
  player.events.on('emptyQueue', (queue) => schedule(queue, 0));
  player.events.on('queueDelete', (queue) => {
    clearTimeout(stateOf(queue.guild.id)?.timer);
    guilds.delete(queue.guild.id);
  });

  const api = {
    isPick,
    /** Why a song was picked ("because you played …"), or null for songs people added. */
    reason: (track) => picks.get(track?.id) ?? null,
    status(guildId) {
      const s = stateOf(guildId);
      return { enabled: !!s?.enabled, vibe: s?.vibe ?? null };
    },
    enable(queue, { vibe = null } = {}) {
      const prev = stateOf(queue.guild.id);
      guilds.set(queue.guild.id, { enabled: true, vibe: vibe || prev?.vibe || null, round: 0, timer: null, busy: false, recentArtists: [] });
      schedule(queue, 0);
    },
    /** Turns Auto DJ off and takes its upcoming picks out of the queue. Returns how many were removed. */
    disable(queue) {
      const state = stateOf(queue.guild.id);
      if (state) {
        clearTimeout(state.timer);
        state.enabled = false;
      }
      const upcoming = queue.tracks.toArray().filter(isPick);
      for (const t of upcoming) queue.removeTrack(t);
      return upcoming.length;
    },
    /** Starts playback from a vibe ("chill lofi", "90s hip hop") when nothing is playing yet. */
    async start(channel, vibe, nodeOptions) {
      const res = await searchWithFallback(player, vibe);
      if (!res.hasTracks()) return null;
      const songs = res.tracks.filter((t) => !NOT_A_SONG.test(t.title));
      const pool = songs.length ? songs : res.tracks;
      const first = pool[Math.floor(Math.random() * Math.min(3, pool.length))];
      first.requestedBy = channel.client.user;
      remember(first.id, `fits the vibe "${vibe}"`);
      const { queue, track } = await player.play(channel, first, { requestedBy: channel.client.user, nodeOptions });
      api.enable(queue, { vibe });
      return track;
    },
  };
  return api;
}
