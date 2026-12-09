/**
 * Everything an admin can change about the public site: texts of every start page section,
 * branding, SEO, the announcement banner and maintenance mode.
 *
 * Saved as one JSON document; normalizeSite() validates every field against SCHEMA,
 * so the renderer can trust whatever it gets.
 *
 * Texts can use {limit} (e.g. "20"), {Limit} ("Twenty"), {bots} ("bot"/"bots") and {name} (the site name),
 * plus `code` and **bold**.
 */

// ---- Schema helpers ----
const str = (max, def = '') => ({ type: 'str', max, def });
const bool = (def = false) => ({ type: 'bool', def });
const color = (def) => ({ type: 'color', def });
const url = (def = '') => ({ type: 'url', def });
const oneOf = (values, def = values[0]) => ({ type: 'enum', values, def });
const num = (min, max, def = null) => ({ type: 'num', min, max, def });
const obj = (fields) => ({ type: 'obj', fields });
const list = (item, max, def = []) => ({ type: 'list', item, max, def });

export const SECTION_IDS = ['commands', 'features', 'how', 'plan', 'faq', 'cta'];
export const FEATURE_KINDS = ['autodj', 'player', 'sound', 'status', 'always'];
export const TONES = ['info', 'good', 'warn', 'bad'];

export const SCHEMA = obj({
  branding: obj({
    name: str(40, 'Notalo'),
    // Color of the main buttons and highlights
    accent: color('#ffffff'),
    logoUrl: url(),
    faviconUrl: url(),
    // Extra CSS for full control over the look (admins only)
    customCss: str(20000),
  }),
  seo: obj({
    title: str(90, '{name}: your own Discord music bot'),
    description: str(300, 'Host your own Discord music bot for free. Log in with Discord, add your bot, and play Spotify, YouTube and SoundCloud in your voice channels.'),
    imageUrl: url(),
  }),
  announcement: obj({
    enabled: bool(false),
    tone: oneOf(TONES),
    text: str(280),
    linkText: str(40),
    linkUrl: url(),
  }),
  maintenance: obj({
    // Only people who already have an account can log in
    signupsClosed: bool(false),
    // Everyone except admins sees the maintenance page
    siteClosed: bool(false),
    message: str(400, 'We are making a few changes and will be back shortly.'),
  }),
  limits: obj({
    // null = use FREE_BOT_LIMIT from .env
    freeBots: num(0, 1000, null),
  }),
  sections: list(obj({ id: oneOf(SECTION_IDS), visible: bool(true) }), SECTION_IDS.length, SECTION_IDS.map((id) => ({ id, visible: true }))),
  nav: obj({ visible: bool(true) }),
  hero: obj({
    titleTop: str(40, 'Your own'),
    titleBottom: str(40, 'music bot.'),
    lede: str(400, "Give it a name and a face, add it to your server, and it plays Spotify, YouTube and SoundCloud in your voice channels. We keep it online, so you don't need a server or any code."),
    primary: str(40, 'Log in with Discord'),
    secondary: str(40, 'See how it works'),
    note: str(160, 'Free for up to {limit} {bots} per account.'),
    demoName: str(24, 'Nightshift'),
    demoQuery: str(60, 'blinding lights'),
    demoSong: str(60, 'Blinding Lights'),
    demoArtist: str(60, 'The Weeknd'),
  }),
  commands: obj({
    title: str(80, 'Everything happens in Discord'),
    text: str(400, 'Paste a Spotify, YouTube or SoundCloud link (a song, album or whole playlist) or just type a song name. Your bot finds it and starts playing in your voice channel.'),
    items: list(obj({ command: str(60), text: str(160) }), 24, [
      { command: '/play', text: 'Play a link or search, with suggestions as you type' },
      { command: '/queue', text: "See what's coming up next" },
      { command: '/skip /previous', text: 'Jump forward or back a track' },
      { command: '/pause /resume', text: 'Hold the music and pick it back up' },
      { command: '/loop', text: 'Repeat a track or the whole queue' },
      { command: '/autodj', text: 'Keep the music going with songs that fit, or start from a vibe' },
      { command: '/shuffle', text: 'Mix up the order of the queue' },
      { command: '/volume', text: 'Set the volume from 0 to 100' },
      { command: '/nowplaying', text: 'Show the current song and how far in it is' },
    ]),
  }),
  features: obj({
    title: str(80, 'More than a play button'),
    text: str(400, 'Every bot comes with a DJ that never runs out of ideas, a player in your browser and a sound you can shape. No setup, no extra bots.'),
    items: list(obj({ kind: oneOf(FEATURE_KINDS), visible: bool(true), title: str(60), text: str(400) }), FEATURE_KINDS.length, [
      { kind: 'autodj', visible: true, title: 'Auto DJ', text: "Turn it on and the music never stops. It picks songs that fit what you've been playing, skips repeats, mixes up artists and always lets your own picks go first. Start from silence with a vibe like `chill lofi`." },
      { kind: 'player', visible: true, title: 'A player in your browser', text: "See what's playing in every server, search and add songs, seek, and drag the queue into a new order." },
      { kind: 'sound', visible: true, title: 'Shape the sound', text: 'A 15-band equalizer with presets, plus effects like bass boost, nightcore, 8D and lofi.' },
      { kind: 'status', visible: true, title: 'Its own status', text: "Choose online, idle or do not disturb and a custom activity, or show the song that's playing right now." },
      { kind: 'always', visible: true, title: 'Stays as long as you want', text: 'Turn on 24/7 mode and your bot keeps its seat in the voice channel, even when the queue is empty.' },
    ]),
  }),
  how: obj({
    title: str(80, 'Playing in three steps'),
    text: str(400, 'It takes about five minutes. You only need a Discord account and a server where you can add bots.'),
    items: list(obj({ title: str(80), text: str(400) }), 6, [
      { title: 'Log in with Discord', text: 'We only see your username and picture. We never get access to your messages or servers.' },
      { title: 'Create your bot and add it here', text: 'Make an application in the Discord Developer Portal, choose its name and picture, and paste its bot token into your dashboard.' },
      { title: 'Invite it and press play', text: 'Add the bot to your server with one click, join a voice channel and type `/play`.' },
    ]),
  }),
  plan: obj({
    eyebrow: str(40, 'The free plan'),
    title: str(60, '{Limit} {bots}. Free.'),
    text: str(300, 'No card, no trial, no catch. Every feature is included.'),
    items: list(str(200), 10, [
      'Up to {limit} {bots} on your account, each with its own name and picture',
      'Every command and Auto DJ, in as many servers as you like',
      'Web player, equalizer, effects and a custom status',
      'Kept online for you, with no hosting to set up',
      'Start, stop or remove a bot whenever you want',
    ]),
    stats: list(obj({ label: str(40), value: str(12) }), 4, [
      { label: 'Free bots', value: '{limit}' },
      { label: 'Servers per bot', value: '∞' },
      { label: 'Commands', value: '14' },
      { label: 'Lines of code you write', value: '0' },
    ]),
  }),
  faq: obj({
    title: str(60, 'Questions'),
    text: str(300, 'The short answers to what people ask most. {name} is open source, so you can also read exactly how it works.'),
    linkText: str(40, 'View on GitHub'),
    linkUrl: url('https://github.com/KxvinWS04/Notalo'),
    items: list(obj({ question: str(160), answer: str(1200) }), 30, [
      { question: 'Is it really free?', answer: 'Yes. Every account can host {limit} {bots} for free with every feature, including Auto DJ, the web player and the equalizer.' },
      { question: 'Why do I make the bot myself?', answer: "So it's really yours. Discord only lets the owner of an application choose its name and picture, so you create it in the Developer Portal and we run it for you." },
      { question: 'Is my bot token safe?', answer: 'We encrypt it before saving it and only use it to keep your bot online. If you ever want to cut us off, click Reset Token in the Developer Portal and the old token stops working right away.' },
      { question: 'What can it play?', answer: 'Spotify tracks, albums and playlists, YouTube videos and playlists, and SoundCloud. You can also just type a song name and pick from the suggestions.' },
      { question: 'Why does Spotify music come from YouTube?', answer: "Spotify doesn't let bots stream its audio. Your bot reads the song details from Spotify and plays the matching track from YouTube." },
      { question: 'How does Auto DJ choose songs?', answer: 'It looks at the last few songs, with the ones people added counting most, and finds songs that fit. It skips repeats, long mixes and the same artist twice in a row, and shows its next picks in the queue so you can skip them before they play.' },
      { question: 'Which permissions does the bot need?', answer: "Connect and Speak in your voice channels, and Send Messages and Embed Links where it posts what's playing. Nothing else, and no admin rights." },
      { question: 'Can I host {name} myself?', answer: 'Yes. The code is open source under the MIT license and comes with a Docker setup, so you can run it on your own server.' },
      { question: 'What happens when I remove a bot?', answer: 'It goes offline and we delete its token. The application stays in your Developer Portal, so you can add it again later.' },
    ]),
  }),
  cta: obj({
    title: str(40, 'Press play.'),
    text: str(200, 'Your bot can be in your voice channel in about five minutes.'),
    button: str(40, 'Log in with Discord'),
  }),
  footer: obj({
    tagline: str(160, 'Your own Discord music bot, kept online for you.'),
    disclaimer: str(160, 'Not affiliated with Discord, Spotify or YouTube.'),
    copyright: str(80, '© 2026 {name}'),
    links: list(obj({ label: str(40), url: url() }), 8, [
      { label: 'Source code', url: 'https://github.com/KxvinWS04/Notalo' },
      { label: 'Host it yourself', url: 'https://github.com/KxvinWS04/Notalo#docker' },
      { label: 'MIT license', url: 'https://github.com/KxvinWS04/Notalo/blob/main/LICENSE' },
    ]),
  }),
});

