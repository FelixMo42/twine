-- Poetry Quest competition entries (Cloudflare D1 / SQLite).
-- One row per entry. Entrants have no accounts, so their details live on the entry.
CREATE TABLE submissions (
  id            TEXT PRIMARY KEY,                       -- random UUID, given back to the entrant
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  status        TEXT NOT NULL DEFAULT 'received'
                CHECK (status IN ('received', 'in_review', 'shortlisted', 'winner', 'declined', 'withdrawn', 'spam')),

  -- About the entrant
  name          TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  email         TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 320),
  contact_other TEXT CHECK (contact_other IS NULL OR length(contact_other) <= 1000), -- phone, socials, website
  about         TEXT CHECK (about IS NULL OR length(about) <= 5000),                -- short bio

  -- About the work
  title         TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  statement     TEXT CHECK (statement IS NULL OR length(statement) <= 10000),       -- how it speaks to the theme
  consent_terms   INTEGER NOT NULL CHECK (consent_terms = 1),                       -- agreed to the rules
  consent_publish INTEGER NOT NULL DEFAULT 0 CHECK (consent_publish IN (0, 1)),     -- ok to show publicly

  judge_notes   TEXT,                                   -- private, never returned to entrants
  ip_hash       TEXT                                    -- salted hash, for spotting abuse only
);
CREATE INDEX submissions_created_idx ON submissions (created_at DESC);
CREATE INDEX submissions_status_idx  ON submissions (status, created_at DESC);
CREATE INDEX submissions_email_idx   ON submissions (email COLLATE NOCASE);

-- The artwork itself: any number of parts, in order, of any kind.
-- A part is inline text (a typed poem), an uploaded file kept in R2, or a link.
CREATE TABLE submission_parts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  position      INTEGER NOT NULL CHECK (position >= 0),
  kind          TEXT NOT NULL
                CHECK (kind IN ('text', 'image', 'audio', 'video', 'document', 'link', 'other')),

  text_body     TEXT CHECK (text_body IS NULL OR length(text_body) <= 50000),  -- kind = 'text'
  url           TEXT CHECK (url IS NULL OR length(url) <= 2000),               -- kind = 'link'
  r2_key        TEXT UNIQUE,                                                   -- uploaded file
  filename      TEXT CHECK (filename IS NULL OR length(filename) <= 255),
  content_type  TEXT,
  size_bytes    INTEGER CHECK (size_bytes IS NULL OR size_bytes >= 0),
  sha256        TEXT,

  UNIQUE (submission_id, position),
  CHECK (
    (kind = 'text' AND text_body IS NOT NULL AND url IS NULL AND r2_key IS NULL) OR
    (kind = 'link' AND url IS NOT NULL AND text_body IS NULL AND r2_key IS NULL) OR
    (kind NOT IN ('text', 'link') AND r2_key IS NOT NULL AND text_body IS NULL AND url IS NULL)
  )
);
CREATE INDEX submission_parts_submission_idx ON submission_parts (submission_id, position);
