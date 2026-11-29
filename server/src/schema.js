import { sql } from "./db.js";

/**
 * Idempotent schema bootstrap. Safe to run on every cold start — it only issues
 * CREATE ... IF NOT EXISTS statements, so the first request warms an empty
 * Supabase database and later requests are no-ops.
 */
export async function ensureSchema() {
    await sql`
        CREATE TABLE IF NOT EXISTS users (
            id            SERIAL PRIMARY KEY,
            name          TEXT NOT NULL,
            email         TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
            last_login_at TIMESTAMPTZ
        )`;

    await sql`
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash  TEXT PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
            expires_at  TIMESTAMPTZ NOT NULL
        )`;

    await sql`
        CREATE TABLE IF NOT EXISTS password_policy (
            user_id             INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            min_length          INTEGER NOT NULL DEFAULT 10,
            require_upper       INTEGER NOT NULL DEFAULT 1,
            require_lower       INTEGER NOT NULL DEFAULT 1,
            require_number      INTEGER NOT NULL DEFAULT 1,
            require_symbol      INTEGER NOT NULL DEFAULT 1,
            expiry_days         INTEGER NOT NULL DEFAULT 90,
            password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;

    await sql`
        CREATE TABLE IF NOT EXISTS api_settings (
            user_id               INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            recycle_period_days   INTEGER NOT NULL DEFAULT 30,
            auto_recycle_enabled  INTEGER NOT NULL DEFAULT 1,
            grace_period_days     INTEGER NOT NULL DEFAULT 3,
            updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;

    await sql`
        CREATE TABLE IF NOT EXISTS api_keys (
            id          TEXT PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name        TEXT NOT NULL,
            prefix      TEXT NOT NULL,
            secret_hash TEXT NOT NULL,
            scopes      TEXT NOT NULL,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
            expires_at  TIMESTAMPTZ NOT NULL,
            revoked_at  TIMESTAMPTZ
        )`;

    await sql`
        CREATE TABLE IF NOT EXISTS mcp_servers (
            id           TEXT PRIMARY KEY,
            user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name         TEXT NOT NULL,
            transport    TEXT NOT NULL,
            endpoint     TEXT NOT NULL,
            tools        TEXT NOT NULL,
            enabled      INTEGER NOT NULL DEFAULT 1,
            created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
            last_ping_at TIMESTAMPTZ
        )`;

    await sql`
        CREATE TABLE IF NOT EXISTS linked_applications (
            id           TEXT PRIMARY KEY,
            user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            platform     TEXT NOT NULL,
            account      TEXT NOT NULL,
            status       TEXT NOT NULL DEFAULT 'connected',
            auto_publish INTEGER NOT NULL DEFAULT 1,
            created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;

    await sql`
        CREATE TABLE IF NOT EXISTS posts (
            id             TEXT PRIMARY KEY,
            user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            title          TEXT NOT NULL,
            slug           TEXT NOT NULL,
            excerpt        TEXT NOT NULL DEFAULT '',
            content        TEXT NOT NULL DEFAULT '',
            category       TEXT NOT NULL DEFAULT 'General',
            tags           TEXT NOT NULL DEFAULT '',
            cover          TEXT NOT NULL DEFAULT 'violet',
            status         TEXT NOT NULL DEFAULT 'draft',
            author         TEXT NOT NULL DEFAULT '',
            views          INTEGER NOT NULL DEFAULT 0,
            word_count     INTEGER NOT NULL DEFAULT 0,
            created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
            published_at   TIMESTAMPTZ,
            unpublish_at   TIMESTAMPTZ,
            recycled_at    TIMESTAMPTZ,
            sync_platforms TEXT NOT NULL DEFAULT ''
        )`;

    await sql`CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(user_id, status)`;

    await sql`
        CREATE TABLE IF NOT EXISTS activity (
            id         SERIAL PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            kind       TEXT NOT NULL,
            message    TEXT NOT NULL,
            post_id    TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;

    await sql`
        CREATE TABLE IF NOT EXISTS settings_audit (
            id         SERIAL PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            section    TEXT NOT NULL,
            summary    TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;

    // Supabase is reachable from the browser with the anon key, so every table must
    // deny anon/authenticated access: all reads and writes go through this API with
    // the service connection, never from the client.
    for (const table of [
        "users",
        "sessions",
        "password_policy",
        "api_settings",
        "api_keys",
        "mcp_servers",
        "linked_applications",
        "posts",
        "activity",
        "settings_audit",
    ]) {
        await sql.unsafe(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    }
}

let ensured = null;
/** Runs the bootstrap once per process; concurrent callers share the same promise. */
export function ensureSchemaOnce() {
    if (!ensured) {
        ensured = ensureSchema().catch((error) => {
            ensured = null;
            throw error;
        });
    }
    return ensured;
}
