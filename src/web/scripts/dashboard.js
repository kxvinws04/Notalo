const $ = (id) => document.getElementById(id);
const icon = (name) => `/icons.svg#i-${name}`;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

let me = null; // { user, limit, bots }
let selected = null; // bot id, or 'add'
let tab = 'player'; // player | sound | status | settings
let live = null; // player state of the selected bot
let liveBotId = null;
let events = null;
let syncedAt = 0;
let guildId = null;
let selectedChannel = null;
let seeking = false;
let volumeTimer = null;
let pollTimer = null;
let streamFailures = 0; // live stream errors in a row

// Autoplay is covered by the Auto DJ button
const REPEAT_ORDER = ['off', 'queue', 'track'];
const REPEAT_LABEL = { off: 'Repeat: off', queue: 'Repeat queue', track: 'Repeat track', autoplay: 'Autoplay similar songs' };
const REPEAT_ICON = { off: 'repeat', queue: 'repeat', track: 'repeat-1', autoplay: 'infinity' };

// ---------- helpers ----------
const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) node.append(c);
  return node;
};
function svg(name, cls = 'ic ic-sm') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', icon(name));
  s.append(use);
  return s;
}
const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hr = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return hr ? `${hr}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const setFill = (input) => input.style.setProperty('--p', `${(input.value / input.max) * 100 || 0}%`);
function replay(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}

// ---------- motion ----------
// Plays the rise-in animation on a container's children, then removes it so re-renders don't replay it
function enter(node) {
  if (!node || reduceMotion.matches) return;
  [...node.querySelectorAll('.stagger')].forEach((list) => [...list.children].forEach((c, i) => c.style.setProperty('--i', i)));
  replay(node, 'enter');
  clearTimeout(node.enterTimer);
  node.enterTimer = setTimeout(() => node.classList.remove('enter'), 1400);
}
// Light that follows the pointer over cards
const GLOW = '.card, .effect, .setting-card, .form-card, .status-option, .eq-card';
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest?.(GLOW);
  if (el) {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  }
  // The cover tilts towards the pointer
  const cover = e.target.closest?.('.cover-box');
  if (cover && !reduceMotion.matches) {
    const r = cover.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    cover.classList.add('tilting');
    cover.style.transform = `perspective(800px) rotateY(${x * 14}deg) rotateX(${-y * 14}deg) scale(1.03)`;
  }
}, { passive: true });
document.addEventListener('pointerout', (e) => {
  const cover = e.target.closest?.('.cover-box');
  if (cover && !cover.contains(e.relatedTarget)) {
    cover.classList.remove('tilting');
    cover.style.transform = '';
  }
});
// The line under the active tab slides to its new place
const tabIndicator = h('span', { className: 'tab-indicator' });
function placeIndicator() {
  const cur = $('tabs').querySelector('[aria-current]');
  if (!cur) return;
  tabIndicator.style.width = `${cur.offsetWidth - 20}px`;
  tabIndicator.style.transform = `translateX(${cur.offsetLeft + 10}px)`;
}
addEventListener('resize', placeIndicator);

let toastTimer;
function toast(text, isError = false) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (res.status === 401) {
    location.href = '/login';
    throw new Error('Logged out');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

function confirmDialog({ title, text, ok }) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-ok').textContent = ok;
  $('confirm').showModal();
  return new Promise((resolve) => {
    const done = (value) => {
      $('confirm').close();
      $('confirm-ok').onclick = $('confirm-cancel').onclick = null;
      resolve(value);
    };
    $('confirm-ok').onclick = () => done(true);
    $('confirm-cancel').onclick = () => done(false);
    $('confirm').onclose = () => resolve(false);
  });
}

const currentBot = () => me?.bots.find((b) => b.id === selected) ?? null;
const currentGuild = () => live?.guilds.find((g) => g.id === guildId) ?? null;

// ---------- routing ----------
const TABS = [
  { id: 'player', label: 'Player', icon: 'disc' },
  { id: 'sound', label: 'Sound', icon: 'volume' },
  { id: 'status', label: 'Status', icon: 'bot' },
  { id: 'settings', label: 'Settings', icon: 'headphones' },
];

function route() {
  const hash = location.hash.slice(1);
  tab = 'player';
  if (hash === 'add') selected = 'add';
  else if (hash.startsWith('bot-')) {
    const [id, t] = hash.slice(4).split('/');
    // The main bot (admins only) has the id "main"
    selected = id === 'main' ? 'main' : Number(id);
    if (TABS.some((x) => x.id === t)) tab = t;
  } else selected = null;
  if (selected !== 'add' && !currentBot()) selected = me.bots[0]?.id ?? 'add';
}
addEventListener('hashchange', () => {
  if (!me) return;
  route();
  render();
});

// ---------- account data ----------
async function refresh() {
  clearTimeout(pollTimer);
  try {
    me = await api('/api/me');
    route();
    render();
  } catch (err) {
    if (err.message !== 'Logged out') toast(err.message, true);
  }
  // Check often while a bot is starting, otherwise now and then for server counts
  const starting = me?.bots.some((b) => b.status === 'starting');
  pollTimer = setTimeout(refresh, starting ? 2000 : 20_000);
}

function statusText(bot) {
  if (bot.status === 'online') return bot.servers ? `Online in ${bot.servers} ${bot.servers === 1 ? 'server' : 'servers'}` : 'Online, not in a server yet';
  if (bot.status === 'starting') return 'Starting…';
  if (bot.status === 'error') return 'Offline';
  return 'Stopped';
}

// ---------- render: sidebar ----------
function renderSidebar() {
  const { user, bots, limit } = me;
  const own = bots.filter((b) => !b.main).length;
  $('user-avatar').src = user.avatar;
  $('user-name').textContent = user.name;
  $('usage-text').textContent = `${own} of ${limit}`;
  $('usage-bar').style.width = `${limit ? Math.min(100, (own / limit) * 100) : 100}%`;
  $('usage-bar').classList.toggle('full', own >= limit);
  $('admin-link').hidden = !me.admin;
  const a = me.announcement;
  $('announce').hidden = !a;
  if (a) {
    $('announce').className = `announce tone-${a.tone}`;
    $('announce-text').textContent = a.text.replace(/[`*]/g, '');
    $('announce-link').hidden = !(a.linkUrl && a.linkText);
    $('announce-link').textContent = a.linkText;
    if (a.linkUrl) $('announce-link').href = a.linkUrl;
  }

  $('bot-nav').replaceChildren(...bots.map((b) => {
    const link = h('a', { className: 'bot-link', href: `#bot-${b.id}` },
      h('span', { className: 'bot-link-avatar' }, h('img', { src: b.avatar || '', alt: '' }), h('span', { className: `dot ${b.status}` })),
      h('span', { className: 'bot-link-text' },
        h('span', { className: 'bot-link-name' }, h('span', { textContent: b.name }), b.main ? h('span', { className: 'tag-main', textContent: 'Main' }) : null),
        h('span', { className: 'bot-link-status', textContent: statusText(b) })));
    if (b.id === selected) link.setAttribute('aria-current', 'page');
    return link;
  }));
  if (selected === 'add') $('nav-add').setAttribute('aria-current', 'page');
  else $('nav-add').removeAttribute('aria-current');
}

