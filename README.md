# Poetry Quest

A small JavaScript starter: Cloudflare serves `public/` as static assets, a Worker reads Postgres, and an independent AWS Lambda writes to the same database. The Worker uses Cloudflare's Node.js compatibility layer, rather than a long-running Node server. No frontend framework or asset build step is required.

```text
Browser ── static files ──> Cloudflare Static Assets
Browser ── GET /api/poems ──> Worker ── poetry_reader ──> Neon Postgres
IAM-authorized caller ──> AWS Lambda ── poetry_writer ──> Neon Postgres
```

## Local development

Use Node.js 22 or newer (and npm).

```sh
npm ci
npm run dev
```

Open the local URL printed by Wrangler. `dev` explicitly uses an in-memory sample poem, so no cloud account or database is needed. Demo mode is not enabled in deployment configuration. `GET /api/health` checks the Worker; `GET /api/poems` checks database access. The poem routes support GET and HEAD only (submissions are described below); API routes return JSON and disable response caching so edits are visible on the next fetch. The public API exposes all poem fields; store only public content in this table.

## Database setup

This starter uses Neon because its HTTP Postgres driver works in both Workers and Lambda. Create a Neon project and a dedicated database, then run the scripts as its owner using `psql` (or run the SQL in Neon's SQL editor):

```sh
psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/001-init.sql
psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/seed.sql
psql "$DATABASE_ADMIN_URL"
```

In the interactive psql session, set strong, distinct passwords without putting them in SQL files or shell history:

```text
\password poetry_reader
\password poetry_writer
\q
```

The initialization script runs once and creates the `app` schema, a `poems` table, and two login roles. `poetry_reader` has SELECT privileges; `poetry_writer` has SELECT, INSERT, UPDATE, and DELETE. Neither owns the table or has schema CREATE privileges. Future migrations should use the original owner so default grants apply. Do not use owner credentials in either runtime.

Copy `.dev.vars.example` to `.dev.vars` and supply a Neon connection string using the **poetry_reader** credentials, preserving SSL parameters. Then run:

```sh
npm run dev:db
```

`.dev.vars` is ignored by Git. It is loaded locally, not deployed. No database credentials go in `public/` or browser JavaScript. To verify permissions after provisioning, connect as `poetry_reader`, confirm `SELECT * FROM app.poems` succeeds, and confirm an `UPDATE app.poems SET title = title WHERE false` fails with permission denied.

## Cloudflare deployment

```sh
npx wrangler login
npx wrangler secret put DATABASE_READ_URL
npm run check
npm run deploy
```

Provide the reader connection string at the secret prompt. Adjust `name` in `wrangler.jsonc` for your Cloudflare account. Static assets and the API deploy together. `/api` and `/api/*` always invoke the Worker; asset requests use Cloudflare static hosting. A missing secret or failed query returns HTTP 503 instead of silently serving demo data. The Worker's account settings, D1 databases and R2 buckets are managed with OpenTofu in [`infra/`](infra/README.md).

## Competition submissions

Entries for the competition are stored on Cloudflare: **D1** (`poetry-quest` database, binding `DB`) holds the entry details and **R2** (`poetry-quest-submissions` bucket, binding `SUBMISSIONS`) holds uploaded files. There are no entrant accounts. The schema is in `migrations/0001_submissions.sql`:

- `submissions`: one row per entry. Entrant `name`, `email`, optional `contact_other` (phone, socials, website) and `about` (bio); the work's `title` and optional `statement`; `consent_terms` (required) and `consent_publish`; a judging `status` (`received`, `in_review`, `shortlisted`, `winner`, `declined`, `withdrawn`, `spam`) and private `judge_notes`.
- `submission_parts`: the artwork itself, any number of ordered parts. Each part is inline `text` (a typed poem), a `link` (for example a long video hosted elsewhere), or an uploaded file classed as `image`, `audio`, `video`, `document` or `other`, with its R2 key, filename, type, size and SHA-256.

### Submitting

`POST /api/submissions` takes `multipart/form-data` with these fields:

| Field | Required | Notes |
| --- | --- | --- |
| `name`, `email`, `title` | yes | |
| `consent_terms` | yes | checkbox: `on`, `true`, `1` or `yes` |
| `contact_other`, `about`, `statement` | no | |
| `consent_publish` | no | checkbox |
| `text` | at least one of `text`, `link`, `file` | repeatable; a typed piece |
| `link` | | repeatable; an http(s) URL |
| `file` | | repeatable; any format, 50 MB each, 95 MB per request |
| `cf-turnstile-response` | only if `TURNSTILE_SECRET` is set | Turnstile spam check |

It answers `201 {"id": "...", "status": "received", "parts": 3}`, or `400` with an `error` message to show the entrant. Files go to R2 first and every row is written in one D1 batch; if the database write fails, the uploaded files are removed.

### Judging tools

Set an admin token with `npx wrangler secret put ADMIN_TOKEN` (a long random string). Until it is set, `/api/admin/*` answers 404. Send it as `Authorization: Bearer <token>`:

- `GET /api/admin/submissions?status=&limit=&offset=` lists entries, newest first.
- `GET /api/admin/submissions/:id` returns an entry with its parts and a `file_url` for each file.
- `PATCH /api/admin/submissions/:id` with JSON `{"status": "...", "judge_notes": "..."}` updates it.
- `DELETE /api/admin/submissions/:id` removes an entry and its files (for example on a removal request).
- `GET /api/admin/files/<r2_key>` streams a file. Files are served sandboxed so an uploaded HTML or SVG file cannot run scripts.

Optional secrets: `IP_HASH_SALT` stores a salted hash of the sender's IP on each entry for spotting abuse (no raw IPs are stored), and `TURNSTILE_SECRET` turns on the Turnstile check once the form includes the widget.

### Schema changes

Add a numbered file to `migrations/` and run `npm run db:migrate` (remote) or `npm run db:migrate:local` (for `npm run dev:db`). Apply a migration before merging code that depends on it, since a merge to `main` deploys.

## AWS Lambda writes

`lambdas/upsert-poem.js` exports a handler for **direct Lambda invocations**. It validates a poem object and inserts or updates it using parameterized SQL. It is an example of the separate write path; the browser does not invoke it.

```sh
npm run build:lambda
cd dist/lambda
zip function.zip index.mjs
```

Upload `dist/lambda/function.zip` to a Node.js 22.x Lambda function, set its handler to `index.handler`, and configure `DATABASE_WRITE_URL` with the **poetry_writer** connection string. Use an encrypted Lambda environment variable or adapt the handler to retrieve it from AWS Secrets Manager. Allow sufficient timeout for a cold database connection (for example, 15 seconds). No Lambda URL or API Gateway is needed: grant trusted callers `lambda:InvokeFunction` through IAM. The handler assumes AWS IAM has authorized the invocation; add authentication before exposing any future HTTP write endpoint.

Example direct invocation payload:

```json
{
  "id": "welcome",
  "title": "A beginning",
  "author": "Poetry Quest",
  "body": "A new line, a new beginning."
}
```

Refresh the page after a successful write. The app reads up to the 50 most recently updated poems. Add pagination when the collection grows.

## Checks and layout

```sh
npm test
npm run check
npm run build:lambda
```

Tests cover API routing, read-only methods, failure handling, explicit demo mode, and Lambda validation. `check` also bundles the Worker in a Wrangler dry run; `build:lambda` bundles the independent writer. Tests use injected database functions and do not access a live database. Verify the role permissions against your provisioned database separately.

- `public/`: static HTML, CSS, browser JavaScript, and security headers.
- `src/`: Worker routes, poem reads, and submissions (`submissions.js`).
- `db/`: Postgres schema, roles, and optional seed data for poems.
- `migrations/`: D1 schema for competition submissions.
- `lambdas/`: independent database writer.
- `test/`: Node.js test runner tests.

References: [Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/), [asset routing](https://developers.cloudflare.com/workers/static-assets/binding/), [Neon serverless driver](https://neon.com/docs/serverless/serverless-driver).
