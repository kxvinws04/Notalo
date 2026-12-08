import { ChannelType } from 'discord.js';
import { QueueRepeatMode } from 'discord-player';
import { NODE_OPTIONS, searchWithFallback } from '../utils.js';

const REPEAT_MODES = { off: QueueRepeatMode.OFF, track: QueueRepeatMode.TRACK, queue: QueueRepeatMode.QUEUE, autoplay: QueueRepeatMode.AUTOPLAY };
const REPEAT_NAMES = Object.fromEntries(Object.entries(REPEAT_MODES).map(([k, v]) => [v, k]));
const EVENTS = ['playerStart', 'playerFinish', 'audioTrackAdd', 'audioTracksAdd', 'audioTrackRemove', 'playerPause', 'playerResume', 'emptyQueue', 'queueDelete', 'disconnect', 'volumeChange', 'playerSkip'];

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function serializeTrack(t, autoDj) {
  if (!t) return null;
  return {
    id: t.id,
    title: t.cleanTitle || t.title,
    author: t.author,
    url: t.url,
    thumbnail: t.thumbnail,
    // Some sources (e.g. related YouTube videos) come without a length
    duration: t.durationMS > 0 ? t.duration : null,
    durationMS: t.durationMS > 0 ? t.durationMS : 0,
    requestedBy: t.requestedBy?.displayName ?? t.requestedBy?.username ?? null,
    // Why Auto DJ picked it ("because you played …"), or null for songs people added
    autoDj: autoDj?.reason(t) ?? null,
  };
}

function serializeGuild(guild, player) {
  const queue = player.nodes.get(guild.id);
  const voiceChannels = guild.channels.cache
    .filter((c) => c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice)
    .sort((a, b) => a.rawPosition - b.rawPosition)
    .map((c) => ({ id: c.id, name: c.name, listeners: c.members.filter((m) => !m.user.bot).size }));

  let q = null;
  if (queue && !queue.deleted) {
    const ts = queue.currentTrack ? queue.node.getTimestamp() : null;
    q = {
      channel: queue.channel ? { id: queue.channel.id, name: queue.channel.name } : null,
      paused: queue.node.isPaused(),
      volume: queue.node.volume,
      repeat: REPEAT_NAMES[queue.repeatMode] ?? 'off',
      current: serializeTrack(queue.currentTrack, player.autoDj),
      position: ts?.current.value ?? 0,
      tracks: queue.tracks.toArray().map((t) => serializeTrack(t, player.autoDj)),
      autoDj: player.autoDj?.status(guild.id) ?? { enabled: false, vibe: null },
      hasHistory: !queue.history.isEmpty(),
    };
  }
  return { id: guild.id, name: guild.name, icon: guild.iconURL({ size: 128 }), voiceChannels, queue: q };
}

/**
 * Player controls for one bot, used by the admin panel and by the website's per-bot panels.
 * subscribe(fn) calls fn with the full state whenever playback changes.
 */