// ---------- render: main ----------
function render() {
  renderSidebar();
  const addView = selected === 'add';
  $('add-view').hidden = !addView;
  $('bot-view').hidden = addView;
  if (addView) {
    renderAdd();
    connect(null);
    return;
  }
  renderBot();
}

function renderAdd() {
  const full = me.bots.filter((b) => !b.main).length >= me.limit;
  $('add-form').hidden = full;
  $('limit-note').hidden = !full;
  $('limit-note').textContent = `You're using all ${me.limit} free bots. Remove one to add a different bot.`;
  document.title = `Add a bot | ${me?.siteName || 'Notalo'}`;
}

function showMessage({ iconName, title, text, action }) {
  $('player-area').hidden = true;
  $('guild-picker').hidden = true;
  $('bot-message').hidden = false;
  $('bot-message-icon').setAttribute('href', icon(iconName));
  $('bot-message-title').textContent = title;
  $('bot-message-text').textContent = text;
  $('bot-message-action').replaceChildren(...(action ? [action] : []));
}

let shownView = null; // bot, tab and status shown, to animate only when it changes
function renderBot() {
  const bot = currentBot();
  document.title = `${bot.name} | ${me?.siteName || 'Notalo'}`;
  if ($('bot-avatar').getAttribute('src') !== bot.avatar) $('bot-avatar').src = bot.avatar || '';
  $('bot-name').textContent = bot.name;
  $('bot-dot').className = `dot ${bot.status}`;
  $('bot-status').textContent = statusText(bot);
  $('invite').href = bot.inviteUrl;
  $('invite').hidden = bot.status !== 'online';
  const running = bot.status === 'online' || bot.status === 'starting';
  $('toggle-text').textContent = running ? 'Stop' : 'Start';
  $('toggle').disabled = bot.status === 'starting';
  // The main bot runs with the site; it can't be stopped or removed here
  $('toggle').hidden = !!bot.main;
  $('remove').hidden = !!bot.main;
  $('bot-error').hidden = !bot.error;
  $('bot-error').textContent = bot.error ?? '';

  $('tabs').replaceChildren(...TABS.map((t) => {
    const a = h('a', { className: 'tab', href: `#bot-${bot.id}${t.id === 'player' ? '' : `/${t.id}`}` }, svg(t.icon), h('span', { textContent: t.label }));
    if (t.id === tab) a.setAttribute('aria-current', 'page');
    return a;
  }), tabIndicator);
  requestAnimationFrame(placeIndicator);
  const viewKey = `${bot.id}:${tab}:${bot.status}`;
  const opened = viewKey !== shownView;
  shownView = viewKey;
  if (opened) requestAnimationFrame(() => enter(tab === 'player' ? ($('player-area').hidden ? $('bot-message') : $('player-area')) : $(`${tab}-view`)));
  for (const t of ['sound', 'status', 'settings']) $(`${t}-view`).hidden = tab !== t;
  if (tab !== 'player') {
    $('player-area').hidden = true;
    $('bot-message').hidden = true;
    $('guild-picker').hidden = true;
    connect(bot.status === 'online' ? bot.id : null);
    renderSettingsTab(bot);
    return;
  }

  if (bot.status !== 'online') {
    connect(null);
    const start = h('button', { className: 'btn btn-light', type: 'button', textContent: bot.status === 'error' ? 'Try again' : 'Start bot' });
    start.addEventListener('click', () => toggleBot(true));
    if (bot.status === 'starting') showMessage({ iconName: 'power', title: 'Starting', text: 'This usually takes a few seconds.' });
    else showMessage({ iconName: 'power', title: `${bot.name} is offline`, text: 'Start it to play music and control it from here.', action: start });
    return;
  }
  connect(bot.id);
  if (live && liveBotId === bot.id) renderLive();
  else showMessage({ iconName: 'disc', title: 'Connecting', text: 'Loading the player…' });
}

