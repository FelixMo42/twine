// Competition entries: public submit endpoint plus token-protected judging tools.
// Entries live in D1 (env.DB); uploaded files live in R2 (env.SUBMISSIONS).

export const LIMITS = {
  name: 200,
  email: 320,
  contact_other: 1000,
  about: 5000,
  title: 300,
  statement: 10000,
  text: 50000,
  url: 2000,
  filename: 255,
  parts: 20,
  fileBytes: 50 * 1024 * 1024, // larger works (long video) should be sent as a link
  requestBytes: 95 * 1024 * 1024, // Workers cap request bodies at 100 MB on Free and Pro plans
};

export const STATUSES = ['received', 'in_review', 'shortlisted', 'winner', 'declined', 'withdrawn', 'spam'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const DOCUMENT_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'application/epub+zip',
]);

export class InputError extends Error {}

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function text(form, field, { required = false } = {}) {
  const raw = form.get(field);
  if (raw !== null && typeof raw !== 'string') throw new InputError(`${field} must be text`);
  const value = (raw ?? '').trim();
  if (!value) {
    if (required) throw new InputError(`${field} is required`);
    return null;
  }
  if ([...value].length > LIMITS[field]) {
    throw new InputError(`${field} must be at most ${LIMITS[field]} characters`);
  }
  return value;
}

function checked(form, field) {
  const value = form.get(field);
  return value === 'on' || value === 'true' || value === '1' || value === 'yes';
}

export function kindFor(contentType) {
  const type = (contentType || '').split(';')[0].trim().toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('text/') || DOCUMENT_TYPES.has(type)) return 'document';
  return 'other';
}

export function safeFilename(name) {
  const cleaned = String(name || 'file')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^[-.]+/, '')
    .slice(-100);
  return cleaned || 'file';
}

async function sha256Hex(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseLink(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new InputError('Each link must be a full URL, starting with https://');
  }
  if (!['https:', 'http:'].includes(url.protocol)) throw new InputError('Links must use http or https');
  if ([...url.href].length > LIMITS.url) throw new InputError(`Links must be at most ${LIMITS.url} characters`);
  return url.href;
}

/** Reads and validates a multipart submission. Files are returned unread. */
export function parseSubmission(form) {
  const entry = {
    name: text(form, 'name', { required: true }),
    email: text(form, 'email', { required: true }),
    contact_other: text(form, 'contact_other'),
    about: text(form, 'about'),
    title: text(form, 'title', { required: true }),
    statement: text(form, 'statement'),
    consent_terms: checked(form, 'consent_terms') ? 1 : 0,
    consent_publish: checked(form, 'consent_publish') ? 1 : 0,
  };
  if (!EMAIL_RE.test(entry.email)) throw new InputError('email must be a valid email address');
  if (!entry.consent_terms) throw new InputError('consent_terms must be accepted');

  const parts = [];
  for (const value of form.getAll('text')) {
    if (typeof value !== 'string') throw new InputError('text must be text');
    if (!value.trim()) continue;
    if ([...value].length > LIMITS.text) throw new InputError(`text must be at most ${LIMITS.text} characters`);
    parts.push({ kind: 'text', text_body: value });
  }
  for (const value of form.getAll('link')) {
    if (typeof value !== 'string') throw new InputError('link must be text');
    if (!value.trim()) continue;
    parts.push({ kind: 'link', url: parseLink(value.trim()) });
  }
  for (const value of form.getAll('file')) {
    if (typeof value === 'string') {
      if (value === '') continue; // an empty <input type="file"> sends an empty string in some browsers
      throw new InputError('file must be an uploaded file');
    }
    if (value.size === 0) continue;
    if (value.size > LIMITS.fileBytes) {
      throw new InputError(`Each file must be at most ${LIMITS.fileBytes / 1024 / 1024} MB; share larger work as a link`);
    }
    parts.push({ kind: kindFor(value.type), file: value });
  }
  if (parts.length === 0) throw new InputError('Add your work as text, a file, or a link');
  if (parts.length > LIMITS.parts) throw new InputError(`A submission can have at most ${LIMITS.parts} parts`);
  return { entry, parts };
}

