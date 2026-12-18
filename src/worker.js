import { listPoems } from './db.js';
import { createSubmission, handleAdmin } from './submissions.js';

function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

async function readOnly(request, handler) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return json({ error: 'This API is read-only.' }, 405, { Allow: 'GET, HEAD' });
  }
  const response = await handler();
  return request.method === 'HEAD'
    ? new Response(null, { status: response.status, headers: response.headers })
    : response;
}

export function createWorker(readPoems = listPoems, submit = createSubmission, admin = handleAdmin) {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if (pathname !== '/api' && !pathname.startsWith('/api/')) {
        return env.ASSETS.fetch(request);
      }

      if (pathname === '/api/submissions') {
        if (request.method !== 'POST') {
          return json({ error: 'Method not allowed' }, 405, { Allow: 'POST' });
        }
        try {
          return await submit(request, env);
        } catch {
          // Do not return storage errors to the browser or logs.
          console.error('Submission failed');
          return json({ error: 'We could not save your submission. Please try again.' }, 503);
        }
      }

      if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
        try {
          return await admin(request, env, pathname);
        } catch {
          console.error('Admin request failed');
          return json({ error: 'Data is temporarily unavailable.' }, 503);
        }
      }

      return readOnly(request, async () => {
        if (pathname === '/api/health') return json({ status: 'ok' });
        if (pathname === '/api/poems') {
          try {
            return json({ poems: await readPoems(env) });
          } catch {
            // Do not return database errors or credentials to the browser or logs.
            console.error('Poem query failed');
            return json({ error: 'Data is temporarily unavailable.' }, 503);
          }
        }
        return json({ error: 'Not found' }, 404);
      });
    },
  };
}

export default createWorker();