// ---------- live player ----------
function connect(botId) {
  if (liveBotId === botId && events) return;
  events?.close();
  events = null;
  live = null;
  liveBotId = botId;
  if (botId == null) return;
  guildId = localStorage.getItem(`notalo.guild.${botId}`);
  events = new EventSource(`/api/bots/${botId}/events`);
  events.onmessage = (e) => {
    streamFailures = 0;
    live = JSON.parse(e.data);
    syncedAt = performance.now();
    if (selected === botId) {
      renderLive();
      if (tab === 'status') renderPreview();
    }
  };
  events.onerror = () => {
    // The stream ends when the bot stops; refresh to show its new status
    if (events?.readyState === EventSource.CLOSED) {
      events = null;
      // Wait a little longer after each failure so a bot that can't be reached isn't asked again and again
      const delay = Math.min(30_000, 500 * 2 ** streamFailures++);
      setTimeout(refresh, delay);
    }
  };
}

const stageBgs = document.querySelectorAll('.stage-bg');
let lastCover;
let bgIndex = 0;
function setBackdrop(src) {
  if (src === lastCover) return;
  lastCover = src;
  bgIndex = 1 - bgIndex;
  stageBgs[bgIndex].style.backgroundImage = src ? `url(${JSON.stringify(src)})` : '';
  stageBgs[bgIndex].classList.add('on');
  stageBgs[1 - bgIndex].classList.remove('on');
}

// The cover's main colour tints the stage (glow and backdrop)
const accentCache = new Map();
function setAccent(rgb) {
  $('stage').style.setProperty('--accent', rgb ? rgb.join(' ') : '255 255 255');
}
// Main colour of an image as [r, g, b], or null when it can't be read
function sampleColor(src) {
  if (!src) return Promise.resolve(null);
  if (accentCache.has(src)) return Promise.resolve(accentCache.get(src));
  return new Promise((resolve) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    let rgb = null;
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 24;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 24, 24);
      const d = ctx.getImageData(0, 0, 24, 24).data;
      let r = 0, g = 0, b = 0, w = 0;
      for (let i = 0; i < d.length; i += 4) {
        const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
        const light = (max + min) / 510;
        // Favour colourful, mid-bright pixels over greys, black and white
        const weight = ((max - min) / 255) ** 2 * (light > 0.15 && light < 0.85 ? 1 : 0.1) + 0.002;
        r += d[i] * weight; g += d[i + 1] * weight; b += d[i + 2] * weight; w += weight;
      }
      rgb = [r / w, g / w, b / w];
      // Lift dark colours so the glow stays visible on black
      const peak = Math.max(...rgb) || 1;
      if (peak < 170) rgb = rgb.map((v) => (v / peak) * 170);
      rgb = rgb.map(Math.round);
    } catch {
      // The image host doesn't allow reading pixels; keep the neutral look
    }
    accentCache.set(src, rgb);
    resolve(rgb);
  };
  img.onerror = () => {
    accentCache.set(src, null);
    resolve(null);
  };
  img.src = src;
  });
}
function applyAccent(src) {
  if (!src) return setAccent(null);
  sampleColor(src).then((rgb) => lastCover === src && setAccent(rgb));
}

let lastTrackKey;
function renderLive() {
  if (tab !== 'player') return;
  const bot = currentBot();
  const guilds = live.guilds;
  if (!guilds.length) {
    const invite = h('a', { className: 'btn btn-light', href: bot.inviteUrl, target: '_blank', rel: 'noopener', textContent: 'Invite to a server' });
    return showMessage({ iconName: 'user-plus', title: 'Invite your bot', text: `${bot.name} is online but not in any server yet. Invite it, then come back here to play music.`, action: invite });
  }
  if (!guilds.some((g) => g.id === guildId)) guildId = guilds[0].id;

  $('bot-message').hidden = true;
  $('player-area').hidden = false;
  $('guild-picker').hidden = false;

  const options = guilds.map((g) => `${g.id}:${g.name}`).join('|');
  if ($('guild-select').dataset.options !== options) {
    $('guild-select').dataset.options = options;
    $('guild-select').replaceChildren(...guilds.map((g) => h('option', { value: g.id, textContent: g.name })));
  }
  $('guild-select').value = guildId;

  const guild = currentGuild();
  const gIcon = guild.icon;
  if (gIcon && $('guild-icon').getAttribute('src') !== gIcon) $('guild-icon').src = gIcon;
  $('guild-icon').hidden = !gIcon;

  const q = guild.queue;
  const t = q?.current;

  // Stage
  setBackdrop(t?.thumbnail ?? null);
  applyAccent(t?.thumbnail ?? null);
  $('cover').hidden = !t?.thumbnail;
  $('cover-empty').hidden = !!t?.thumbnail;
  if (t?.thumbnail && $('cover').getAttribute('src') !== t.thumbnail) $('cover').src = t.thumbnail;
  const key = `${guild.id}:${t?.id ?? 'none'}`;
  if (key !== lastTrackKey) {
    lastTrackKey = key;
    $('now-title').textContent = t ? t.title : 'Nothing playing';
    $('now-artist').replaceChildren(t ? h('a', { href: t.url, target: '_blank', rel: 'noopener', textContent: t.author }) : 'Search for a song to start.');
    if (!reduceMotion.matches) replay(document.querySelector('.stage-inner'), 'swap');
  }
  $('eq').hidden = !t;
  $('eq').classList.toggle('paused', !!q?.paused);
  $('now-where-text').textContent = q?.channel
    ? `${q.paused ? 'Paused' : 'Playing'} in ${q.channel.name}${t?.autoDj ? `, Auto DJ pick ${t.autoDj}` : t?.requestedBy ? `, added by ${t.requestedBy}` : ''}`
    : `In ${guild.name}`;
  $('stage').classList.toggle('is-paused', !!q?.paused);
  $('controls').hidden = !t;

  if (t) {
    $('playpause').classList.toggle('paused', q.paused);
    $('playpause').setAttribute('aria-label', q.paused ? 'Play' : 'Pause');
    $('dur').textContent = t.durationMS ? t.duration : '–:––';
    $('seek').max = t.durationMS || 1;
    $('seek').disabled = !t.durationMS;
    $('repeat').title = REPEAT_LABEL[q.repeat];
    $('autodj').classList.toggle('active', q.autoDj.enabled);
    $('autodj').setAttribute('aria-pressed', String(q.autoDj.enabled));
    $('autodj').title = q.autoDj.enabled ? 'Auto DJ: on. It keeps lining up songs that fit.' : 'Auto DJ: off';
    $('repeat').classList.toggle('active', q.repeat !== 'off');
    $('repeat-icon').setAttribute('href', icon(REPEAT_ICON[q.repeat]));
    $('prev').disabled = !q.hasHistory;
    if (!volumeTimer && document.activeElement !== $('volume')) {
      $('volume').value = q.volume;
      $('volume-val').textContent = q.volume;
      $('volume-icon').setAttribute('href', icon(q.volume === 0 ? 'volume-x' : 'volume'));
      setFill($('volume'));
    }
    tick();
  }

  // Voice channel choice only matters before the bot joins one
  $('channel-field').hidden = !!q?.channel || !guild.voiceChannels.length;
  if (!guild.voiceChannels.some((c) => c.id === selectedChannel)) {
    selectedChannel = [...guild.voiceChannels].sort((a, b) => b.listeners - a.listeners)[0]?.id ?? null;
  }
  const vcKey = guild.voiceChannels.map((c) => `${c.id}:${c.name}:${c.listeners}`).join('|') + `#${selectedChannel}`;
  if ($('channels').dataset.key !== vcKey) {
    $('channels').dataset.key = vcKey;
    $('channels').replaceChildren(...guild.voiceChannels.map((c) => {
      const chip = h('button', { type: 'button', className: 'chip', role: 'radio' },
        svg('headphones'), h('span', { textContent: c.name }),
        c.listeners ? h('span', { className: 'chip-count', textContent: String(c.listeners) }) : null);
      chip.setAttribute('aria-checked', String(c.id === selectedChannel));
      chip.addEventListener('click', () => {
        selectedChannel = c.id;
        renderLive();
      });
      return chip;
    }));
  }

  renderQueue(q);
}