async function verifyTurnstile(env, form, ip) {
  if (!env.TURNSTILE_SECRET) return true; // not configured yet
  const token = form.get('cf-turnstile-response');
  if (typeof token !== 'string' || !token) return false;
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const outcome = await res.json().catch(() => ({}));
  return outcome.success === true;
}

export async function createSubmission(request, env, { newId = () => crypto.randomUUID() } = {}) {
  if (!env.DB || !env.SUBMISSIONS) throw new Error('DB and SUBMISSIONS bindings are required');

  const length = Number(request.headers.get('Content-Length'));
  if (length > LIMITS.requestBytes) {
    return json({ error: `Submissions must be under ${Math.floor(LIMITS.requestBytes / 1024 / 1024)} MB in total; share larger work as a link` }, 413);
  }
  const type = request.headers.get('Content-Type') || '';
  if (!type.startsWith('multipart/form-data') && !type.startsWith('application/x-www-form-urlencoded')) {
    return json({ error: 'Send the submission as multipart/form-data' }, 415);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'Could not read the submission form' }, 400);
  }

  let parsed;
  try {
    parsed = parseSubmission(form);
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, 400);
    throw error;
  }

  const ip = request.headers.get('CF-Connecting-IP');
  if (!(await verifyTurnstile(env, form, ip))) {
    return json({ error: 'Spam check failed, please try again' }, 403);
  }

  const id = newId();
  const { entry, parts } = parsed;
  const ipHash = ip && env.IP_HASH_SALT ? await sha256Hex(`${env.IP_HASH_SALT}:${ip}`) : null;

  const stored = [];
  try {
    for (const [position, part] of parts.entries()) {
      part.position = position;
      if (!part.file) continue;
      const bytes = await part.file.arrayBuffer();
      part.filename = [...(part.file.name || 'file')].slice(0, LIMITS.filename).join('');
      part.content_type = part.file.type || 'application/octet-stream';
      part.size_bytes = bytes.byteLength;
      part.sha256 = await sha256Hex(bytes);
      part.r2_key = `submissions/${id}/${position}-${safeFilename(part.file.name)}`;
      await env.SUBMISSIONS.put(part.r2_key, bytes, {
        httpMetadata: { contentType: part.content_type },
        customMetadata: { submissionId: id, filename: part.filename },
        sha256: part.sha256,
      });
      stored.push(part.r2_key);
    }

    const statements = [
      env.DB.prepare(
        `INSERT INTO submissions
           (id, name, email, contact_other, about, title, statement, consent_terms, consent_publish, ip_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, entry.name, entry.email, entry.contact_other, entry.about, entry.title,
        entry.statement, entry.consent_terms, entry.consent_publish, ipHash),
      ...parts.map((part) => env.DB.prepare(
        `INSERT INTO submission_parts
           (submission_id, position, kind, text_body, url, r2_key, filename, content_type, size_bytes, sha256)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, part.position, part.kind, part.text_body ?? null, part.url ?? null, part.r2_key ?? null,
        part.filename ?? null, part.content_type ?? null, part.size_bytes ?? null, part.sha256 ?? null)),
    ];
    await env.DB.batch(statements); // one transaction: all rows or none
  } catch (error) {
    if (stored.length) await env.SUBMISSIONS.delete(stored).catch(() => {});
    throw error;
  }

  return json({ id, status: 'received', parts: parts.length }, 201);
}

// ---------- Judging tools (Authorization: Bearer <ADMIN_TOKEN>) ----------

