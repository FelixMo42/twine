locals {
  account_id = "3a2415faf438ad5325ad1e8cba534fd1"
}

# ---------------------------------------------------------------------------
# Worker
#
# This manages the Worker itself (workers.dev URL, observability, logpush).
# The code, assets, bindings and compatibility settings are still deployed by
# Workers Builds running `npx wrangler deploy` from wrangler.jsonc on main.
# ---------------------------------------------------------------------------

resource "cloudflare_worker" "poetry_quest" {
  account_id = local.account_id
  name       = "poetry-quest"
  logpush    = false
  tags       = []

  subdomain = {
    enabled          = true
    previews_enabled = true
  }

  observability = {
    enabled             = false
    head_sampling_rate  = 1
    redact_query_string = false

    logs = {
      enabled            = false
      head_sampling_rate = 1
      invocation_logs    = true
      persist            = true
      destinations       = []
    }

    traces = {
      enabled            = false
      head_sampling_rate = 1
      persist            = true
      destinations       = []
    }
  }

  lifecycle {
    prevent_destroy = true
  }
}

# ---------------------------------------------------------------------------
# D1: competition entries (binding DB). Schema lives in ../migrations and is
# applied with wrangler, not here.
# ---------------------------------------------------------------------------

resource "cloudflare_d1_database" "submissions" {
  account_id = local.account_id
  name       = "poetry-quest"

  read_replication = {
    mode = "disabled"
  }

  lifecycle {
    prevent_destroy = true
  }
}

# Used by pull request previews (`npx wrangler preview`).
resource "cloudflare_d1_database" "submissions_preview" {
  account_id = local.account_id
  name       = "poetry-quest-preview"

  read_replication = {
    mode = "disabled"
  }

  lifecycle {
    prevent_destroy = true
  }
}

# ---------------------------------------------------------------------------
# R2: uploaded artwork (binding SUBMISSIONS). Private; r2.dev access is off.
# ---------------------------------------------------------------------------

resource "cloudflare_r2_bucket" "submissions" {
  account_id    = local.account_id
  name          = "poetry-quest-submissions"
  storage_class = "Standard"

  lifecycle {
    prevent_destroy = true
  }
}

# Used by pull request previews (`npx wrangler preview`).
resource "cloudflare_r2_bucket" "submissions_preview" {
  account_id    = local.account_id
  name          = "poetry-quest-submissions-preview"
  storage_class = "Standard"

  lifecycle {
    prevent_destroy = true
  }
}
