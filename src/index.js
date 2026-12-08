import { config } from './config.js';
import { captureConsole } from './logbook.js';
import { createBotInstance } from './bots/instance.js';
import { createController } from './bots/controller.js';
import { normalizeSettings } from './bots/settings.js';
import { VERSION } from './updates.js';

captureConsole();
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));
console.log(`Notalo ${VERSION}`);

// The website (dashboard, admin area, hosted bots) needs Discord login and an encryption key
const missing = config.site.missing();
const store = missing.length ? null : (await import('./store.js')).openStore(config.site);

const main = await createBotInstance({
  token: config.token(),
  label: 'main',
  main: true,
  // Sound and status of the main bot are set by admins in the dashboard
  settings: normalizeSettings(store?.getSetting('mainBot', {}) ?? {}),
});

if (process.env.DEBUG) console.log(main.player.scanDeps());

if (!store) {
  console.warn(`Website is off. Set ${missing.join(', ')} in .env to turn it on.`);
} else {
  const { createBotManager } = await import('./bots/manager.js');
  const { startSite } = await import('./site/server.js');
  const bots = createBotManager({ store });
  startSite({
    store,
    bots,
    main: { instance: main, controller: createController(main) },
    updates: config.updates,
    ...config.site,
  });
  if (!config.site.adminIds.length) console.warn('No admins yet. Put your Discord user ID in ADMIN_IDS in .env to open /admin.');
  bots.startAll();
}
