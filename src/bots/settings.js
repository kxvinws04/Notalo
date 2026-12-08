import { ActivityType } from 'discord.js';
import { EqualizerConfigurationPreset } from 'discord-player';

export const BANDS = 15;
export const EQ_MIN = -0.25;
export const EQ_MAX = 1;

// Shown in the dashboard, in this order
export const EQ_PRESETS = Object.fromEntries(
  ['Flat', 'FullBass', 'FullBassTreble', 'FullTreble', 'Pop', 'Rock', 'Dance', 'Club', 'Techno', 'Party', 'Classical', 'Headphones', 'Live', 'LargeHall', 'Soft', 'SoftRock', 'Reggae', 'Ska']
    .filter((name) => EqualizerConfigurationPreset[name])
    .map((name) => [name, EqualizerConfigurationPreset[name].map((b) => clampGain(b.gain))]),
);

// FFmpeg effects people can switch on (a subset of what discord-player offers)
export const EFFECTS = ['bassboost', 'nightcore', 'vaporwave', '8D', 'lofi', 'karaoke', 'treble', 'normalizer', 'surrounding', 'chorus', 'tremolo', 'reverse'];

export const STATUSES = ['online', 'idle', 'dnd', 'invisible'];
export const ACTIVITY_TYPES = {
  none: null,
  playing: ActivityType.Playing,
  listening: ActivityType.Listening,
  watching: ActivityType.Watching,
  competing: ActivityType.Competing,
  custom: ActivityType.Custom,
};

export const DEFAULT_SETTINGS = Object.freeze({
  eq: Array(BANDS).fill(0),
  effects: [],
  presence: { status: 'online', type: 'listening', text: '/play', nowPlaying: true },
  stay247: false,
  announce: true,
  defaultVolume: 60,
});

function clampGain(g) {
  return Math.round(Math.max(EQ_MIN, Math.min(EQ_MAX, Number(g) || 0)) * 100) / 100;
}

const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);

/**
 * Merges a partial update into existing settings, keeping only valid values.
 * Anything missing or invalid falls back to the current (or default) value.
 */
export function normalizeSettings(input = {}, base = DEFAULT_SETTINGS) {
  const cur = { ...DEFAULT_SETTINGS, ...base, presence: { ...DEFAULT_SETTINGS.presence, ...base.presence } };
  const out = { ...cur, presence: { ...cur.presence } };

  if (Array.isArray(input.eq) && input.eq.length === BANDS) out.eq = input.eq.map(clampGain);
  if (Array.isArray(input.effects)) out.effects = [...new Set(input.effects.filter((e) => EFFECTS.includes(e)))];
  if (input.presence && typeof input.presence === 'object') {
    const p = input.presence;
    if (STATUSES.includes(p.status)) out.presence.status = p.status;
    if (Object.hasOwn(ACTIVITY_TYPES, p.type)) out.presence.type = p.type;
    if (typeof p.text === 'string') out.presence.text = p.text.replace(/\s+/g, ' ').trim().slice(0, 120);
    out.presence.nowPlaying = bool(p.nowPlaying, out.presence.nowPlaying);
  }
  out.stay247 = bool(input.stay247, out.stay247);
  out.announce = bool(input.announce, out.announce);
  if (input.defaultVolume !== undefined) {
    const v = Math.round(Number(input.defaultVolume));
    if (v >= 1 && v <= 100) out.defaultVolume = v;
  }
  return out;
}

/** Discord presence for these settings; `track` shows the current song when enabled. */
export function presenceFor(settings, track) {
  const { status, type, text, nowPlaying } = settings.presence;
  if (nowPlaying && track) {
    const name = `${track.cleanTitle || track.title} - ${track.author}`.slice(0, 120);
    return { status, activities: [{ name, type: ActivityType.Listening }] };
  }
  if (type === 'none' || !text) return { status, activities: [] };
  if (type === 'custom') return { status, activities: [{ name: 'Custom Status', state: text, type: ActivityType.Custom }] };
  return { status, activities: [{ name: text, type: ACTIVITY_TYPES[type] }] };
}
