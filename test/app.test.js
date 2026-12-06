import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from '../src/worker.js';
import { listPoems } from '../src/db.js';
import { createHandler } from '../lambdas/upsert-poem.js';

const request = (path, method = 'GET') => new Request(`https://example.com${path}`, { method });

test('reads return data, HEAD omits the body, and writes never query the database', async () => {
  let calls = 0;
  const worker = createWorker(async () => { calls++; return [{ id: 'hello' }]; });
  const response = await worker.fetch(request('/api/poems'), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { poems: [{ id: 'hello' }] });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const head = await worker.fetch(request('/api/poems', 'HEAD'), {});
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const denied = await worker.fetch(request('/api/poems', method), {});
    assert.equal(denied.status, 405);
    assert.equal(denied.headers.get('Allow'), 'GET, HEAD');
  }
  assert.equal(calls, 2);
});

test('health, unknown API paths, and static assets route independently of the database', async () => {
  const worker = createWorker(() => assert.fail('Unexpected database access'));
  assert.equal((await worker.fetch(request('/api/health'), {})).status, 200);
  assert.equal((await worker.fetch(request('/api/missing'), {})).status, 404);
  assert.equal((await worker.fetch(request('/api'), {})).status, 404);
  const env = { ASSETS: { fetch: async () => new Response('static') } };
  assert.equal(await (await worker.fetch(request('/styles.css'), env)).text(), 'static');
});

test('database failures return a sanitized 503', async (t) => {
  t.mock.method(console, 'error', () => {});
  const worker = createWorker(async () => { throw new Error('secret credentials'); });
  const response = await worker.fetch(request('/api/poems'), {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Data is temporarily unavailable.' });
});

test('demo data requires explicit opt-in; missing database config fails closed', async () => {
  assert.equal((await listPoems({ DATA_SOURCE: 'demo' }))[0].id, 'welcome');
  await assert.rejects(listPoems({}), /DATABASE_READ_URL is required/);
});

test('Lambda rejects invalid input before writing and passes only allowed fields', async () => {
  const written = [];
  const handler = createHandler(async (poem) => { written.push(poem); return poem; });
  const poem = { id: 'hello', title: 'Hello', author: 'Writer', body: 'A poem.' };
  for (const event of [null, [], {}, { ...poem, body: ' ' }, { ...poem, id: 'x'.repeat(101) }]) {
    await assert.rejects(handler(event));
  }
  assert.equal(written.length, 0);
  assert.deepEqual(await handler({ ...poem, admin: true }), poem);
  assert.deepEqual(written, [poem]);
  const failing = createHandler(async () => { throw new Error('secret'); });
  await assert.rejects(failing(poem), { message: 'Unable to save poem' });
});
