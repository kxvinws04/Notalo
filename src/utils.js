import { EmbedBuilder, MessageFlags } from 'discord.js';
import { QueryType, useQueue } from 'discord-player';
import { YoutubeExtractor } from 'discord-player-youtubei';

export const COLOR = 0x1db954; // Spotify green

export function embed(description) {
  return new EmbedBuilder().setColor(COLOR).setDescription(description);
}

export function trackLine(track) {
  return `**[${track.cleanTitle || track.title}](${track.url})** by ${track.author} \`${track.duration}\``;
}

/**
 * Ensures the user is in a voice channel (and the same one as the bot) and,
 * optionally, that something is playing. Returns the queue or null after replying.
 */
export async function requireQueue(interaction, { mustPlay = true } = {}) {
  const channel = interaction.member?.voice?.channel;
  if (!channel) {
    await interaction.reply({ embeds: [embed('Join a voice channel first.')], flags: MessageFlags.Ephemeral });
    return null;
  }
  const queue = useQueue(interaction.guildId);
  if (queue?.channel && queue.channel.id !== channel.id) {
    await interaction.reply({ embeds: [embed(`I'm playing in ${queue.channel}. Join that channel.`)], flags: MessageFlags.Ephemeral });
    return null;
  }
  if (mustPlay && !queue?.currentTrack) {
    await interaction.reply({ embeds: [embed('Nothing is playing.')], flags: MessageFlags.Ephemeral });
    return null;
  }
  return queue;
}

// Search Spotify first (anonymous access); with no hits, fall back to YouTube.
export async function searchWithFallback(player, query, options = {}) {
  const spotify = await player.search(query, { ...options, searchEngine: QueryType.SPOTIFY_SEARCH }).catch(() => null);
  if (spotify?.hasTracks()) return spotify;
  return player.search(query, { ...options, searchEngine: QueryType.AUTO });
}

const YOUTUBE_HOST = /^((www|m|music)\.)?youtube\.com$/;
const VIDEO_ID = /^[\w-]{11}$/;

/**
 * Reads a YouTube link of any common form: watch, youtu.be, shorts, live,
 * embed, playlist, and the m. and music. hosts. Returns null for other links.
 */
export function parseYoutubeUrl(input) {
  let url;
  try { url = new URL(input); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (host !== 'youtu.be' && !YOUTUBE_HOST.test(host)) return null;
  let videoId = host === 'youtu.be' ? url.pathname.split('/')[1] : url.searchParams.get('v');
  const path = url.pathname.match(/^\/(shorts|live|embed)\/([\w-]{11})/);
  if (path) videoId = path[2];
  return { videoId: VIDEO_ID.test(videoId ?? '') ? videoId : null, list: url.searchParams.get('list') || null };
}

/**
 * Finds what a /play query means: a link of any supported service, or search
 * terms. YouTube links are rewritten to the forms the extractor reads, and a
 * playlist link that names a video starts at that video, as on YouTube.
 */
export async function resolveQuery(player, query, options = {}) {
  if (!/^https?:\/\//i.test(query)) return searchWithFallback(player, query, options);
  const yt = parseYoutubeUrl(query);
  if (!yt) return player.search(query, { ...options, searchEngine: QueryType.AUTO });

  const search = (url) => player.search(url, { ...options, searchEngine: `ext:${YoutubeExtractor.identifier}` });
  // Mixes (RD...) are made for each listener, and YouTube does not hand out their tracks
  if (yt.list && !yt.list.startsWith('RD')) {
    const result = await search(`https://www.youtube.com/playlist?list=${yt.list}`).catch(() => null);
    if (result?.hasTracks()) {
      const start = yt.videoId ? result.tracks.findIndex((t) => t.url.includes(yt.videoId)) : -1;
      // The playlist shares this array, so the queue starts there too
      if (start > 0) result.tracks.push(...result.tracks.splice(0, start));
      return result;
    }
  }
  if (yt.videoId) return search(`https://www.youtube.com/watch?v=${yt.videoId}`);
  return player.search(query, { ...options, searchEngine: QueryType.AUTO });
}

export const NODE_OPTIONS = {
  volume: 60,
  leaveOnEmpty: true,
  leaveOnEmptyCooldown: 60_000,
  leaveOnEnd: true,
  leaveOnEndCooldown: 120_000,
  selfDeaf: true,
};