function trackRow(t, ...extra) {
  return [
    h('img', { className: 'thumb', src: t.thumbnail || '', alt: '', loading: 'lazy' }),
    h('span', { className: 'track-text' },
      h('span', { className: 'track-title', textContent: t.title, title: t.title }),
      h('span', { className: 'track-artist' },
        t.autoDj ? h('span', { className: 'dj-tag', title: `Auto DJ pick, ${t.autoDj}` }, svg('sparkles', 'ic'), 'Auto DJ') : null,
        t.author)),
    h('span', { className: 'time', textContent: t.duration }),
    ...extra,
  ];
}
function rowButton(label, name, onClick) {
  const b = h('button', { className: 'icon-btn', type: 'button', title: label, ariaLabel: label }, svg(name));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

function renderQueue(q) {
  const tracks = q?.tracks ?? [];
  const total = tracks.reduce((s, t) => s + (t.durationMS || 0), 0);
  $('queue-meta').textContent = tracks.length ? `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}${total ? `, ${fmt(total)}` : ''}` : '';
  $('queue-empty').hidden = tracks.length > 0;
  $('queue-actions').hidden = !tracks.length;

  // Moved rows glide to their new place
  const before = new Map([...$('queue').children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
  $('queue').replaceChildren(...tracks.map((t, i) => {
    const li = h('li', { draggable: true, tabIndex: 0, title: 'Double-click to play now' },
      h('span', { className: 'index', textContent: String(i + 1) }),
      ...trackRow(t, h('span', { className: 'row-actions' },
        i > 0 ? rowButton('Play next', 'play-next', () => act('move', { trackId: t.id, to: 0 })) : null,
        rowButton('Remove from queue', 'x', () => act('remove', { trackId: t.id })))));
    li.dataset.id = t.id;
    li.dataset.index = i;
    li.addEventListener('dblclick', () => act('jump', { trackId: t.id }));
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') act('jump', { trackId: t.id });
    });
    return li;
  }));
  if (reduceMotion.matches) return;
  for (const li of $('queue').children) {
    const old = before.get(li.dataset.id);
    if (old === undefined) continue;
    const dy = old - li.getBoundingClientRect().top;
    if (Math.abs(dy) > 1) li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }
}

function tick() {
  const q = currentGuild()?.queue;
  if (!q?.current || seeking || $('player-area').hidden) return;
  const elapsed = q.paused ? 0 : performance.now() - syncedAt;
  const pos = Math.min(q.position + elapsed, q.current.durationMS || Infinity);
  $('seek').value = q.current.durationMS ? pos : 0;
  $('pos').textContent = fmt(pos);
  setFill($('seek'));
}
setInterval(tick, 500);

// ---------- player actions ----------
async function act(action, body = {}) {
  try {
    return await api(`/api/bots/${liveBotId}/guilds/${guildId}/${action}`, body);
  } catch (err) {
    toast(err.message, true);
    return null;
  }
}

document.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', async () => {
  const action = b.dataset.action;
  if (action === 'stop' && !(await confirmDialog({ title: 'Stop and leave?', text: 'This clears the queue and the bot leaves the voice channel.', ok: 'Stop and leave' }))) return;
  if (action === 'clear' && !(await confirmDialog({ title: 'Clear the queue?', text: 'All upcoming songs are removed. The current song keeps playing.', ok: 'Clear queue' }))) return;
  const feedback = { shuffle: 'spin', previous: 'nudge-left', skip: 'nudge-right' }[action];
  if (feedback) replay(b, feedback);
  act(action);
}));

