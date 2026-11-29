import { sql } from "./db.js";

/**
 * Idempotent schema bootstrap. Safe to run on every cold start — it only issues
 * CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS statements, so the first
 * request warms an empty Supabase database and later requests are no-ops.
 *
 * The application starts with **empty tables**: no demo workspace, no seeded
 * content. The first account is either the operator-provisioned admin
 * (BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD) or the first person to
 * sign up, which is promoted automatically.
 */
export async function ensureSchema() {
    await sql`
        CREATE TABLE IF NOT EXISTS users (
            id            SERIAL PRIMARY KEY,
            name          TEXT NOT NULL,
            email         TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role          TEXT NOT NULL DEFAULT 'user',
            created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
            last_login_at TIMESTAMPTZ
        )`;

    // Existing installs upgrade in place.
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'`;
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now()`;
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_at TIMESTAMPTZ`;
    await sql`CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)`;

    await sql`
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash  TEXT PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
            expires_at  TIMESTAMPTZ NOT NULL
        )`;

    // One row (id = 1) describing the policy applied to every new signup. It is
    // editable from Settings → Administration by an admin, and copied into each
    // new account's own editable policy row.
    await sql`
        CREATE TABLE IF NOT EXISTS registration_policy (
            id             INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
            min_length     INTEGER NOT NULL DEFAULT 12,
            require_upper  INTEGER NOT NULL DEFAULT 1,
            require_lower  INTEGER NOT NULL DEFAULT 1,
            require_number INTEGER NOT NULL DEFAULT 1,
            require_symbol INTEGER NOT NULL DEFAULT 1,
            expiry_days    INTEGER NOT NULL DEFAULT 90,
            updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_by     INTEGER REFERENCES users(id) ON DELETE SET NULL
        )`;
    await sql`
        INSERT INTO registration_policy (id) VALUES (1)
        ON CONFLICT (id) DO NOTHING`;

    await sql`
        CREATE TABLE IF NOT EXISTS password_policy (
            user_id             INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            min_length          INTEGER NOT NULL DEFAULT 12,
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
    await sql`CREATE INDEX IF NOT EXISTS idx_posts_unpublish ON posts(user_id, unpublish_at)`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_user_slug ON posts(user_id, slug)`;

    await sql`
        CREATE TABLE IF NOT EXISTS activity (
            id         SERIAL PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            kind       TEXT NOT NULL,
            message    TEXT NOT NULL,
            post_id    TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;
    await sql`CREATE INDEX IF NOT EXISTS idx_activity_user ON activity(user_id, created_at DESC)`;

    await sql`
        CREATE TABLE IF NOT EXISTS settings_audit (
            id         SERIAL PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            section    TEXT NOT NULL,
            summary    TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;

    const tables = [
        "users",
        "sessions",
        "registration_policy",
        "password_policy",
        "api_settings",
        "api_keys",
        "mcp_servers",
        "linked_applications",
        "posts",
        "activity",
        "settings_audit",
    ];

    // Supabase exposes the public schema over PostgREST with the anon key, so
    // every table must deny anon/authenticated access: all reads and writes go
    // through this API using the service connection, never from the browser.
    for (const table of tables) {
        await sql.unsafe(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    }

    // Defence in depth: even if RLS were relaxed by a later migration, the
    // PostgREST roles must not hold table privileges in the first place.
    await sql.unsafe(`
        DO $$
        DECLARE role_name TEXT;
        BEGIN
            FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', role_name);
                    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
                    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', role_name);
                END IF;
            END LOOP;
        END $$`);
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
