-- OAuth grants for the MCP endpoint (/api/mcp).
--
-- ChatGPT's "add custom MCP server" form only offers OAuth, no authentication, or
-- both - it has no field for an API key or a custom header. BlogFlow therefore
-- runs a small OAuth 2.1 authorization server in front of the MCP endpoint, and
-- these three tables are its storage:
--
--   mcp_clients  dynamically registered clients (name + the redirect URIs we may
--                send an authorization code to). Public clients: no secret.
--   mcp_codes    one-time authorization codes (10 minutes, PKCE S256 challenge).
--   mcp_tokens   issued access + refresh tokens. Access tokens live one hour,
--                refresh tokens 90 days and rotate on every use.
--
-- Only SHA-256 hashes of codes and tokens are stored, never the values. A grant
-- belongs to exactly one user, so a connector can only ever act as the person who
-- approved it.
--
-- Idempotent: safe to run more than once, and the API applies the same DDL on boot
-- when it owns the tables.

CREATE TABLE IF NOT EXISTS mcp_clients (
    client_id     TEXT PRIMARY KEY,
    client_name   TEXT        NOT NULL DEFAULT '',
    redirect_uris TEXT        NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A client created by hand in Settings (ChatGPT's "User-Defined OAuth Client"
-- path) may hold a secret, and belongs to the workspace that made it.
ALTER TABLE mcp_clients ADD COLUMN IF NOT EXISTS client_secret_hash TEXT;
ALTER TABLE mcp_clients ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE mcp_clients ADD COLUMN IF NOT EXISTS created_by TEXT;

CREATE TABLE IF NOT EXISTS mcp_codes (
    code_hash      TEXT PRIMARY KEY,
    user_id        INTEGER     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    client_id      TEXT        NOT NULL,
    redirect_uri   TEXT        NOT NULL,
    code_challenge TEXT        NOT NULL DEFAULT '',
    scope          TEXT        NOT NULL DEFAULT '',
    expires_at     TIMESTAMPTZ NOT NULL,
    used_at        TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mcp_tokens (
    id                 TEXT PRIMARY KEY,
    user_id            INTEGER     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    client_id          TEXT        NOT NULL DEFAULT '',
    client_name        TEXT        NOT NULL DEFAULT '',
    access_hash        TEXT        NOT NULL,
    refresh_hash       TEXT        NOT NULL,
    scope              TEXT        NOT NULL DEFAULT '',
    access_expires_at  TIMESTAMPTZ NOT NULL,
    refresh_expires_at TIMESTAMPTZ NOT NULL,
    revoked_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mcp_tokens_refresh ON mcp_tokens (refresh_hash);
CREATE INDEX IF NOT EXISTS idx_mcp_tokens_user ON mcp_tokens (user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON mcp_clients, mcp_codes, mcp_tokens TO blogflow_app;
