# Infrastructure (OpenTofu)

The Cloudflare resources behind Poetry Quest are declared here with
[OpenTofu](https://opentofu.org). Change them by editing these files, not the
dashboard.

| Resource | Name | Notes |
| --- | --- | --- |
| `cloudflare_worker.poetry_quest` | `poetry-quest` | workers.dev URL and preview URLs on, observability and logpush off |
| `cloudflare_d1_database.submissions` | `poetry-quest` | Binding `DB` |
| `cloudflare_d1_database.submissions_preview` | `poetry-quest-preview` | Binding `DB` in PR previews |
| `cloudflare_r2_bucket.submissions` | `poetry-quest-submissions` | Binding `SUBMISSIONS`, private |
| `cloudflare_r2_bucket.submissions_preview` | `poetry-quest-submissions-preview` | Binding `SUBMISSIONS` in PR previews |

Every resource has `prevent_destroy`, so a mistake in this folder cannot delete
the submissions database or bucket.

## What is not managed here

- **Worker code, assets, bindings and compatibility settings.** Workers Builds
  still deploys them with `npx wrangler deploy` from `wrangler.jsonc` on every
  push to main. OpenTofu only owns the Worker's account-level settings.
- **D1 schema.** Migrations in `../migrations` are still applied with wrangler.
- **Secrets** such as `ADMIN_TOKEN` (`npx wrangler secret put`), so they never
  land in state.
- **The Workers Builds GitHub connection**, set up in the dashboard.
- **The state bucket** `poetry-quest-tofu-state`, which has to exist before
  OpenTofu can run.

## How changes are applied

`.github/workflows/infra.yml` runs whenever `infra/` changes:

- On a pull request it runs `tofu plan`, so the log shows what will change.
- On a push to main it runs `tofu plan` and then applies that plan.

The first apply imports the existing resources (see `imports.tf`) instead of
creating them. After it succeeds, `imports.tf` can be deleted.

## One-time setup

1. **Cloudflare API token** (My Profile > API Tokens > Create Token > Custom),
   scoped to this account, with these account permissions:
   - Workers Scripts: Edit
   - D1: Edit
   - Workers R2 Storage: Edit
2. **R2 token for state** (R2 > Manage API tokens > Create Account API token),
   permission *Object Read & Write*, limited to the bucket
   `poetry-quest-tofu-state`. Keep the Access Key ID and Secret Access Key.
3. Add three repository secrets (Settings > Secrets and variables > Actions):
   - `CLOUDFLARE_API_TOKEN`: token from step 1
   - `R2_STATE_ACCESS_KEY_ID`: Access Key ID from step 2
   - `R2_STATE_SECRET_ACCESS_KEY`: Secret Access Key from step 2
4. Run the workflow (Actions > Infrastructure (OpenTofu) > Run workflow) or
   push a change under `infra/`. Check that the plan only shows 5 imports and
   no changes or replacements.

Until the secrets exist the workflow only checks formatting and runs `tofu validate`, then skips plan and apply.

## Running locally

```sh
cd infra
export CLOUDFLARE_API_TOKEN=...
export AWS_ACCESS_KEY_ID=...        # R2 state token
export AWS_SECRET_ACCESS_KEY=...
tofu init
tofu plan
```

Commit `.terraform.lock.hcl` after the first `tofu init` so CI uses the same
provider version.
