-- Run once as the database owner in a dedicated database.
BEGIN;
CREATE SCHEMA app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;

CREATE TABLE app.poems (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 100),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  author text NOT NULL CHECK (length(author) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX poems_updated_at_idx ON app.poems (updated_at DESC, id);

CREATE ROLE poetry_reader LOGIN;
CREATE ROLE poetry_writer LOGIN;
GRANT USAGE ON SCHEMA app TO poetry_reader, poetry_writer;
GRANT SELECT ON app.poems TO poetry_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.poems TO poetry_writer;
-- Future tables must be created by the same owner that runs this migration.
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT ON TABLES TO poetry_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO poetry_writer;
COMMIT;

-- Set each role's password separately with psql's \password command.