export async function isAdmin(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const header = request.headers.get('Authorization') || '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!given) return false;
  // Compare digests so the comparison takes the same time whatever the input.
  const [a, b] = await Promise.all([sha256Hex(given), sha256Hex(env.ADMIN_TOKEN)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function listSubmissions(url, env) {
  const status = url.searchParams.get('status');
  if (status && !STATUSES.includes(status)) return json({ error: 'Unknown status' }, 400);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 50, 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0);
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.created_at, s.status, s.name, s.email, s.title, s.consent_publish,
            (SELECT count(*) FROM submission_parts p WHERE p.submission_id = s.id) AS parts,
            (SELECT group_concat(DISTINCT p.kind) FROM submission_parts p WHERE p.submission_id = s.id) AS kinds
       FROM submissions s
      WHERE (?1 IS NULL OR s.status = ?1)
      ORDER BY s.created_at DESC, s.id
      LIMIT ?2 OFFSET ?3`,
  ).bind(status, limit, offset).all();
  return json({ submissions: results, limit, offset });
}

async function getSubmission(id, env) {
  const submission = await env.DB.prepare('SELECT * FROM submissions WHERE id = ?').bind(id).first();
  if (!submission) return json({ error: 'Not found' }, 404);
  const { results } = await env.DB.prepare(
    `SELECT position, kind, text_body, url, r2_key, filename, content_type, size_bytes, sha256
       FROM submission_parts WHERE submission_id = ? ORDER BY position`,
  ).bind(id).all();
  const parts = results.map((part) => ({
    ...part,
    file_url: part.r2_key ? `/api/admin/files/${part.r2_key}` : null,
  }));
  return json({ submission: { ...submission, parts } });
}

async function updateSubmission(id, request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Send a JSON body' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Send a JSON object' }, 400);
  const sets = [];
  const values = [];
  if ('status' in body) {
    if (!STATUSES.includes(body.status)) return json({ error: `status must be one of ${STATUSES.join(', ')}` }, 400);
    sets.push('status = ?');
    values.push(body.status);
  }
  if ('judge_notes' in body) {
    if (body.judge_notes !== null && typeof body.judge_notes !== 'string') {
      return json({ error: 'judge_notes must be text or null' }, 400);
    }
    sets.push('judge_notes = ?');
    values.push(body.judge_notes);
  }
  if (!sets.length) return json({ error: 'Nothing to update: send status and/or judge_notes' }, 400);
  const result = await env.DB.prepare(
    `UPDATE submissions SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
  ).bind(...values, id).run();
  if (!result.meta?.changes) return json({ error: 'Not found' }, 404);
  return getSubmission(id, env);
}

async function deleteSubmission(id, env) {
  const { results } = await env.DB.prepare(
    'SELECT r2_key FROM submission_parts WHERE submission_id = ? AND r2_key IS NOT NULL',
  ).bind(id).all();
  const [, deleted] = await env.DB.batch([
    env.DB.prepare('DELETE FROM submission_parts WHERE submission_id = ?').bind(id),
    env.DB.prepare('DELETE FROM submissions WHERE id = ?').bind(id),
  ]);
  if (!deleted.meta?.changes) return json({ error: 'Not found' }, 404);
  const keys = results.map((row) => row.r2_key);
  if (keys.length) await env.SUBMISSIONS.delete(keys);
  return json({ deleted: id });
}

async function getFile(key, env) {
  if (!key.startsWith('submissions/')) return json({ error: 'Not found' }, 404);
  const object = await env.SUBMISSIONS.get(key);
  if (!object) return json({ error: 'Not found' }, 404);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  const filename = object.customMetadata?.filename || key.split('/').pop();
  headers.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(filename)}`);
  headers.set('Content-Length', String(object.size));
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  // Uploaded files are untrusted: never let one run scripts on this origin.
  headers.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
  return new Response(object.body, { headers });
}

/** Routes /api/admin/*. Returns 404 when no ADMIN_TOKEN is configured, so the tools stay hidden. */
export async function handleAdmin(request, env, pathname) {
  if (!env.ADMIN_TOKEN) return json({ error: 'Not found' }, 404);
  if (!(await isAdmin(request, env))) {
    return json({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
  }
  const url = new URL(request.url);
  const method = request.method;

  if (pathname === '/api/admin/submissions') {
    if (method !== 'GET') return json({ error: 'Method not allowed' }, 405, { Allow: 'GET' });
    return listSubmissions(url, env);
  }

  const one = pathname.match(/^\/api\/admin\/submissions\/([^/]+)$/);
  if (one) {
    const id = one[1].toLowerCase();
    if (!ID_RE.test(id)) return json({ error: 'Not found' }, 404);
    if (method === 'GET') return getSubmission(id, env);
    if (method === 'PATCH') return updateSubmission(id, request, env);
    if (method === 'DELETE') return deleteSubmission(id, env);
    return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, PATCH, DELETE' });
  }

  if (pathname.startsWith('/api/admin/files/')) {
    if (method !== 'GET') return json({ error: 'Method not allowed' }, 405, { Allow: 'GET' });
    return getFile(decodeURIComponent(pathname.slice('/api/admin/files/'.length)), env);
  }

  return json({ error: 'Not found' }, 404);
}
