import { listPoems } from './db.js';

function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

export function createWorker(readPoems = listPoems) {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if (pathname !== '/api' && !pathname.startsWith('/api/')) {
        return env.ASSETS.fetch(request);
      }

      if (!['GET', 'HEAD'].includes(request.method)) {
        return json({ error: 'This API is read-only.' }, 405, { Allow: 'GET, HEAD' });
      }

      let response;
      if (pathname === '/api/health') {
        response = json({ status: 'ok' });
      } else if (pathname === '/api/poems') {
        try {
          response = json({ poems: await readPoems(env) });
        } catch {
          // Do not return database errors or credentials to the browser or logs.
          console.error('Poem query failed');
          response = json({ error: 'Data is temporarily unavailable.' }, 503);
        }
      } else {
        response = json({ error: 'Not found' }, 404);
      }

      return request.method === 'HEAD'
        ? new Response(null, { status: response.status, headers: response.headers })
        : response;
    },
  };
}

export default createWorker();