$('playpause').addEventListener('click', () => {
  const q = currentGuild()?.queue;
  if (q) act(q.paused ? 'resume' : 'pause');
});
$('autodj').addEventListener('click', async () => {
  const q = currentGuild()?.queue;
  if (!q) return;
  const enabled = !q.autoDj.enabled;
  const r = await act('autodj', { enabled });
  if (!r) return;
  if (enabled) toast('Auto DJ is on. Songs you add still play first.');
  else toast(r.removed ? `Auto DJ is off. Removed ${r.removed} of its picks.` : 'Auto DJ is off.');
});
$('repeat').addEventListener('click', () => {
  const q = currentGuild()?.queue;
  if (!q) return;
  const next = REPEAT_ORDER[(REPEAT_ORDER.indexOf(q.repeat) + 1) % REPEAT_ORDER.length];
  act('repeat', { mode: next }).then((r) => r && toast(REPEAT_LABEL[next]));
});
$('seek').addEventListener('input', () => {
  seeking = true;
  $('pos').textContent = fmt($('seek').value);
  setFill($('seek'));
});
$('seek').addEventListener('change', async () => {
  await act('seek', { position: Number($('seek').value) });
  seeking = false;
});
$('volume').addEventListener('input', () => {
  const v = $('volume').value;
  $('volume-val').textContent = v;
  $('volume-icon').setAttribute('href', icon(Number(v) === 0 ? 'volume-x' : 'volume'));
  setFill($('volume'));
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(async () => {
    await act('volume', { value: Number(v) });
    volumeTimer = null;
  }, 150);
});
$('guild-select').addEventListener('change', () => {
  guildId = $('guild-select').value;
  localStorage.setItem(`notalo.guild.${liveBotId}`, guildId);
  renderLive();
});

// Drag to reorder
let dragId = null;
const queueEl = $('queue');
queueEl.addEventListener('dragstart', (e) => {
  const li = e.target.closest('li');
  dragId = li?.dataset.id;
  li?.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
});
queueEl.addEventListener('dragover', (e) => {
  const li = e.target.closest('li');
  if (!li || !dragId) return;
  e.preventDefault();
  const below = e.offsetY > li.offsetHeight / 2;
  queueEl.querySelectorAll('.drop-above, .drop-below').forEach((n) => n.classList.remove('drop-above', 'drop-below'));
  li.classList.add(below ? 'drop-below' : 'drop-above');
});
queueEl.addEventListener('drop', (e) => {
  e.preventDefault();
  const li = e.target.closest('li');
  if (!li || !dragId) return;
  const from = Number(queueEl.querySelector(`[data-id="${CSS.escape(dragId)}"]`).dataset.index);
  let to = Number(li.dataset.index) + (li.classList.contains('drop-below') ? 1 : 0);
  if (from < to) to -= 1;
  if (to !== from) act('move', { trackId: dragId, to });
});
queueEl.addEventListener('dragend', () => {
  dragId = null;
  queueEl.querySelectorAll('li').forEach((n) => n.classList.remove('dragging', 'drop-above', 'drop-below'));
});

// ---------- search and add ----------
let searchTimer = null;
let searchSeq = 0;
function clearResults() {
  $('results').replaceChildren();
  $('results-hint').hidden = false;
}
// Adding keeps the search text and results, so you can add several songs in a row
async function addSong(query, opts = {}, button = null) {
  const useIcon = button?.querySelector('use');
  if (button) {
    button.disabled = true;
    button.classList.add('loading');
    useIcon?.setAttribute('href', icon('loader'));
  }
  const r = await act('play', { query, channelId: selectedChannel, ...opts });
  if (button) {
    button.classList.remove('loading');
    useIcon?.setAttribute('href', icon(r ? 'check' : 'plus'));
    button.disabled = !!r;
    button.closest('li')?.classList.toggle('added', !!r);
  }
  if (r) toast(r.added > 1 ? `Added ${r.added} songs from ${r.title}` : `Added ${r.title}`);
  return r;
}
const isLink = (q) => /^https?:\/\//i.test(q);

// Typed text only searches; a song is added when it is picked from the results.
// Links are added straight away, since they already name exactly what to play.
async function runSearch(query) {
  clearTimeout(searchTimer);
  const seq = ++searchSeq;
  try {
    const { tracks } = await api(`/api/bots/${liveBotId}/search?q=${encodeURIComponent(query)}`);
    if (seq !== searchSeq) return;
    $('results-hint').hidden = tracks.length > 0;
    if (!tracks.length) $('results-hint').textContent = `No results for "${query}".`;
    $('results').replaceChildren(...tracks.map((t, i) => {
      const add = rowButton(`Add ${t.title}`, 'plus', () => addSong(t.url, { single: true }, add));
      add.classList.add('add-btn');
      const li = h('li', {}, ...trackRow(t, add));
      li.addEventListener('click', () => setActive(i));
      li.addEventListener('dblclick', () => !add.disabled && addSong(t.url, { single: true }, add));
      return li;
    }));
  } catch (err) {
    toast(err.message, true);
  }
}

function setActive(index) {
  const rows = [...$('results').children];
  rows.forEach((li, i) => li.classList.toggle('active', i === index));
  rows[index]?.scrollIntoView({ block: 'nearest' });
}

$('search-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const query = $('search').value.trim();
  if (!query) return $('search').focus();
  const active = $('results').querySelector('li.active .add-btn');
  if (active) {
    if (!active.disabled) active.click();
    return;
  }
  if (!isLink(query)) return runSearch(query);
  $('search-add').disabled = true;
  const r = await addSong(query);
  $('search-add').disabled = false;
  // A pasted link is done once added
  if (r) {
    $('search').value = '';
    $('search-add').textContent = 'Search';
  }
  $('search').focus();
});
$('search').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...$('results').children];
  if (!rows.length) return;
  e.preventDefault();
  const current = rows.findIndex((li) => li.classList.contains('active'));
  setActive(e.key === 'ArrowDown' ? Math.min(current + 1, rows.length - 1) : current - 1);
});
$('queue-find').addEventListener('click', () => $('search').focus());
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  const query = $('search').value.trim();
  $('search-add').textContent = isLink(query) ? 'Add' : 'Search';
  if (!query || isLink(query)) return clearResults();
  searchTimer = setTimeout(() => runSearch(query), 350);
});

