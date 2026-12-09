import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYoutubeUrl } from '../src/utils.js';

const ID = 'dQw4w9WgXcQ';

test('YouTube video links of every common form are read', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}&si=abc`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube.com/embed/${ID}`,
  ]) assert.deepEqual(parseYoutubeUrl(url), { videoId: ID, list: null }, url);
});

test('YouTube playlist links keep the playlist and the video', () => {
  assert.deepEqual(parseYoutubeUrl('https://www.youtube.com/playlist?list=PLabc'), { videoId: null, list: 'PLabc' });
  assert.deepEqual(parseYoutubeUrl('https://music.youtube.com/playlist?list=OLAK5uy_x'), { videoId: null, list: 'OLAK5uy_x' });
  assert.deepEqual(parseYoutubeUrl(`https://www.youtube.com/watch?v=${ID}&list=PLabc&index=3`), { videoId: ID, list: 'PLabc' });
});

test('other links are not taken for YouTube', () => {
  for (const url of ['https://open.spotify.com/track/abc', 'https://soundcloud.com/a/b', 'https://notyoutube.com/watch?v=' + ID, 'never gonna']) {
    assert.equal(parseYoutubeUrl(url), null, url);
  }
});
