import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from '../src/worker.js';
import { parseSubmission, kindFor, safeFilename, isAdmin, handleAdmin, InputError } from '../src/submissions.js';

function form(fields) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const v of [].concat(value)) data.append(key, v);
  }
  return data;
}

const base = { name: 'Ada', email: 'ada@example.com', title: 'Advice', consent_terms: 'on' };

test('a submission needs contact details, consent, and at least one part', () => {
  assert.throws(() => parseSubmission(form({ ...base, name: '' , text: 'x' })), /name is required/);
  assert.throws(() => parseSubmission(form({ ...base, email: 'nope', text: 'x' })), /valid email/);
  assert.throws(() => parseSubmission(form({ ...base, consent_terms: '', text: 'x' })), /consent_terms/);
  assert.throws(() => parseSubmission(form(base)), InputError);
  assert.throws(() => parseSubmission(form({ ...base, link: 'javascript:alert(1)' })), /http or https/);
  assert.throws(() => parseSubmission(form({ ...base, text: Array(21).fill('a') })), /at most 20 parts/);
});

test('text, links, and files of any type become ordered parts', () => {
  const { entry, parts } = parseSubmission(form({
    ...base,
    about: '  I write  ',
    text: 'A poem',
    link: 'https://example.com/film',
    file: [new File(['x'], 'song.mp3', { type: 'audio/mpeg' }), new File(['y'], 'thing.glb', { type: 'model/gltf-binary' })],
  }));
  assert.equal(entry.about, 'I write');
  assert.equal(entry.consent_publish, 0);
  assert.deepEqual(parts.map((p) => p.kind), ['text', 'link', 'audio', 'other']);
});

test('file kinds and stored names', () => {
  assert.equal(kindFor('image/webp'), 'image');
  assert.equal(kindFor('video/mp4'), 'video');
  assert.equal(kindFor('application/pdf'), 'document');
  assert.equal(kindFor('text/plain; charset=utf-8'), 'document');
  assert.equal(kindFor(''), 'other');
  assert.equal(safeFilename('../../etc/pass wd.txt'), 'etc-pass-wd.txt');
  assert.equal(safeFilename('诗.txt'), '诗.txt');
});

test('submit route only accepts POST and hides storage errors', async (t) => {
  t.mock.method(console, 'error', () => {});
  const worker = createWorker(undefined, async () => { throw new Error('secret'); });
  const get = await worker.fetch(new Request('https://x/api/submissions'), {});
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('Allow'), 'POST');
  const post = await worker.fetch(new Request('https://x/api/submissions', { method: 'POST' }), {});
  assert.equal(post.status, 503);
  assert.doesNotMatch(await post.text(), /secret/);
});

test('admin tools are hidden without a token and need the exact token', async () => {
  const req = (token) => new Request('https://x/api/admin/submissions', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  assert.equal((await handleAdmin(req('anything'), {}, '/api/admin/submissions')).status, 404);
  const env = { ADMIN_TOKEN: 'right' };
  assert.equal(await isAdmin(req('right'), env), true);
  assert.equal(await isAdmin(req('wrong'), env), false);
  assert.equal(await isAdmin(req(''), env), false);
  assert.equal((await handleAdmin(req('wrong'), env, '/api/admin/submissions')).status, 401);
});