document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  if (typing || $('player-area').hidden || $('confirm').open) return;
  if (e.key === '/') {
    e.preventDefault();
    $('search').focus();
  } else if (e.key === ' ' && document.activeElement === document.body) {
    e.preventDefault();
    $('playpause').click();
  }
});


// ---------- sound, status and settings ----------
const FREQS = ['25', '40', '63', '100', '160', '250', '400', '630', '1k', '1.6k', '2.5k', '4k', '6.3k', '10k', '16k'];
const EQ_LOW = -0.25;
const EQ_HIGH = 0.6;
const PRESET_LABEL = { Flat: 'Flat', FullBass: 'Bass', FullBassTreble: 'Bass and treble', FullTreble: 'Treble', LargeHall: 'Large hall', SoftRock: 'Soft rock' };
const EFFECT_INFO = {
  bassboost: ['Bass boost', 'Heavier low end', 'speaker'],
  nightcore: ['Nightcore', 'Faster and higher', 'sparkles'],
  vaporwave: ['Vaporwave', 'Slower and lower', 'wave'],
  '8D': ['8D audio', 'Sound circles around your head', 'orbit'],
  lofi: ['Lo-fi', 'Warm and muffled', 'disc'],
  karaoke: ['Karaoke', 'Removes most of the vocals', 'mic'],
  treble: ['Treble boost', 'Brighter highs', 'sun'],
  normalizer: ['Normalizer', 'Evens out loud and quiet parts', 'gauge'],
  surrounding: ['Surround', 'A wider stereo image', 'headphones'],
  chorus: ['Chorus', 'A thicker, layered sound', 'layers'],
  tremolo: ['Tremolo', 'Pulsing volume', 'activity'],
  reverse: ['Reverse', 'Plays songs backwards', 'rewind'],
};
const STATUS_INFO = {
  online: ['Online', 'Shows a green dot'],
  idle: ['Idle', 'Shows a yellow moon'],
  dnd: ['Do not disturb', 'Shows a red dot'],
  invisible: ['Invisible', 'Appears offline but keeps working'],
};
const ACTIVITY_INFO = { none: ['None', ''], playing: ['Playing', 'Playing'], listening: ['Listening to', 'Listening to'], watching: ['Watching', 'Watching'], competing: ['Competing in', 'Competing in'], custom: ['Custom', ''] };

let draft = null; // settings being edited
let formKey = null; // which bot and tab the forms show
const gainToDb = (g) => {
  const db = 20 * Math.log10(1 + g);
  return `${db > 0.05 ? '+' : ''}${db.toFixed(1)}`;
};

function renderSettingsTab(bot) {
  const key = `${bot.id}:${tab}`;
  // Fill the forms once per bot and tab, so a background refresh never overwrites what you're editing
  if (key === formKey) return;
  formKey = key;
  draft = structuredClone(bot.settings);
  document.querySelectorAll('[data-saved]').forEach((n) => (n.textContent = ''));
  if (tab === 'sound') renderSound();
  if (tab === 'status') renderStatus();
  if (tab === 'settings') renderBehaviour();
}

let saveTimer = null;
let pendingSave = {}; // changes not sent yet, merged so quick edits aren't lost
function saveSettings(partial, delay = 400) {
  Object.assign(draft, partial);
  pendingSave = { ...pendingSave, ...partial };
  const botId = selected;
  const view = $(`${tab}-view`);
  view.querySelectorAll('[data-saved]').forEach((n) => { n.textContent = 'Saving…'; n.classList.add('saving'); });
  clearTimeout(saveTimer);
  return new Promise((resolve) => {
    saveTimer = setTimeout(async () => {
      const body = pendingSave;
      pendingSave = {};
      try {
        const { settings } = await api(`/api/bots/${botId}/settings`, body);
        const bot = me.bots.find((b) => b.id === botId);
        if (bot) bot.settings = settings;
        view.querySelectorAll('[data-saved]').forEach((n) => { n.textContent = 'Saved'; n.classList.remove('saving'); });
        resolve(true);
      } catch (err) {
        view.querySelectorAll('[data-saved]').forEach((n) => { n.textContent = ''; n.classList.remove('saving'); });
        toast(err.message, true);
        resolve(false);
      }
    }, delay);
  });
}

