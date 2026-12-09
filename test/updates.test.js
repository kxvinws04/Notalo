import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VERSION, compareVersions, createUpdater } from '../src/updates.js';

test('versions compare by number, not by text', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0);
  assert.equal(compareVersions('1.2.3', '2.0.0'), -1);
  assert.equal(compareVersions('2.0', '2.0.0'), 0);
});

test('the installed version comes from package.json', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+/);
});

test('installing without Watchtower explains what is missing', async () => {
  const updater = createUpdater({ repo: 'x/y' });
  assert.equal(updater.canInstall, false);
  await assert.rejects(updater.install(), /Watchtower/);
});

const release = (tag, extra = {}) => ({ tag_name: tag, name: tag, body: '## Features\n- new', html_url: `https://github.com/x/y/releases/${tag}`, published_at: '2026-01-01T00:00:00Z', draft: false, prerelease: false, ...extra });

test('the changelog lists every published release, newest first', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([
    release('v1.2.0', { draft: true }), release('v1.0.0'), release('v1.10.0'), release('v1.9.0'), release('v2.0.0-rc.1', { prerelease: true }),
  ])));
  const status = await createUpdater({ repo: 'x/y' }).status();
  assert.deepEqual(status.history.map((r) => r.version), ['1.10.0', '1.9.0', '1.0.0']);
  assert.equal(status.release.version, '1.10.0');
});

test('a newer GitHub release is offered as an update', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([release('v99.0.0')])));
  const status = await createUpdater({ repo: 'x/y', watchtowerUrl: 'http://w:8080', watchtowerToken: 't' }).status();
  assert.equal(status.release.version, '99.0.0');
  assert.equal(status.updateAvailable, true);
  assert.equal(status.canInstall, true);
});

test('no releases yet is not an error', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('[]'));
  const status = await createUpdater({ repo: 'x/y' }).status();
  assert.equal(status.release, null);
  assert.equal(status.updateAvailable, false);
});

test('Watchtower is called with the token', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 200 }));
  await createUpdater({ repo: 'x/y', watchtowerUrl: 'http://w:8080', watchtowerToken: 'secret' }).install();
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'http://w:8080/v1/update');
  assert.equal(init.headers.Authorization, 'Bearer secret');
});

test('an update with no newer image says so', async (t) => {
  const body = JSON.stringify({ summary: { scanned: 1, updated: 0, failed: 0 } });
  t.mock.method(globalThis, 'fetch', async () => new Response(body, { status: 200 }));
  const updater = createUpdater({ repo: 'x/y', watchtowerUrl: 'http://w:8080', watchtowerToken: 'secret' });
  await assert.rejects(updater.install(), /no newer image/);
});

test('an image Watchtower cannot download is reported', async (t) => {
  const body = JSON.stringify({ summary: { scanned: 0, updated: 0, failed: 0, skipped: 1 } });
  t.mock.method(globalThis, 'fetch', async () => new Response(body, { status: 200 }));
  const updater = createUpdater({ repo: 'x/y', watchtowerUrl: 'http://w:8080', watchtowerToken: 'secret' });
  await assert.rejects(updater.install(), /GHCR_TOKEN/);
});

test('a failed Watchtower update is reported', async (t) => {
  const body = JSON.stringify({ summary: { scanned: 1, updated: 0, failed: 1 } });
  t.mock.method(globalThis, 'fetch', async () => new Response(body, { status: 200 }));
  const updater = createUpdater({ repo: 'x/y', watchtowerUrl: 'http://w:8080', watchtowerToken: 'secret' });
  await assert.rejects(updater.install(), /could not update/);
});

test('a token is sent for private repositories', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 404 }));
  const status = await createUpdater({ repo: 'x/y', githubToken: 'gh-secret' }).status();
  assert.equal(fetch.mock.calls[0].arguments[1].headers.Authorization, 'Bearer gh-secret');
  assert.equal(status.maybePrivate, false);
});

test('without a token, an empty answer may mean a private repository', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 404 }));
  const status = await createUpdater({ repo: 'x/y' }).status();
  assert.equal(status.maybePrivate, true);
});

test('a rejected token gives a clear message', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 401 }));
  await assert.rejects(createUpdater({ repo: 'x/y', githubToken: 'bad' }).status(), /UPDATE_GITHUB_TOKEN/);
});
