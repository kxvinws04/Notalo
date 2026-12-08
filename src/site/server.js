import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { streamState, HttpError } from '../bots/controller.js';
import { EQ_PRESETS, EFFECTS, normalizeSettings } from '../bots/settings.js';
import { DEFAULT_SITE, SCHEMA, normalizeSite } from './content.js';
import { renderTheme } from './theme.js';
import { createUpdater, VERSION } from '../updates.js';
import { recentLogs } from '../logbook.js';

const API = 'https://discord.com/api/v10';
// The pages are built with Astro (npm run build) into dist/
const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));
const CLIENT_DIR = resolve(DIST, 'client');
const TYPES = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};
// Astro renders a page when the server hands it a request; null until it's loaded
const astro = import(new URL('server/entry.mjs', `file://${DIST}`).href)
  .then((m) => m.handler)
  .catch((err) => {
    console.error('The website pages are missing. Run "npm run build" first.', err.code === 'ERR_MODULE_NOT_FOUND' ? '' : err);
    return null;
  });

/** Serves a built file from dist/client (assets, icons), or returns false. */
async function serveStatic(res, pathname) {
  let file;
  try {
    file = resolve(CLIENT_DIR, `.${decodeURIComponent(pathname)}`);
  } catch {
    return false;
  }
  // Only plain files inside dist/client
  if (!file.startsWith(CLIENT_DIR + sep) || !TYPES[extname(file)]) return false;
  const body = await readFile(file).catch(() => null);
  if (!body) return false;
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)],
    // Files in /_astro/ have a hash in their name, so they never change
    'Cache-Control': pathname.startsWith('/_astro/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
  });
  res.end(body);
  return true;
}

/** Renders an Astro page. `page` is the route inside src/web/pages, `locals` reach Astro.locals. */
async function renderPage(req, res, page, locals) {
  const handler = await astro;
  if (!handler) throw new HttpError(503, 'The website is not built yet. Run "npm run build".');
  const original = req.url;
  req.url = page;
  res.setHeader('Cache-Control', 'no-cache');
  try {
    await handler(req, res, () => { throw new HttpError(404, 'Not found.'); }, locals);
  } finally {
    req.url = original;
  }
}
const SESSION_COOKIE = 'notalo_site';
const STATE_COOKIE = 'notalo_oauth_state';
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
// Connect, Speak, View Channels, Send Messages, Embed Links
const BOT_PERMISSIONS = String((1 << 20) + (1 << 21) + (1 << 10) + (1 << 11) + (1 << 14));
const CSP = [
  "default-src 'self'",
  // Album art comes from many hosts (Spotify, YouTube, SoundCloud)
  "img-src 'self' data: https:",
  "style-src 'self' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "script-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');


function parseCookies(header = '') {
  return Object.fromEntries(
    header.split(';').map((p) => p.trim().split('=')).filter(([k]) => k).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]),
  );
}

async function readJson(req, limit = 10_000) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new HttpError(413, 'Request too large.');
  }
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
}

const avatarUrl = (user) =>
  user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
    : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(user.id) >> 22n) % 6}.png`;

const inviteUrl = (appId) =>
  `https://discord.com/oauth2/authorize?client_id=${appId}&scope=bot+applications.commands&permissions=${BOT_PERMISSIONS}`;

/** Checks a bot token with Discord and returns the bot's application and profile. */
async function inspectToken(token) {
  const headers = { Authorization: `Bot ${token}` };
  const [appRes, meRes] = await Promise.all([
    fetch(`${API}/applications/@me`, { headers }),
    fetch(`${API}/users/@me`, { headers }),
  ]);
  if (appRes.status === 401 || meRes.status === 401) {
    throw new HttpError(400, 'Discord did not accept that token. Copy it again from the Bot page, or click Reset Token for a new one.');
  }
  if (!appRes.ok || !meRes.ok) throw new HttpError(502, 'Could not reach Discord to check the token. Try again in a moment.');
  return { app: await appRes.json(), me: await meRes.json() };
}

