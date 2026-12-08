import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { QueryType, useMainPlayer } from 'discord-player';
import { NODE_OPTIONS, embed, searchWithFallback, trackLine } from '../utils.js';

export const data = new SlashCommandBuilder()
  .setName('play')
  .setDescription('Play a Spotify track/album/playlist link, or search Spotify')
  .addStringOption((o) =>
    o.setName('query').setDescription('Spotify URL or search terms').setRequired(true).setAutocomplete(true),
  )
  .addBooleanOption((o) => o.setName('next').setDescription('Put it at the front of the queue'));

export async function autocomplete(interaction) {
  const query = interaction.options.getFocused();
  if (!query || query.startsWith('http')) return interaction.respond([]);
  const player = useMainPlayer();
  const result = await searchWithFallback(player, query);
  const choices = (result?.tracks ?? []).slice(0, 10).map((t) => ({
    name: `${t.title} - ${t.author}`.slice(0, 100),
    value: t.url.slice(0, 100),
  }));
  return interaction.respond(choices).catch(() => {});
}

export async function execute(interaction) {
  const channel = interaction.member?.voice?.channel;
  if (!channel) {
    return interaction.reply({ embeds: [embed('Join a voice channel first.')], flags: MessageFlags.Ephemeral });
  }
  const me = interaction.guild.members.me;
  const perms = channel.permissionsFor(me);
  if (!perms?.has(['Connect', 'Speak'])) {
    return interaction.reply({ embeds: [embed(`I need **Connect** and **Speak** in ${channel}.`)], flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply();
  const query = interaction.options.getString('query', true);
  const player = useMainPlayer();

  // Links are auto-detected (Spotify, YouTube, SoundCloud, ...); plain text searches Spotify first
  const options = { requestedBy: interaction.user };
  const result = /^https?:\/\//i.test(query)
    ? await player.search(query, { ...options, searchEngine: QueryType.AUTO })
    : await searchWithFallback(player, query, options);
  if (!result.hasTracks()) {
    return interaction.editReply({ embeds: [embed(`No results for \`${query}\`.`)] });
  }

  try {
    const playNext = interaction.options.getBoolean('next') ?? false;
    const { track, queue } = await player.play(channel, playNext ? result.tracks[0] : result, {
      requestedBy: interaction.user,
      nodeOptions: {
        ...(interaction.client.nodeOptions?.() ?? NODE_OPTIONS),
        metadata: { channel: interaction.channel },
      },
    });
    if (playNext && queue.tracks.size > 1) {
      queue.node.move(track, 0);
    }

    const text = result.playlist
      ? `Queued **${result.tracks.length}** tracks from **[${result.playlist.title}](${result.playlist.url})**`
      : `Queued ${trackLine(track)}`;
    const reply = embed(text);
    const thumb = result.playlist?.thumbnail || track.thumbnail;
    if (thumb) reply.setThumbnail(thumb);
    return interaction.editReply({ embeds: [reply] });
  } catch (err) {
    console.error(err);
    return interaction.editReply({ embeds: [embed(`Could not play that: ${err.message}`)] });
  }
}
