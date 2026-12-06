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

Open the local URL printed by Wrangler. `dev` explicitly uses an in-memory sample poem, so no cloud account or database is needed. Demo mode is not enabled in deployment configuration. `GET /api/health` checks the Worker; `GET /api/poems` checks database access. API routes support GET and HEAD only, return JSON, and disable response caching so edits are visible on the next fetch. The public API exposes all poem fields; store only public content in this table.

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

Provide the reader connection string at the secret prompt. Adjust `name` in `wrangler.jsonc` for your Cloudflare account. Static assets and the API deploy together. `/api` and `/api/*` always invoke the Worker; asset requests use Cloudflare static hosting. A missing secret or failed query returns HTTP 503 instead of silently serving demo data. This repository does not provision cloud resources automatically.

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
- `src/`: Worker routes and database reads.
- `db/`: schema, roles, and optional seed data.
- `lambdas/`: independent database writer.
- `test/`: Node.js test runner tests.

References: [Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/), [asset routing](https://developers.cloudflare.com/workers/static-assets/binding/), [Neon serverless driver](https://neon.com/docs/serverless/serverless-driver).