export function startSite({ store, bots, main, updates, clientId, clientSecret, publicUrl, port, host, freeBotLimit, adminIds = [] }) {
  const origin = new URL(publicUrl).origin;
  const secure = publicUrl.startsWith('https://');
  const redirectUri = `${publicUrl}/auth/callback`;
  const cookie = (name, value, maxAgeMs, path = '/') =>
    `${name}=${value}; HttpOnly; SameSite=Lax; Path=${path}; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure ? '; Secure' : ''}`;

  // Site settings: texts, branding, announcement, maintenance (edited in /admin)
  let site = normalizeSite(store.getSetting('site', {}), DEFAULT_SITE);
  const globalLimit = () => site.limits.freeBots ?? freeBotLimit;
  const limitFor = (user) => user.bot_limit ?? globalLimit();
  const isAdmin = (user) => !!user && adminIds.includes(user.id);
  const updater = createUpdater(updates ?? {});
  const startedAt = Date.now();

  // The main bot shows up in admins' dashboards, with id "main"
  let mainSettings = normalizeSettings(store.getSetting('mainBot', {}));
  const MAIN = 'main';

  // Token checks call Discord, so cap them per user
  const attempts = new Map(); // user id -> timestamps
  const allowAttempt = (userId) => {
    const now = Date.now();
    const recent = (attempts.get(userId) ?? []).filter((t) => now - t < 10 * 60_000);
    if (recent.length >= 10) return false;
    attempts.set(userId, [...recent, now]);
    return true;
  };

  const serializeBot = (bot) => ({
    id: bot.id,
    appId: bot.app_id,
    name: bot.name,
    avatar: bot.avatar,
    enabled: !!bot.enabled,
    inviteUrl: inviteUrl(bot.app_id),
    createdAt: bot.created_at,
    settings: store.botSettings(bot),
    ...bots.status(bot.id),
  });

  const serializeMain = () => {
    const c = main.instance.client;
    return {
      id: MAIN,
      main: true,
      appId: clientId,
      name: c.user?.username ?? 'Main bot',
      avatar: c.user?.displayAvatarURL({ size: 128, extension: 'png' }) ?? null,
      enabled: true,
      inviteUrl: inviteUrl(clientId),
      createdAt: startedAt,
      settings: mainSettings,
      status: c.isReady() ? 'online' : 'starting',
      error: null,
      servers: c.guilds.cache.size,
    };
  };

  const ownBot = (user, id) => {
    if (id === MAIN) {
      if (!isAdmin(user)) throw new HttpError(404, 'That bot is not on your account.');
      return { id: MAIN, main: true };
    }
    const bot = store.getBot(Number(id));
    if (!bot || bot.owner_id !== user.id) throw new HttpError(404, 'That bot is not on your account.');
    return bot;
  };

  const announcement = () => {
    const a = site.announcement;
    return a.enabled && a.text ? { tone: a.tone, text: a.text, linkText: a.linkText, linkUrl: a.linkUrl } : null;
  };

  const me = (user) => ({
    user: { id: user.id, name: user.global_name || user.username, avatar: avatarUrl(user) },
    admin: isAdmin(user),
    limit: limitFor(user),
    siteName: site.branding.name,
    announcement: announcement(),
    bots: [...(isAdmin(user) ? [serializeMain()] : []), ...store.listBots(user.id).map(serializeBot)],
    options: { eqPresets: EQ_PRESETS, effects: EFFECTS },
  });

  async function addBot(user, body) {
    const token = String(body.token ?? '').trim().replace(/^Bot\s+/i, '');
    if (!/^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(token)) {
      throw new HttpError(400, 'That doesn’t look like a bot token. Copy it from the Bot page of your application.');
    }
    const limit = limitFor(user);
    if (store.countBots(user.id) >= limit) {
      throw new HttpError(403, limit ? `You already have ${limit} ${limit === 1 ? 'bot' : 'bots'}. Remove one to add another.` : 'Adding bots is not possible on this account.');
    }
    if (!allowAttempt(user.id)) throw new HttpError(429, 'Too many tries. Wait a few minutes and try again.');

    const { app, me: botUser } = await inspectToken(token);
    const owners = app.team ? app.team.members.map((m) => m.user.id) : [app.owner?.id];
    if (!owners.includes(user.id)) {
      throw new HttpError(403, 'That bot belongs to another Discord account. Add a bot from an application you own.');
    }
    if (app.id === clientId) throw new HttpError(400, 'That is the Notalo bot itself. Create a new application for your own bot.');
    const existing = store.getBotByApp(app.id);
    if (existing) {
      throw new HttpError(409, existing.owner_id === user.id ? 'This bot is already on your account.' : 'This bot is already added to another account.');
    }

    const bot = store.addBot({
      ownerId: user.id,
      appId: app.id,
      name: botUser.username,
      avatar: avatarUrl(botUser),
      token,
    });
    await bots.start(bot);
    return serializeBot(store.getBot(bot.id));
  }

  const actions = {
    async start(user, id) {
      if (id === MAIN) throw new HttpError(409, 'The main bot runs as long as the site does.');
      const bot = ownBot(user, id);
      store.setEnabled(bot.id, true);
      await bots.start(bot);
    },
    async stop(user, id) {
      if (id === MAIN) throw new HttpError(409, 'The main bot runs as long as the site does.');
      const bot = ownBot(user, id);
      store.setEnabled(bot.id, false);
      await bots.stop(bot.id);
    },
    async remove(user, id) {
      if (id === MAIN) throw new HttpError(409, 'The main bot can\'t be removed.');
      const bot = ownBot(user, id);
      await bots.remove(bot.id);
      store.deleteBot(bot.id);
    },
  };

  const send = (res, status, data, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(data));
  };
  const redirect = (res, location, headers = {}) => {
    res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...headers });
    res.end();
  };

  async function oauthCallback(req, res, url) {
    const cookies = parseCookies(req.headers.cookie);
    const clearState = cookie(STATE_COOKIE, '', 0, '/auth');
    if (url.searchParams.get('error')) return redirect(res, '/?login=cancelled', { 'Set-Cookie': clearState });

    const state = url.searchParams.get('state') ?? '';
    const expected = cookies[STATE_COOKIE] ?? '';
    if (!state || state.length !== expected.length || !timingSafeEqual(Buffer.from(state), Buffer.from(expected))) {
      return redirect(res, '/?login=expired', { 'Set-Cookie': clearState });
    }

    const tokenRes = await fetch(`${API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: url.searchParams.get('code') ?? '',
        redirect_uri: redirectUri,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
    if (!tokenRes.ok) {
      console.error('Discord login failed:', tokenRes.status, await tokenRes.text());
      return redirect(res, '/?login=failed', { 'Set-Cookie': clearState });
    }
    const { access_token } = await tokenRes.json();
    const userRes = await fetch(`${API}/users/@me`, { headers: { Authorization: `Bearer ${access_token}` } });
    if (!userRes.ok) return redirect(res, '/?login=failed', { 'Set-Cookie': clearState });

    const profile = await userRes.json();
    const known = store.getUser(profile.id);
    if (known?.banned) return redirect(res, '/?login=banned', { 'Set-Cookie': clearState });
    if (!known && site.maintenance.signupsClosed && !adminIds.includes(profile.id)) {
      return redirect(res, '/?login=closed', { 'Set-Cookie': clearState });
    }
    const user = store.upsertUser(profile);
    const session = store.createSession(user.id, SESSION_TTL);
    return redirect(res, '/dashboard', { 'Set-Cookie': [clearState, cookie(SESSION_COOKIE, session, SESSION_TTL)] });
  }

  // ---------- Admin area ----------
  const previews = new Map(); // id -> { at, site }
  const serializeUser = (u) => ({
    id: u.id,
    name: u.global_name || u.username,
    username: u.username,
    avatar: avatarUrl(u),
    createdAt: u.created_at,
    lastLogin: u.last_login,
    banned: !!u.banned,
    admin: adminIds.includes(u.id),
    botLimit: u.bot_limit,
    bots: u.bot_count ?? store.countBots(u.id),
  });
  const serializeAdminBot = (b) => ({
    id: b.id,
    appId: b.app_id,
    name: b.name,
    avatar: b.avatar,
    enabled: !!b.enabled,
    createdAt: b.created_at,
    owner: { id: b.owner_id, name: b.owner_global_name || b.owner_name },
    ...bots.status(b.id),
  });

  function system() {
    const mem = process.memoryUsage();
    const counts = store.counts();
    const running = store.allBots().map((b) => bots.status(b.id));
    // Voice connections playing right now, across the main bot and all hosted bots
    const playerStats = [main.instance, ...store.allBots().map((b) => bots.instance?.(b.id))].filter(Boolean).reduce((acc, inst) => {
      for (const q of inst.player.nodes.cache.values()) {
        acc.queues++;
        if (q.isPlaying()) acc.playing++;
      }
      return acc;
    }, { queues: 0, playing: 0 });
    return {
      version: VERSION,
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      startedAt,
      uptime: Math.round(process.uptime()),
      memory: { rss: mem.rss, heapUsed: mem.heapUsed },
      users: counts.users,
      newUsers: counts.new_users,
      banned: counts.banned,
      bots: { total: counts.bots, enabled: counts.enabled_bots, online: running.filter((r) => r.status === 'online').length, errors: running.filter((r) => r.status === 'error').length },
      servers: main.instance.client.guilds.cache.size + running.reduce((n, r) => n + (r.servers || 0), 0),
      mainBot: serializeMain(),
      players: playerStats,
      limit: globalLimit(),
      logs: recentLogs().slice(0, 50),
    };
  }

  async function adminApi(req, res, url) {
    const path = url.pathname.slice('/api/admin/'.length);
    const method = req.method;

    if (path === 'site' && method === 'GET') return send(res, 200, { site, defaults: DEFAULT_SITE, schema: SCHEMA, envLimit: freeBotLimit });
    if (path === 'site' && method === 'POST') {
      site = normalizeSite(await readJson(req, 200_000), site);
      store.setSetting('site', site);
      return send(res, 200, { site });
    }
    if (path === 'site/reset' && method === 'POST') {
      const { part } = await readJson(req);
      if (part && Object.hasOwn(DEFAULT_SITE, part)) site = normalizeSite({ [part]: DEFAULT_SITE[part] }, site);
      else site = normalizeSite({}, DEFAULT_SITE);
      store.setSetting('site', site);
      return send(res, 200, { site });
    }
    // Renders unsaved changes for the live preview, which loads it from /admin/preview/<id>
    if (path === 'preview' && method === 'POST') {
      const draft = normalizeSite(await readJson(req, 200_000), site);
      const id = randomBytes(12).toString('hex');
      for (const [k, v] of previews) if (Date.now() - v.at > 10 * 60_000) previews.delete(k);
      previews.set(id, { at: Date.now(), site: draft });
      return send(res, 200, { url: `/admin/preview/${id}` });
    }

    if (path === 'system' && method === 'GET') return send(res, 200, system());
    if (path === 'users' && method === 'GET') return send(res, 200, { users: store.listUsers().map(serializeUser) });
    const um = path.match(/^users\/(\d+)$/);
    if (um && method === 'POST') {
      const target = store.getUser(um[1]);
      if (!target) throw new HttpError(404, 'No user with that ID.');
      const body = await readJson(req);
      if (body.botLimit !== undefined) {
        const v = body.botLimit === null || body.botLimit === '' ? null : Number(body.botLimit);
        if (v !== null && !(Number.isInteger(v) && v >= 0 && v <= 1000)) throw new HttpError(400, 'The limit must be a whole number from 0 to 1000, or empty for the default.');
        store.setUserLimit(target.id, v);
      }
      if (typeof body.banned === 'boolean') {
        if (body.banned && adminIds.includes(target.id)) throw new HttpError(400, 'Admins can\'t be banned. Remove them from ADMIN_IDS first.');
        store.setBanned(target.id, body.banned);
        // A banned user's bots go offline and stay off
        if (body.banned) {
          for (const id of store.botIdsOf(target.id)) {
            store.setEnabled(id, false);
            await bots.stop(id);
          }
        }
      }
      return send(res, 200, { user: serializeUser(store.getUser(target.id)) });
    }

    if (path === 'bots' && method === 'GET') return send(res, 200, { bots: store.allBots().map(serializeAdminBot) });
    const bm = path.match(/^bots\/(\d+)\/(start|stop|remove)$/);
    if (bm && method === 'POST') {
      const bot = store.getBot(Number(bm[1]));
      if (!bot) throw new HttpError(404, 'That bot no longer exists.');
      if (bm[2] === 'start') {
        if (store.getUser(bot.owner_id)?.banned) throw new HttpError(409, 'The owner is banned. Unban them first.');
        store.setEnabled(bot.id, true);
        await bots.start(bot);
      } else if (bm[2] === 'stop') {
        store.setEnabled(bot.id, false);
        await bots.stop(bot.id);
      } else {
        await bots.remove(bot.id);
        store.deleteBot(bot.id);
      }
      return send(res, 200, { bots: store.allBots().map(serializeAdminBot) });
    }

    if (path === 'update' && method === 'GET') {
      try {
        return send(res, 200, await updater.status({ force: url.searchParams.has('refresh') }));
      } catch (err) {
        throw new HttpError(502, `Could not check for updates: ${err.message}`);
      }
    }
    if (path === 'update' && method === 'POST') {
      try {
        return send(res, 202, await updater.install());
      } catch (err) {
        throw new HttpError(502, err.message);
      }
    }
    throw new HttpError(404, 'Not found.');
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', CSP);
    try {
      const sessionToken = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      const sessionUser = store.sessionUser(sessionToken);
      const user = sessionUser?.banned ? null : sessionUser;
      const admin = isAdmin(user);
      const closed = site.maintenance.siteClosed && !admin;

      const pageLocals = { site, limit: user ? limitFor(user) : globalLimit(), loggedIn: !!user, admin };
      if (req.method === 'GET' && closed && ['/', '/dashboard', '/admin'].includes(url.pathname)) {
        return await renderPage(req, res, '/maintenance', { ...pageLocals, status: 503 });
      }
      if (req.method === 'GET' && url.pathname === '/') return await renderPage(req, res, '/', pageLocals);
      if (req.method === 'GET' && url.pathname === '/dashboard') {
        if (!user) return redirect(res, '/login');
        return await renderPage(req, res, '/dashboard', pageLocals);
      }
      if (req.method === 'GET' && url.pathname === '/admin') {
        if (!user) return redirect(res, '/login');
        if (!admin) return redirect(res, '/dashboard');
        return await renderPage(req, res, '/admin', pageLocals);
      }
      // Live preview for the start page editor, shown in a frame on /admin
      const pv = url.pathname.match(/^\/admin\/preview\/([0-9a-f]{24})(\/theme\.css)?$/);
      if (req.method === 'GET' && pv) {
        const draft = admin && previews.get(pv[1]);
        if (!draft) throw new HttpError(404, 'Preview expired.');
        res.setHeader('Content-Security-Policy', CSP.replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
        if (pv[2]) {
          res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end(renderTheme(draft.site));
        }
        // The draft's texts, colors and CSS instead of the saved ones, seen as a visitor
        return await renderPage(req, res, '/', {
          site: draft.site,
          limit: draft.site.limits.freeBots ?? freeBotLimit,
          loggedIn: false,
          admin: false,
          themeHref: `/admin/preview/${pv[1]}/theme.css`,
        });
      }
      if (req.method === 'GET' && url.pathname === '/theme.css') {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(renderTheme(site));
      }
      if (req.method === 'GET' && !url.pathname.startsWith('/api/') && (await serveStatic(res, url.pathname))) return;

      if (url.pathname === '/login' && req.method === 'GET') {
        if (user) return redirect(res, '/dashboard');
        const state = randomBytes(16).toString('hex');
        const params = new URLSearchParams({ response_type: 'code', client_id: clientId, scope: 'identify', redirect_uri: redirectUri, state, prompt: 'none' });
        return redirect(res, `https://discord.com/oauth2/authorize?${params}`, { 'Set-Cookie': cookie(STATE_COOKIE, state, 10 * 60_000, '/auth') });
      }
      if (url.pathname === '/auth/callback' && req.method === 'GET') return await oauthCallback(req, res, url);

      if (!url.pathname.startsWith('/api/')) throw new HttpError(404, 'Not found.');

      if (req.method === 'POST') {
        // Same-origin JSON only: blocks cross-site form posts (CSRF)
        if (req.headers.origin && req.headers.origin !== origin) throw new HttpError(403, 'Cross-site request blocked.');
        if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
      }

      if (url.pathname === '/api/logout' && req.method === 'POST') {
        store.deleteSession(sessionToken);
        return send(res, 200, { ok: true }, { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) });
      }

      if (url.pathname === '/api/session' && req.method === 'GET') return send(res, 200, { loggedIn: !!user, admin, freeBotLimit: globalLimit() });

      if (!user) throw new HttpError(401, 'Log in with Discord to continue.');
      if (closed) throw new HttpError(503, site.maintenance.message);

      if (url.pathname.startsWith('/api/admin/')) {
        if (!admin) throw new HttpError(403, 'Only admins can do that.');
        return await adminApi(req, res, url);
      }

      if (url.pathname === '/api/me' && req.method === 'GET') return send(res, 200, me(user));
      if (url.pathname === '/api/bots' && req.method === 'POST') {
        const bot = await addBot(user, await readJson(req));
        return send(res, 201, { bot });
      }
      // Sound, status and behaviour settings (saved even while the bot is offline)
      const sm = url.pathname.match(/^\/api\/bots\/(\d+|main)\/settings$/);
      if (sm && req.method === 'POST' && sm[1] === MAIN) {
        ownBot(user, MAIN);
        mainSettings = normalizeSettings(await readJson(req), mainSettings);
        store.setSetting('mainBot', mainSettings);
        await main.instance.applySettings(mainSettings);
        return send(res, 200, { settings: mainSettings });
      }
      if (sm && req.method === 'POST') {
        const bot = ownBot(user, sm[1]);
        const settings = normalizeSettings(await readJson(req), store.botSettings(bot));
        store.saveSettings(bot.id, settings);
        await bots.applySettings(bot.id, settings);
        return send(res, 200, { settings });
      }

      // Player controls for one of the user's running bots
      const p = url.pathname.match(/^\/api\/bots\/(\d+|main)\/(state|events|search|guilds\/(\d+)\/(\w+))$/);
      if (p) {
        const bot = ownBot(user, p[1]);
        const controller = bot.main ? main.controller : bots.controller(bot.id);
        if (!controller) throw new HttpError(409, 'Start the bot to control it.');
        if (req.method === 'GET' && p[2] === 'state') return send(res, 200, controller.state());
        if (req.method === 'GET' && p[2] === 'events') return streamState(req, res, controller);
        if (req.method === 'GET' && p[2] === 'search') {
          return send(res, 200, { tracks: await controller.search((url.searchParams.get('q') ?? '').trim().slice(0, 200)) });
        }
        if (req.method === 'POST' && p[3]) {
          const result = await controller.run(p[3], p[4], await readJson(req));
          return send(res, 200, { ok: true, ...(result ?? {}) });
        }
      }

      const m = url.pathname.match(/^\/api\/bots\/(\d+|main)\/(start|stop|remove)$/);
      if (m && req.method === 'POST') {
        await actions[m[2]](user, m[1]);
        return send(res, 200, me(user));
      }
      throw new HttpError(404, 'Not found.');
    } catch (err) {
      if (!(err instanceof HttpError)) console.error('Site error:', err);
      if (res.headersSent) return res.end();
      return send(res, err.status ?? 500, { error: err instanceof HttpError ? err.message : 'Something went wrong on our side. Try again.' });
    }
  });

  server.listen(port, host, () => console.log(`Website running at ${publicUrl} (listening on ${host}:${port})`));
  return server;
}
