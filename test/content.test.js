import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SITE, SECTION_IDS, fill, normalizeSite } from '../src/site/content.js';

test('defaults survive an empty update', () => {
  assert.deepEqual(normalizeSite({}), structuredClone(DEFAULT_SITE));
});

test('unknown keys and wrong types are dropped', () => {
  const site = normalizeSite({ hero: { titleTop: 42, evil: '<script>' }, branding: { accent: 'red' }, nope: true });
  assert.equal(site.hero.titleTop, DEFAULT_SITE.hero.titleTop);
  assert.equal(site.hero.evil, undefined);
  assert.equal(site.branding.accent, DEFAULT_SITE.branding.accent);
  assert.equal(site.nope, undefined);
});

test('texts are cut to their maximum length', () => {
  const site = normalizeSite({ hero: { titleTop: 'x'.repeat(500) } });
  assert.ok(site.hero.titleTop.length <= 40);
});

test('only http(s) links and site paths are kept', () => {
  const bad = normalizeSite({ announcement: { linkUrl: 'javascript:alert(1)' } });
  assert.equal(bad.announcement.linkUrl, '');
  const data = normalizeSite({ branding: { logoUrl: 'data:image/svg+xml,<svg onload=alert(1)>' } });
  assert.equal(data.branding.logoUrl, '');
  assert.equal(normalizeSite({ announcement: { linkUrl: '/dashboard' } }).announcement.linkUrl, '/dashboard');
  assert.match(normalizeSite({ announcement: { linkUrl: 'https://example.com/x' } }).announcement.linkUrl, /^https:\/\/example\.com\/x/);
});

test('every section appears once, missing ones are added', () => {
  const site = normalizeSite({ sections: [{ id: 'faq', visible: false }, { id: 'faq', visible: true }, { id: 'bogus', visible: true }] });
  assert.equal(site.sections.length, SECTION_IDS.length);
  assert.deepEqual(site.sections[0], { id: 'faq', visible: false });
  assert.deepEqual(new Set(site.sections.map((s) => s.id)), new Set(SECTION_IDS));
});

test('feature cards are not duplicated', () => {
  const card = { kind: 'player', visible: true, title: 'A', text: 'B' };
  const site = normalizeSite({ features: { items: [card, card] } });
  assert.equal(site.features.items.filter((f) => f.kind === 'player').length, 1);
});

test('free bot limit accepts null or a whole number in range', () => {
  assert.equal(normalizeSite({ limits: { freeBots: 5 } }).limits.freeBots, 5);
  assert.equal(normalizeSite({ limits: { freeBots: null } }, normalizeSite({ limits: { freeBots: 5 } })).limits.freeBots, null);
  assert.equal(normalizeSite({ limits: { freeBots: -1 } }).limits.freeBots, null);
  assert.equal(normalizeSite({ limits: { freeBots: 2.5 } }).limits.freeBots, null);
});

test('updates merge into the saved settings', () => {
  const saved = normalizeSite({ hero: { titleTop: 'Saved' } });
  const next = normalizeSite({ cta: { title: 'New' } }, saved);
  assert.equal(next.hero.titleTop, 'Saved');
  assert.equal(next.cta.title, 'New');
});

test('placeholders are filled', () => {
  assert.equal(fill('{Limit} {bots} for {name}, max {limit}', { limit: 2, name: 'Notalo' }), 'Two bots for Notalo, max 2');
  assert.equal(fill('{limit} {bots}', { limit: 1, name: 'x' }), '1 bot');
});