export function createController({ client, player }) {
  const listeners = new Map(); // fn -> called when the controller is destroyed

  const state = () => ({
    bot: client.user ? { name: client.user.username, avatar: client.user.displayAvatarURL({ size: 128 }) } : null,
    guilds: client.guilds.cache.map((g) => serializeGuild(g, player)),
    serverTime: Date.now(),
  });

  let pending = null;
  const broadcast = () => {
    if (!listeners.size || pending) return;
    pending = setTimeout(() => {
      pending = null;
      const s = state();
      for (const fn of listeners.keys()) fn(s);
    }, 150);
  };
  for (const ev of EVENTS) player.events.on(ev, broadcast);
  // Look up the length of tracks that started without one, so the player can show it
  player.events.on('playerStart', async (queue, track) => {
    if (track.durationMS > 0 || !track.url) return;
    const res = await player.search(track.url).catch(() => null);
    const found = res?.tracks?.[0];
    if (found?.durationMS > 0) {
      track.duration = found.duration;
      broadcast();
    }
  });
  client.on('voiceStateUpdate', broadcast);
  // Keeps progress bars in sync even if a tab sleeps
  const interval = setInterval(broadcast, 10_000);
  interval.unref();

  const getGuild = (id) => {
    const guild = client.guilds.cache.get(id);
    if (!guild) throw new HttpError(404, 'The bot is not in that server.');
    return guild;
  };
  const getQueue = (guild) => {
    const queue = player.nodes.get(guild.id);
    if (!queue?.currentTrack) throw new HttpError(409, 'Nothing is playing in this server.');
    return queue;
  };
  const findTrack = (q, trackId) => {
    const t = q.tracks.find((x) => x.id === trackId);
    if (!t) throw new HttpError(404, 'That track is no longer in the queue.');
    return t;
  };

  const actions = {
    async play(guild, body) {
      const query = String(body.query ?? '').trim();
      if (!query) throw new HttpError(400, 'Enter a song name or link.');
      let channel = player.nodes.get(guild.id)?.channel;
      if (!channel) {
        channel = guild.channels.cache.get(String(body.channelId ?? ''));
        if (!channel?.isVoiceBased()) throw new HttpError(400, 'Choose a voice channel first.');
      }
      const perms = channel.permissionsFor(guild.members.me);
      if (!perms?.has(['Connect', 'Speak'])) throw new HttpError(403, `The bot needs Connect and Speak in ${channel.name}.`);

      const result = /^https?:\/\//i.test(query)
        ? await player.search(query, { requestedBy: client.user })
        : await searchWithFallback(player, query, { requestedBy: client.user });
      if (!result.hasTracks()) throw new HttpError(404, `No results for "${query}".`);
      const target = body.single ? result.tracks[0] : result;
      const { track, queue } = await player.play(channel, target, {
        requestedBy: client.user,
        nodeOptions: { ...(client.nodeOptions?.() ?? NODE_OPTIONS), metadata: { channel: null } },
      });
      if (body.next && queue.tracks.size > 1) queue.node.move(track, 0);
      return { added: result.playlist ? result.tracks.length : 1, title: result.playlist?.title ?? track.title };
    },
    pause: (g) => void getQueue(g).node.setPaused(true),
    resume: (g) => void getQueue(g).node.setPaused(false),
    skip: (g) => void getQueue(g).node.skip(),
    async previous(g) {
      const q = getQueue(g);
      if (q.history.isEmpty()) throw new HttpError(409, 'There is no previous track.');
      await q.history.previous();
    },
    stop(g) {
      player.nodes.get(g.id)?.delete();
    },
    shuffle: (g) => void getQueue(g).tracks.shuffle(),
    clear: (g) => void getQueue(g).tracks.clear(),
    volume(g, { value }) {
      const v = Math.round(Number(value));
      if (!(v >= 0 && v <= 100)) throw new HttpError(400, 'Volume must be between 0 and 100.');
      getQueue(g).node.setVolume(v);
    },
    repeat(g, { mode }) {
      if (!Object.hasOwn(REPEAT_MODES, mode)) throw new HttpError(400, 'Unknown repeat mode.');
      const q = getQueue(g);
      // Autoplay is handled by Auto DJ
      if (mode === 'autoplay') {
        q.setRepeatMode(QueueRepeatMode.OFF);
        return void player.autoDj.enable(q);
      }
      q.setRepeatMode(REPEAT_MODES[mode]);
    },
    autodj(g, { enabled }) {
      const q = getQueue(g);
      if (!enabled) return { removed: player.autoDj.disable(q) };
      if (q.repeatMode === QueueRepeatMode.AUTOPLAY) q.setRepeatMode(QueueRepeatMode.OFF);
      player.autoDj.enable(q);
      return { removed: 0 };
    },
    async seek(g, { position }) {
      const q = getQueue(g);
      const ms = Math.max(0, Math.min(Number(position) || 0, q.currentTrack.durationMS));
      await q.node.seek(ms);
    },
    remove(g, { trackId }) {
      const q = getQueue(g);
      q.removeTrack(findTrack(q, trackId));
    },
    move(g, { trackId, to }) {
      const q = getQueue(g);
      q.node.move(findTrack(q, trackId), Math.max(0, Math.min(Number(to) || 0, q.tracks.size - 1)));
    },
    jump(g, { trackId }) {
      const q = getQueue(g);
      q.node.skipTo(findTrack(q, trackId));
    },
  };

  return {
    state,
    subscribe(fn, onEnd = () => {}) {
      listeners.set(fn, onEnd);
      return () => listeners.delete(fn);
    },
    async run(guildId, name, body) {
      if (!Object.hasOwn(actions, name)) throw new HttpError(404, 'Unknown action.');
      const guild = getGuild(guildId);
      const result = await player.context.provide({ guild }, () => actions[name](guild, body));
      broadcast();
      return result;
    },
    async search(query) {
      if (!query) return [];
      const result = await searchWithFallback(player, query);
      return result.tracks.slice(0, 8).map((t) => serializeTrack(t));
    },
    destroy() {
      clearInterval(interval);
      clearTimeout(pending);
      for (const onEnd of listeners.values()) onEnd();
      listeners.clear();
      for (const ev of EVENTS) player.events.off(ev, broadcast);
      client.off('voiceStateUpdate', broadcast);
    },
  };
}

/** Streams controller state to an HTTP response as server-sent events. */
export function streamState(req, res, controller) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const write = (s) => res.write(`data: ${JSON.stringify(s)}\n\n`);
  write(controller.state());
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  // The controller ends the stream when its bot stops
  const unsubscribe = controller.subscribe(write, () => {
    clearInterval(ping);
    res.end();
  });
  req.on('close', () => {
    clearInterval(ping);
    unsubscribe();
  });
}