// Sound
function eqY(gain) {
  return 220 - ((Math.max(EQ_LOW, Math.min(EQ_HIGH, gain)) - EQ_LOW) / (EQ_HIGH - EQ_LOW)) * 200;
}
function drawCurve() {
  const pts = draft.eq.map((g, i) => [((i + 0.5) / 15) * 1000, eqY(g)]);
  // Smooth line through the band values (Catmull-Rom as cubic Béziers)
  let d = `M0,${pts[0][1]} L${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  d += ` L1000,${pts.at(-1)[1]}`;
  $('eq-line').setAttribute('d', d);
  $('eq-fill').setAttribute('d', `${d} L1000,240 L0,240 Z`);
}
// Guide lines and labels at the real positions of the top, 0 dB and the bottom
function drawScale() {
  const marks = [EQ_HIGH, EQ_HIGH / 2, 0, EQ_LOW];
  const NS = 'http://www.w3.org/2000/svg';
  $('eq-lines').replaceChildren(...marks.map((g) => {
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', 0); line.setAttribute('x2', 1000);
    line.setAttribute('y1', eqY(g)); line.setAttribute('y2', eqY(g));
    line.setAttribute('class', g === 0 ? 'eq-zero' : 'eq-guide');
    return line;
  }));
  $('eq-scale').replaceChildren(...marks.map((g) => {
    const label = h('span', { textContent: g === 0 ? '0 dB' : `${gainToDb(g).replace('-', '−')}` });
    label.style.top = `${eqY(g)}px`;
    if (g === 0) label.className = 'zero';
    return label;
  }));
}
const samePreset = (gains) => draft.eq.every((g, i) => Math.abs(g - Math.max(EQ_LOW, Math.min(EQ_HIGH, gains[i]))) < 0.011);

function renderPresetChips() {
  const presets = Object.entries(me.options.eqPresets);
  const active = presets.find(([, gains]) => samePreset(gains))?.[0] ?? 'Custom';
  $('eq-current').textContent = active === 'Custom' ? 'Custom curve' : `${PRESET_LABEL[active] ?? active} preset`;
  const chips = presets.map(([name, gains]) => {
    const chip = h('button', { type: 'button', className: 'preset', role: 'radio', textContent: PRESET_LABEL[name] ?? name });
    chip.setAttribute('aria-checked', String(name === active));
    chip.addEventListener('click', () => {
      const target = gains.map((g) => Math.round(Math.max(EQ_LOW, Math.min(EQ_HIGH, g)) * 100) / 100);
      morphEq(target);
      saveSettings({ eq: target });
    });
    return chip;
  });
  $('eq-presets').replaceChildren(...chips);
}

// Moves the sliders and curve smoothly from the current values to new ones
let morphFrame = 0;
function morphEq(target) {
  cancelAnimationFrame(morphFrame);
  if (reduceMotion.matches) return setEq(target);
  const from = [...draft.eq], start = performance.now(), ms = 450;
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms), k = 1 - (1 - t) ** 4;
    setEq(from.map((g, i) => g + (target[i] - g) * k));
    if (t < 1) morphFrame = requestAnimationFrame(step);
  };
  morphFrame = requestAnimationFrame(step);
}
function setEq(gains) {
  draft.eq = gains.map((g) => Math.round(g * 100) / 100);
  $('eq-bands').querySelectorAll('input').forEach((input, i) => {
    input.value = draft.eq[i];
    setFill(input);
    const band = input.closest('.band');
    band.querySelector('.band-db').textContent = gainToDb(draft.eq[i]);
    band.classList.toggle('changed', Math.abs(draft.eq[i]) >= 0.01);
  });
  drawCurve();
  renderPresetChips();
}

function renderSound() {
  if (!$('eq-bands').children.length) {
    $('eq-bands').replaceChildren(...FREQS.map((f, i) => {
      const input = h('input', { type: 'range', className: 'range band-range', min: EQ_LOW, max: EQ_HIGH, step: 0.01, value: 0 });
      input.setAttribute('aria-label', `${f} Hz`);
      input.addEventListener('input', () => {
        const gains = [...draft.eq];
        gains[i] = Number(input.value);
        setEq(gains);
        saveSettings({ eq: draft.eq });
      });
      return h('div', { className: 'band' },
        h('span', { className: 'band-db', textContent: '0.0' }),
        h('span', { className: 'band-slider' }, input),
        h('span', { className: 'band-freq', textContent: f }));
    }));
  }
  drawScale();
  setEq(draft.eq);
  renderEffects();
}

function renderEffects() {
  $('effects').replaceChildren(...me.options.effects.map((id) => {
    const [label, text, iconName] = EFFECT_INFO[id] ?? [id, '', 'sparkles'];
    const on = draft.effects.includes(id);
    const tile = h('button', { type: 'button', className: 'effect' },
      h('span', { className: 'effect-top' }, h('span', { className: 'tile-icon' }, svg(iconName, 'ic')), h('span', { className: 'switch switch-sm', ariaHidden: 'true' })),
      h('span', { className: 'effect-text' }, h('span', { className: 'effect-name', textContent: label }), h('span', { className: 'effect-desc', textContent: text })));
    tile.setAttribute('aria-pressed', String(on));
    tile.querySelector('.switch').setAttribute('aria-checked', String(on));
    tile.addEventListener('click', () => {
      const effects = on ? draft.effects.filter((e) => e !== id) : [...draft.effects, id];
      draft.effects = effects;
      renderEffects();
      if (!on) $('effects').children[me.options.effects.indexOf(id)]?.classList.add('just-on');
      saveSettings({ effects }, 0).then((ok) => ok && toast(on ? `${label} off` : `${label} on`));
    });
    return tile;
  }));
  const count = draft.effects.length;
  $('effects-count').textContent = count ? `${count} on` : 'All off';
  $('effects-count').classList.toggle('on', count > 0);
}

$('eq-reset').addEventListener('click', () => {
  morphEq(Array(15).fill(0));
  saveSettings({ eq: Array(15).fill(0) }, 0);
});

// Status
function renderStatus() {
  const p = draft.presence;
  $('status-options').replaceChildren(...Object.entries(STATUS_INFO).map(([id, [label, text]]) => {
    const opt = h('button', { type: 'button', className: 'status-option', role: 'radio' },
      h('span', { className: `presence-dot ${id}` }),
      h('span', { className: 'effect-text' }, h('span', { className: 'effect-name', textContent: label }), h('span', { className: 'effect-desc', textContent: text })));
    opt.setAttribute('aria-checked', String(p.status === id));
    opt.addEventListener('click', () => {
      p.status = id;
      renderStatus();
      renderPreview(true);
    });
    return opt;
  }));
  $('activity-types').replaceChildren(...Object.entries(ACTIVITY_INFO).map(([id, [label]]) => {
    const b = h('button', { type: 'button', role: 'radio', textContent: label });
    b.setAttribute('aria-checked', String(p.type === id));
    b.addEventListener('click', () => {
      p.type = id;
      renderStatus();
      renderPreview(true);
      if (id !== 'none') $('activity-text').focus();
    });
    return b;
  }));
  $('activity-text-row').hidden = p.type === 'none';
  $('activity-prefix').textContent = ACTIVITY_INFO[p.type][1];
  $('activity-prefix').hidden = !ACTIVITY_INFO[p.type][1];
  if (document.activeElement !== $('activity-text')) $('activity-text').value = p.text;
  $('now-playing').setAttribute('aria-checked', String(p.nowPlaying));
  renderPreview();
}
function renderPreview(bounce = false) {
  const bot = currentBot();
  if (!bot || !draft) return;
  if (bounce) replay($('profile'), 'changed');
  const p = draft.presence;
  if ($('preview-avatar').getAttribute('src') !== (bot.avatar || '')) {
    $('preview-avatar').src = bot.avatar || '';
    sampleColor(bot.avatar).then((rgb) => $('profile').style.setProperty('--accent', rgb ? rgb.join(' ') : '120 120 120'));
  }
  $('preview-name').textContent = bot.name;
  $('preview-dot').className = `presence-dot ${p.status}`;
  const playing = live?.guilds.map((g) => g.queue?.current).find(Boolean);
  let prefix = ACTIVITY_INFO[p.type][1];
  let text = p.type === 'none' ? '' : p.text;
  if (p.nowPlaying && playing) {
    prefix = 'Listening to';
    text = `${playing.title} - ${playing.author}`;
  }
  $('preview-activity').replaceChildren(...(text ? [prefix ? h('strong', { textContent: prefix }) : '', h('span', { textContent: text })] : ['No activity']));
  $('preview-activity').classList.toggle('muted', !text);
}
$('activity-text').addEventListener('input', () => {
  draft.presence.text = $('activity-text').value;
  renderPreview();
});
$('now-playing').addEventListener('click', () => {
  draft.presence.nowPlaying = !draft.presence.nowPlaying;
  renderStatus();
});
$('status-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('status-save').disabled = true;
  const ok = await saveSettings({ presence: draft.presence }, 0);
  $('status-save').disabled = false;
  if (ok) toast(currentBot()?.status === 'online' ? 'Status updated' : 'Status saved. It shows when the bot is online.');
});

// Behaviour
function renderBehaviour() {
  $('set-247').setAttribute('aria-checked', String(draft.stay247));
  $('set-announce').setAttribute('aria-checked', String(draft.announce));
  $('set-volume').value = draft.defaultVolume;
  $('set-volume-val').textContent = draft.defaultVolume;
  setFill($('set-volume'));
}
$('set-247').addEventListener('click', () => {
  saveSettings({ stay247: !draft.stay247 }, 0);
  renderBehaviour();
  if (draft.stay247) replay($('set-247').closest('.setting-card'), 'just-on');
});
$('set-announce').addEventListener('click', () => {
  saveSettings({ announce: !draft.announce }, 0);
  renderBehaviour();
  if (draft.announce) replay($('set-announce').closest('.setting-card'), 'just-on');
});
$('set-volume').addEventListener('input', () => {
  $('set-volume-val').textContent = $('set-volume').value;
  if (Number($('set-volume').value) % 10 === 0) replay($('set-volume-val'), 'bump');
  setFill($('set-volume'));
  saveSettings({ defaultVolume: Number($('set-volume').value) });
});

// ---------- bot management ----------
async function toggleBot(start) {
  const bot = currentBot();
  $('toggle').disabled = true;
  try {
    me = await api(`/api/bots/${bot.id}/${start ? 'start' : 'stop'}`, {});
    toast(start ? `${bot.name} is starting` : `${bot.name} stopped`);
    refresh();
  } catch (err) {
    toast(err.message, true);
    $('toggle').disabled = false;
  }
}
$('toggle').addEventListener('click', async () => {
  const bot = currentBot();
  const running = bot.status === 'online' || bot.status === 'starting';
  if (running && !(await confirmDialog({ title: `Stop ${bot.name}?`, text: 'It goes offline in every server until you start it again.', ok: 'Stop bot' }))) return;
  toggleBot(!running);
});
$('remove').addEventListener('click', async () => {
  const bot = currentBot();
  const ok = await confirmDialog({ title: `Remove ${bot.name}?`, text: 'It goes offline in every server and we delete its token. You can add it again later.', ok: 'Remove bot' });
  if (!ok) return;
  try {
    await api(`/api/bots/${bot.id}/remove`, {});
    toast(`${bot.name} removed`);
    history.replaceState(null, '', '/dashboard');
    refresh();
  } catch (err) {
    toast(err.message, true);
  }
});

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const token = $('token').value.trim();
  $('add-error').textContent = '';
  if (!token) {
    $('add-error').textContent = 'Paste your bot token first.';
    return $('token').focus();
  }
  $('add-btn').disabled = true;
  $('add-btn').textContent = 'Checking token…';
  try {
    const { bot } = await api('/api/bots', { token });
    $('token').value = '';
    toast(`${bot.name} added`);
    location.hash = `bot-${bot.id}`;
    refresh();
  } catch (err) {
    $('add-error').textContent = err.message;
  } finally {
    $('add-btn').disabled = false;
    $('add-btn').textContent = 'Add bot';
  }
});

$('logout').addEventListener('click', async () => {
  await api('/api/logout', {}).catch(() => {});
  location.href = '/';
});

// The sidebar rises in on the first load
if (!reduceMotion.matches) {
  document.body.classList.add('app-in');
  setTimeout(() => document.body.classList.remove('app-in'), 1500);
}
refresh();