// ---- Validation ----
const defaults = (schema) => {
  if (schema.type === 'obj') return Object.fromEntries(Object.entries(schema.fields).map(([k, f]) => [k, defaults(f)]));
  return structuredClone(schema.def);
};

function clean(schema, value, fallback) {
  switch (schema.type) {
    case 'str':
      return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').slice(0, schema.max) : fallback;
    case 'bool':
      return typeof value === 'boolean' ? value : fallback;
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
    case 'url': {
      if (value === '') return '';
      if (typeof value !== 'string' || value.length > 500) return fallback;
      // Absolute https links, or paths on this site
      if (/^\/(?!\/)[^\s]*$/.test(value)) return value;
      try {
        const u = new URL(value);
        return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : fallback;
      } catch {
        return fallback;
      }
    }
    case 'enum':
      return schema.values.includes(value) ? value : fallback;
    case 'num':
      if (value === null) return null;
      return Number.isInteger(value) && value >= schema.min && value <= schema.max ? value : fallback;
    case 'obj': {
      const base = fallback && typeof fallback === 'object' ? fallback : defaults(schema);
      const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      return Object.fromEntries(Object.entries(schema.fields).map(([k, f]) => [k, Object.hasOwn(input, k) ? clean(f, input[k], base[k]) : base[k]]));
    }
    case 'list': {
      if (!Array.isArray(value)) return fallback;
      const blank = defaults(schema.item);
      return value.slice(0, schema.max).map((v) => clean(schema.item, v, blank));
    }
    default:
      return fallback;
  }
}

export const DEFAULT_SITE = Object.freeze(defaults(SCHEMA));

/** Merges an update into the current site settings, keeping only valid values. */
export function normalizeSite(input = {}, base = DEFAULT_SITE) {
  const site = clean(SCHEMA, input, clean(SCHEMA, base, defaults(SCHEMA)));
  // Every section appears exactly once, in the saved order
  const seen = new Set();
  const order = site.sections.filter((s) => !seen.has(s.id) && seen.add(s.id));
  for (const id of SECTION_IDS) if (!seen.has(id)) order.push({ id, visible: true });
  site.sections = order;
  // Each feature card at most once
  const kinds = new Set();
  site.features.items = site.features.items.filter((f) => !kinds.has(f.kind) && kinds.add(f.kind));
  return site;
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];

/** Fills in {limit}, {Limit}, {bots} and {name}. */
export function fill(text, { limit, name }) {
  return String(text ?? '')
    .replaceAll('{limit}', String(limit))
    .replaceAll('{Limit}', WORDS[limit] ?? String(limit))
    .replaceAll('{bots}', limit === 1 ? 'bot' : 'bots')
    .replaceAll('{name}', name);
}
