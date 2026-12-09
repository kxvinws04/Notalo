import { Client, Collection, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import { Player } from 'discord-player';
import { SpotifyExtractor, SoundCloudExtractor, AttachmentExtractor } from '@discord-player/extractor';
import { YoutubeExtractor, createProxy } from 'discord-player-youtubei';
import { config } from '../config.js';
import { commands } from '../commands/index.js';
import { NODE_OPTIONS, embed, trackLine } from '../utils.js';
import { DEFAULT_SETTINGS, presenceFor } from './settings.js';
import { createAutoDj } from '../autodj.js';

// Cookie and proxy help when YouTube refuses streams to the server's IP
function youtubeOptions() {
  const { cookie, proxy } = config.youtube;
  return {
    ...(cookie && { cookie }),
    ...(proxy && { proxy: createProxy(proxy) }),
  };
}

/**
 * Creates and logs in one music bot: a Discord client with its own player.
 * Used for the main bot and for every bot users host through the website.
 *
 * registerCommands: register the slash commands for this bot's application on startup
 * (hosted bots have no separate deploy step).
 * settings: sound, status and behaviour (see settings.js); change later with applySettings().
 */
export async function createBotInstance({ token, label = 'bot', registerCommands = false, main = false, settings: initial, onReady }) {
  let settings = initial ?? DEFAULT_SETTINGS;
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
  client.commands = new Collection(commands.map((c) => [c.data.name, c]));

  // Commands run inside player.context.provide, so hooks resolve to this bot's player.
  // Only the main bot is the fallback for hooks called outside a context.
  const player = new Player(client, { overrideFallbackContext: main });

  // YouTube provides the actual audio stream; Spotify only provides metadata,
  // so Spotify tracks are "bridged" to a matching YouTube source.
  await player.extractors.register(YoutubeExtractor, youtubeOptions());
  await player.extractors.register(SpotifyExtractor, {});
  await player.extractors.register(SoundCloudExtractor, {});
  await player.extractors.register(AttachmentExtractor, {});

  // Lines up fitting songs when turned on with /autodj or in the web panel
  player.autoDj = createAutoDj(player);

  // Options for new queues, from this bot's settings. /play and the web panel both use these.
  client.nodeOptions = () => ({
    ...NODE_OPTIONS,
    volume: settings.defaultVolume,
    leaveOnEmpty: !settings.stay247,
    leaveOnEnd: !settings.stay247,
    defaultFFmpegFilters: settings.effects,
  });

  const send = (queue, description) => {
    if (settings.announce) queue.metadata?.channel?.send({ embeds: [embed(description)] }).catch(() => {});
  };

  // Discord status: the configured one, or the current song when that's turned on
  let lastTrack = null;
  const playingTrack = () => {
    if (lastTrack && player.nodes.cache.some((q) => q.currentTrack === lastTrack)) return lastTrack;
    return player.nodes.cache.find((q) => q.currentTrack)?.currentTrack ?? null;
  };
  const refreshPresence = () => {
    if (client.user) client.user.setPresence(presenceFor(settings, playingTrack()));
  };
  const applyEq = (queue) => {
    const bands = settings.eq.map((gain, band) => ({ band, gain }));
    queue.filters.equalizer?.setEQ(bands);
  };

  player.events.on('playerStart', (queue, track) => {
    applyEq(queue);
    lastTrack = track;
    if (settings.presence.nowPlaying) refreshPresence();
    if (!settings.announce) return;
    const e = embed(`Now playing ${trackLine(track)}`);
    if (track.thumbnail) e.setThumbnail(track.thumbnail);
    const because = player.autoDj.reason(track);
    if (because) e.setFooter({ text: `Auto DJ pick · ${because}`.slice(0, 200) });
    queue.metadata?.channel?.send({ embeds: [e] }).catch(() => {});
  });
  for (const ev of ['emptyQueue', 'queueDelete', 'disconnect']) {
    player.events.on(ev, () => settings.presence.nowPlaying && setTimeout(refreshPresence, 500));
  }
  player.events.on('emptyQueue', (queue) => send(queue, settings.stay247 ? 'Queue finished. I will stay here for more.' : 'Queue finished.'));
  player.events.on('emptyChannel', (queue) => {
    if (!settings.stay247) send(queue, 'Everyone left, so I will leave soon.');
  });
  player.events.on('playerError', (queue, error, track) => {
    console.error(`[${label}] Player error on "${track?.title}":`, error);
    send(queue, `Could not play ${track ? trackLine(track) : 'that track'}, skipping.`);
  });
  player.events.on('error', (queue, error) => console.error(`[${label}] Queue error:`, error));

  // Run with DEBUG=1 to log voice connection and playback details
  if (process.env.DEBUG) {
    player.on('debug', (m) => console.log(`[${label} player]`, m));
    player.events.on('debug', (queue, m) => console.log(`[${label} queue ${queue.guild.name}]`, m));
  }

  client.once(Events.ClientReady, async (c) => {
    console.log(`[${label}] Logged in as ${c.user.tag}`);
    refreshPresence();
    if (registerCommands) {
      await c.application.commands
        .set(commands.map((cmd) => cmd.data.toJSON()))
        .catch((err) => console.error(`[${label}] Could not register commands:`, err.message));
    }
    onReady?.(c);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inGuild()) return;
    const command = client.commands.get(interaction.commandName);
    if (!command) return;

    // Gives commands access to useMainPlayer()/useQueue() hooks
    await player.context.provide({ guild: interaction.guild }, async () => {
      try {
        if (interaction.isAutocomplete()) return await command.autocomplete?.(interaction);
        if (interaction.isChatInputCommand()) return await command.execute(interaction);
      } catch (err) {
        console.error(`[${label}] Error in /${interaction.commandName}:`, err);
        if (!interaction.isRepliable()) return;
        const payload = { embeds: [embed('Something went wrong.')], flags: MessageFlags.Ephemeral };
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
        else await interaction.reply(payload).catch(() => {});
      }
    });
  });

  try {
    await client.login(token);
  } catch (err) {
    await player.destroy().catch(() => {});
    await client.destroy().catch(() => {});
    throw err;
  }

  return {
    client,
    player,
    // Applies new settings right away, including to songs that are playing now
    async applySettings(next) {
      const effectsChanged = next.effects.join() !== settings.effects.join();
      // Discord rate-limits status updates, so only send one when the status settings changed
      const presenceChanged = JSON.stringify(next.presence) !== JSON.stringify(settings.presence);
      settings = next;
      if (presenceChanged) refreshPresence();
      for (const queue of player.nodes.cache.values()) {
        queue.options.leaveOnEmpty = !settings.stay247;
        queue.options.leaveOnEnd = !settings.stay247;
        applyEq(queue);
        // Changing FFmpeg effects restarts the current song from the same position
        if (effectsChanged && queue.currentTrack) {
          await queue.filters.ffmpeg.setFilters(settings.effects).catch((err) => console.error(`[${label}] Could not apply effects:`, err.message));
        } else if (effectsChanged) {
          queue.filters.ffmpeg.setDefaults(settings.effects);
        }
      }
    },
    async destroy() {
      await player.destroy().catch(() => {});
      await client.destroy();
    },
  };
}
