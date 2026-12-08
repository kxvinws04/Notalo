import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANDS, DEFAULT_SETTINGS, normalizeSettings } from '../src/bots/settings.js';

test('defaults survive an empty update', () => {
  assert.deepEqual(normalizeSettings({}), { ...DEFAULT_SETTINGS, presence: { ...DEFAULT_SETTINGS.presence } });
});

test('equalizer needs every band and is clamped', () => {
  const eq = normalizeSettings({ eq: Array(BANDS).fill(99) }).eq;
  assert.equal(eq.length, BANDS);
  assert.ok(eq.every((g) => g <= 1));
  assert.deepEqual(normalizeSettings({ eq: [1, 2] }).eq, DEFAULT_SETTINGS.eq);
});

test('unknown effects are removed and duplicates merged', () => {
  assert.deepEqual(normalizeSettings({ effects: ['nightcore', 'nightcore', 'explode'] }).effects, ['nightcore']);
});

test('presence text is trimmed and limited', () => {
  const p = normalizeSettings({ presence: { text: `  hello   ${'x'.repeat(300)}`, status: 'nope' } }).presence;
  assert.ok(p.text.startsWith('hello x'));
  assert.ok(p.text.length <= 120);
  assert.equal(p.status, DEFAULT_SETTINGS.presence.status);
});

test('default volume stays between 1 and 100', () => {
  assert.equal(normalizeSettings({ defaultVolume: 40 }).defaultVolume, 40);
  assert.equal(normalizeSettings({ defaultVolume: 400 }).defaultVolume, DEFAULT_SETTINGS.defaultVolume);
  assert.equal(normalizeSettings({ defaultVolume: 0 }).defaultVolume, DEFAULT_SETTINGS.defaultVolume);
});
