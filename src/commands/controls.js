import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { QueueRepeatMode, useMainPlayer } from 'discord-player';
import { NODE_OPTIONS, embed, requireQueue, trackLine } from '../utils.js';

const simple = (name, description, run, opts) => ({
  data: new SlashCommandBuilder().setName(name).setDescription(description),
  async execute(interaction) {
    const queue = await requireQueue(interaction, opts);
    if (!queue) return;
    return interaction.reply({ embeds: [embed(await run(queue, interaction))] });
  },
});

export const commands = [
  simple('skip', 'Skip the current track', (q) => {
    const t = q.currentTrack;
    q.node.skip();
    return `Skipped ${trackLine(t)}`;
  }),
  simple('pause', 'Pause playback', (q) => (q.node.setPaused(true), 'Paused.')),
  simple('resume', 'Resume playback', (q) => (q.node.setPaused(false), 'Resumed.')),
  simple('stop', 'Stop playback, clear the queue and leave', (q) => (q.delete(), 'Stopped and left the channel.'), {
    mustPlay: false,
  }),
  simple('shuffle', 'Shuffle the queue', (q) => (q.tracks.shuffle(), `Shuffled ${q.tracks.size} tracks.`)),
  simple('clear', 'Clear upcoming tracks', (q) => (q.tracks.clear(), 'Queue cleared.'), { mustPlay: false }),
  simple('previous', 'Play the previous track', async (q) => {
    if (q.history.isEmpty()) return 'No previous track.';
    await q.history.previous();
    return 'Playing the previous track.';
  }),

  {
    data: new SlashCommandBuilder()
      .setName('nowplaying')
      .setDescription('Show the current track'),
    async execute(interaction) {
      const queue = await requireQueue(interaction);
      if (!queue) return;
      const t = queue.currentTrack;
      const e = embed(`${trackLine(t)}\n\n${queue.node.createProgressBar()}\nRequested by ${t.requestedBy ?? 'unknown'}`)
        .setTitle('Now playing');
      if (t.thumbnail) e.setThumbnail(t.thumbnail);
      return interaction.reply({ embeds: [e] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('queue')
      .setDescription('Show the queue')
      .addIntegerOption((o) => o.setName('page').setDescription('Page number').setMinValue(1)),
    async execute(interaction) {
      const queue = await requireQueue(interaction);
      if (!queue) return;
      const perPage = 10;
      const pages = Math.max(1, Math.ceil(queue.tracks.size / perPage));
      const page = Math.min(interaction.options.getInteger('page') ?? 1, pages);
      const list = queue.tracks
        .toArray()
        .slice((page - 1) * perPage, page * perPage)
        .map((t, i) => `\`${(page - 1) * perPage + i + 1}.\` ${trackLine(t)}`)
        .join('\n');
      const e = embed(`**Now:** ${trackLine(queue.currentTrack)}\n\n${list || '*Nothing queued.*'}`)
        .setTitle(`Queue (${queue.tracks.size} tracks, ${queue.durationFormatted})`)
        .setFooter({ text: `Page ${page}/${pages}` });
      return interaction.reply({ embeds: [e] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('volume')
      .setDescription('Set the volume')
      .addIntegerOption((o) =>
        o.setName('percent').setDescription('0-100').setMinValue(0).setMaxValue(100).setRequired(true),
      ),
    async execute(interaction) {
      const queue = await requireQueue(interaction);
      if (!queue) return;
      const v = interaction.options.getInteger('percent', true);
      queue.node.setVolume(v);
      return interaction.reply({ embeds: [embed(`Volume set to **${v}%**.`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('loop')
      .setDescription('Set loop mode')
      .addStringOption((o) =>
        o
          .setName('mode')
          .setDescription('Loop mode')
          .setRequired(true)
          .addChoices(
            { name: 'Off', value: 'off' },
            { name: 'Track', value: 'track' },
            { name: 'Queue', value: 'queue' },
            { name: 'Auto DJ (keep playing fitting songs)', value: 'autoplay' },
          ),
      ),
    async execute(interaction) {
      const queue = await requireQueue(interaction);
      if (!queue) return;
      const mode = interaction.options.getString('mode', true);
      // Autoplay is handled by Auto DJ, which picks better and shows its picks in the queue
      if (mode === 'autoplay') {
        queue.setRepeatMode(QueueRepeatMode.OFF);
        useMainPlayer().autoDj.enable(queue);
        return interaction.reply({ embeds: [embed('Auto DJ is on. It keeps lining up songs that fit what\'s playing.')] });
      }
      const map = {
        off: QueueRepeatMode.OFF,
        track: QueueRepeatMode.TRACK,
        queue: QueueRepeatMode.QUEUE,
        autoplay: QueueRepeatMode.AUTOPLAY,
      };
      queue.setRepeatMode(map[mode]);
      return interaction.reply({ embeds: [embed(`Loop mode: **${mode}**.`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('autodj')
      .setDescription('Keep the music going with songs that fit what has been playing')
      .addSubcommand((c) => c
        .setName('on')
        .setDescription('Turn Auto DJ on')
        .addStringOption((o) => o.setName('vibe').setDescription('Start from a mood or genre, like "chill lofi" or "90s hip hop"').setMaxLength(100)))
      .addSubcommand((c) => c.setName('off').setDescription('Turn Auto DJ off and remove its upcoming picks')),
    async execute(interaction) {
      const sub = interaction.options.getSubcommand();
      const vibe = interaction.options.getString('vibe')?.trim() || null;
      const autoDj = useMainPlayer().autoDj;
      const queue = await requireQueue(interaction, { mustPlay: false });
      if (!queue && interaction.replied) return;

      if (sub === 'off') {
        if (!queue) return interaction.reply({ embeds: [embed('Auto DJ is not on.')], flags: MessageFlags.Ephemeral });
        const removed = autoDj.disable(queue);
        return interaction.reply({ embeds: [embed(`Auto DJ is off.${removed ? ` Removed ${removed} upcoming ${removed === 1 ? 'pick' : 'picks'}.` : ''}`)] });
      }

      if (queue?.currentTrack) {
        if (queue.repeatMode === QueueRepeatMode.AUTOPLAY) queue.setRepeatMode(QueueRepeatMode.OFF);
        autoDj.enable(queue, { vibe });
        return interaction.reply({ embeds: [embed(`Auto DJ is on${vibe ? ` with the vibe **${vibe}**` : ''}. It lines up songs that fit what's playing and lets your own songs go first.`)] });
      }

      // Nothing playing yet: start from the vibe
      if (!vibe) {
        return interaction.reply({ embeds: [embed('Nothing is playing. Play a song first, or start with a vibe: `/autodj on vibe:chill lofi`.')], flags: MessageFlags.Ephemeral });
      }
      const channel = interaction.member.voice.channel;
      if (!channel.permissionsFor(interaction.guild.members.me)?.has(['Connect', 'Speak'])) {
        return interaction.reply({ embeds: [embed(`I need **Connect** and **Speak** in ${channel}.`)], flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      const track = await autoDj.start(channel, vibe, {
        ...(interaction.client.nodeOptions?.() ?? NODE_OPTIONS),
        metadata: { channel: interaction.channel },
      });
      if (!track) return interaction.editReply({ embeds: [embed(`Couldn't find anything for **${vibe}**.`)] });
      return interaction.editReply({ embeds: [embed(`Auto DJ is on with the vibe **${vibe}**, starting with ${trackLine(track)}`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('remove')
      .setDescription('Remove a track from the queue')
      .addIntegerOption((o) => o.setName('position').setDescription('Position in /queue').setMinValue(1).setRequired(true)),
    async execute(interaction) {
      const queue = await requireQueue(interaction);
      if (!queue) return;
      const pos = interaction.options.getInteger('position', true);
      const track = queue.tracks.at(pos - 1);
      if (!track) return interaction.reply({ embeds: [embed('No track at that position.')], flags: MessageFlags.Ephemeral });
      queue.removeTrack(track);
      return interaction.reply({ embeds: [embed(`Removed ${trackLine(track)}`)] });
    },
  },
];
