import { EmbedBuilder, MessageFlags } from 'discord.js';
import { QueryType, useQueue } from 'discord-player';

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

export const NODE_OPTIONS = {
  volume: 60,
  leaveOnEmpty: true,
  leaveOnEmptyCooldown: 60_000,
  leaveOnEnd: true,
  leaveOnEndCooldown: 120_000,
  selfDeaf: true,
};
