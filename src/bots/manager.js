import { createBotInstance } from './instance.js';
import { createController } from './controller.js';

const errorText = (err) => {
  if (err?.code === 'TokenInvalid') return 'Discord rejected the token. Reset it in the Developer Portal and add the bot again.';
  if (err?.code === 'DisallowedIntents') return 'Discord refused the connection settings for this bot.';
  return err?.message || 'The bot could not connect.';
};

/**
 * Runs the bots people add on the website. Each one is a full music bot in this process.
 * status: starting | online | stopped | error
 */
export function createBotManager({ store }) {
  const entries = new Map(); // bot id -> { status, error, instance, stopRequested }

  const entry = (id) => {
    if (!entries.has(id)) entries.set(id, { status: 'stopped', error: null, instance: null, stopRequested: false });
    return entries.get(id);
  };

  async function start(bot) {
    const e = entry(bot.id);
    if (e.status === 'starting' || e.status === 'online') return;
    Object.assign(e, { status: 'starting', error: null, stopRequested: false });
    try {
      const instance = await createBotInstance({
        token: store.botToken(bot),
        label: `bot ${bot.id}`,
        registerCommands: true,
        settings: store.botSettings(bot),
        onReady: (c) => {
          e.status = 'online';
          // Keep the name and picture on the website in step with Discord
          store.setProfile(bot.id, c.user.username, c.user.displayAvatarURL({ size: 128, extension: 'png' }));
        },
      });
      e.instance = instance;
      e.controller = createController(instance);
      if (e.stopRequested) return stop(bot.id);
      instance.client.on('invalidated', () => {
        e.controller?.destroy();
        Object.assign(e, { status: 'error', error: 'Discord ended the session. The token may have been reset.', instance: null, controller: null });
        store.setEnabled(bot.id, false);
        instance.destroy().catch(() => {});
      });
    } catch (err) {
      console.error(`[bot ${bot.id}] Could not start:`, err.message);
      Object.assign(e, { status: 'error', error: errorText(err), instance: null });
      // A bad token will keep failing, so don't retry it on the next restart
      if (err?.code === 'TokenInvalid') store.setEnabled(bot.id, false);
    }
  }

  async function stop(id) {
    const e = entry(id);
    if (e.status === 'starting' && !e.instance) {
      e.stopRequested = true;
      return;
    }
    const instance = e.instance;
    e.controller?.destroy();
    Object.assign(e, { status: 'stopped', error: null, instance: null, controller: null, stopRequested: false });
    await instance?.destroy().catch((err) => console.error(`[bot ${id}] Error while stopping:`, err.message));
  }

  return {
    start,
    stop,
    async remove(id) {
      await stop(id);
      entries.delete(id);
    },
    // Saved settings take effect immediately if the bot is running
    async applySettings(id, settings) {
      await entries.get(id)?.instance?.applySettings(settings);
    },
    // The running bot instance, or null
    instance: (id) => entries.get(id)?.instance ?? null,
    // Player controls for a running bot, or null when it's offline
    controller(id) {
      const e = entries.get(id);
      return e?.status === 'online' ? e.controller : null;
    },
    status(id) {
      const e = entries.get(id);
      if (!e) return { status: 'stopped', error: null, servers: 0 };
      return { status: e.status, error: e.error, servers: e.instance?.client.guilds.cache.size ?? 0 };
    },
    // Starts saved bots one after another so a restart doesn't hit Discord all at once
    async startAll() {
      for (const bot of store.enabledBots()) {
        await start(bot);
        await new Promise((r) => setTimeout(r, 1500));
      }
    },
  };
}
