import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createAutoDj } from '../src/autodj.js';

// A queue and extractor that behave like discord-player's, without Discord or YouTube
function setup() {
  let n = 0;
  const mk = (title, author, ms = 200_000) => ({ id: String(++n), title, author, url: `https://www.youtube.com/watch?v=${n}`, durationMS: ms, extractor: null });
  const related = [
    mk('Song A', 'Artist 1'), mk('Song A (Official Video)', 'Artist 1 - Topic'), mk('Song B', 'Artist 1'),
    mk('Song C', 'Artist 2'), mk('Best Of 1 Hour Mix', 'Mixer', 3_600_000), mk('Song D', 'Artist 3'), mk('Short', 'X', 20_000),
  ];
  const extractor = { getRelatedTracks: async () => ({ tracks: related.map((t) => ({ ...t, id: String(++n) })) }) };
  const events = new EventEmitter();
  const player = { events, search: async () => ({ tracks: [], hasTracks: () => false }) };
  const store = [];
  const queue = {
    guild: { id: 'g1' }, deleted: false,
    currentTrack: { ...mk('Seed Song', 'Seed Artist'), extractor },
    player: { client: { user: { username: 'bot' } } },
    history: { tracks: { toArray: () => [] } },
    tracks: { store, get size() { return store.length; }, toArray: () => [...store] },
    addTrack(t) { store.push(t); events.emit('audioTrackAdd', queue, t); },
    removeTrack(t) { store.splice(store.indexOf(t), 1); events.emit('audioTrackRemove', queue, t); },
    node: { isPlaying: () => true, play: async () => {} },
  };
  return { dj: createAutoDj(player), queue, store, mk };
}
const settle = () => new Promise((r) => setTimeout(r, 100));

test('picks fitting songs, no repeats, mixes or clips', async () => {
  const { dj, queue, store } = setup();
  dj.enable(queue);
  await settle();
  assert.ok(store.length > 0);
  const names = store.map((t) => t.title.replace(/ \(.*\)/, ''));
  assert.equal(new Set(names).size, names.length);
  assert.ok(!store.some((t) => /Mix|Short/.test(t.title)));
  assert.ok(store.every((t) => dj.isPick(t)));
});

test('your own songs play before the picks, and turning it off removes them', async () => {
  const { dj, queue, store, mk } = setup();
  dj.enable(queue);
  await settle();
  const mine = mk('My Request', 'Me');
  queue.addTrack(mine);
  assert.equal(store[0], mine);
  dj.disable(queue);
  assert.deepEqual(store, [mine]);
  assert.equal(dj.status('g1').enabled, false);
});
