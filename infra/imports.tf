# Everything below already existed before OpenTofu, so it is adopted rather
# than created. Once the first `tofu apply` has run, these blocks are no-ops
# and can be deleted.

import {
  to = cloudflare_worker.poetry_quest
  id = "3a2415faf438ad5325ad1e8cba534fd1/121f17006e484175ad5d8907a422c520"
}

import {
  to = cloudflare_d1_database.submissions
  id = "3a2415faf438ad5325ad1e8cba534fd1/09e1a6b2-87e5-4a14-8122-346c312cfbf5"
}

import {
  to = cloudflare_d1_database.submissions_preview
  id = "3a2415faf438ad5325ad1e8cba534fd1/73a970fd-054f-4193-8b13-a3fdedfafd39"
}

import {
  to = cloudflare_r2_bucket.submissions
  id = "3a2415faf438ad5325ad1e8cba534fd1/poetry-quest-submissions/default"
}

import {
  to = cloudflare_r2_bucket.submissions_preview
  id = "3a2415faf438ad5325ad1e8cba534fd1/poetry-quest-submissions-preview/default"
}
