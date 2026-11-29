import { connectAsOwner, sql } from "./db.js";

/**
 * Runs DDL that only the table owner may execute. When this role is not the
 * owner, the statement is retried on a connection opened as the project's
 * privileged Postgres user (`postgres`), which owns every workspace table — so
 * an install that predates a column heals itself instead of failing at sign-in.
 * Statement text is static, never user input.
 */
const optional = async (statement) => {
    try {
        await sql.unsafe(statement);
        return true;
    } catch (error) {
        if (error.code !== "42501") throw error;
    }

    const owner = await connectAsOwner();
    if (!owner) {
        console.warn("[schema] needs the table owner to apply:", statement.trim().split("\n")[0]);
        return false;
    }
    try {
        await owner.unsafe(statement);
        console.log("[schema] applied as the table owner:", statement.trim().split("\n")[0]);
        return true;
    } catch (error) {
        if (error.code !== "42501") throw error;
        console.warn("[schema] skipped (not the owner):", statement.trim().split("\n")[0]);
        return false;
    }
};

/**
 * Idempotent schema bootstrap. Safe to run on every cold start — it only issues
 * CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS statements, so the first
 * request warms an empty Supabase database and later requests are no-ops.
 *
 * The application starts with **empty tables**: no demo workspace, no seeded
 * content, no accounts. Identity lives in Supabase Auth and arrives by invite;
 * this schema only holds the workspace data each signed-in person owns.
 */
export async function ensureSchema() {
    // One row per Supabase Auth user: the workspace profile. Supabase owns the
    // email, password and account lifecycle; this table only stores what the app
    // needs. (password_hash is a legacy column from earlier releases: it is left
    // in place, nullable, so old installs roll forward, and is never read.)
    await optional(`
        CREATE TABLE IF NOT EXISTS users (
            id               SERIAL PRIMARY KEY,
            supabase_user_id UUID UNIQUE,
            name             TEXT NOT NULL,
            email            TEXT NOT NULL UNIQUE,
            password_hash    TEXT,
            created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
            last_login_at    TIMESTAMPTZ
        )`);

    // Existing installs upgrade in place.
    await optional(`ALTER TABLE users ADD COLUMN IF NOT EXISTS supabase_user_id UUID`);
    await optional(`ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`);
    await optional(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_supabase_id ON users(supabase_user_id)`);

    // Audit of invites sent through Supabase (the account itself lives there).
    await optional(`
        CREATE TABLE IF NOT EXISTS invites (
            id               TEXT PRIMARY KEY,
            email            TEXT NOT NULL,
            supabase_user_id UUID,
            status           TEXT NOT NULL DEFAULT 'pending',
            invited_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
            invited_at       TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
    await optional(`CREATE UNIQUE INDEX IF NOT EXISTS idx_invites_email ON invites(email)`);

    await optional(`
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash     TEXT PRIMARY KEY,
            user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            supabase_token TEXT,
            created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
            expires_at     TIMESTAMPTZ NOT NULL
        )`);
    await optional(`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS supabase_token TEXT`);

    // Where and when a post is recycled is a publishing rule, kept apart from the
    // API settings: the period belongs to the published application, not to keys.
    await optional(`
        CREATE TABLE IF NOT EXISTS publish_settings (
            user_id               INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            recycle_period_days   INTEGER NOT NULL DEFAULT 30,
            auto_recycle_enabled  INTEGER NOT NULL DEFAULT 1,
            grace_period_days     INTEGER NOT NULL DEFAULT 3,
            updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);

    // Carry any existing policy over from the legacy table, then keep only the
    // API-specific columns there. The copy is skipped once the legacy columns are
    // gone, so a second boot on an already-migrated database is a no-op.
    const legacyRows = await sql`
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'api_settings'
          AND column_name = 'recycle_period_days'`;
    if (legacyRows.length) {
        await optional(`
            INSERT INTO publish_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at)
            SELECT user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at
            FROM api_settings
            ON CONFLICT (user_id) DO NOTHING`);
    }

    await optional(`
        CREATE TABLE IF NOT EXISTS api_settings (
            user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
    await optional(`ALTER TABLE api_settings DROP COLUMN IF EXISTS recycle_period_days`);
    await optional(`ALTER TABLE api_settings DROP COLUMN IF EXISTS auto_recycle_enabled`);
    await optional(`ALTER TABLE api_settings DROP COLUMN IF EXISTS grace_period_days`);
    // The rotation window new API keys are created with (1w / 1m / 3m / 6m / 1y /
    // never). Existing keys keep their own expiry, so this is only a default.
    await optional(`ALTER TABLE api_settings ADD COLUMN IF NOT EXISTS key_rotation TEXT NOT NULL DEFAULT '1m'`);

    await optional(`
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
        )`);
    // Each key carries the rotation window it was created with, and a NULL
    // `expires_at` means "never" — so the NOT NULL above has to go.
    await optional(`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS rotation TEXT NOT NULL DEFAULT '1m'`);
    // Rows written before the choices existed carried a days count; they read as
    // the one-month default until the key is next rotated.
    await optional(`UPDATE api_keys SET rotation = '1m'
        WHERE rotation NOT IN ('1w', '1m', '3m', '6m', '1y', 'never')`);
    await optional(`ALTER TABLE api_keys ALTER COLUMN expires_at DROP NOT NULL`);

    // OAuth grants for the MCP endpoint (ChatGPT, Claude, …). Clients register
    // dynamically; codes and tokens are stored hashed, and every grant belongs to
    // exactly one workspace.
    await optional(`
        CREATE TABLE IF NOT EXISTS mcp_clients (
            client_id     TEXT PRIMARY KEY,
            client_name   TEXT NOT NULL DEFAULT '',
            redirect_uris TEXT NOT NULL DEFAULT '',
            created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
    // A client created by hand in Settings → MCP servers (ChatGPT's "user-defined
    // OAuth client" path) may also hold a secret and the ChatGPT callback.
    await optional(`ALTER TABLE mcp_clients ADD COLUMN IF NOT EXISTS client_secret_hash TEXT`);
    await optional(`ALTER TABLE mcp_clients ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE`);
    await optional(`ALTER TABLE mcp_clients ADD COLUMN IF NOT EXISTS created_by TEXT`);
    await optional(`
        CREATE TABLE IF NOT EXISTS mcp_codes (
            code_hash      TEXT PRIMARY KEY,
            user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            client_id      TEXT NOT NULL,
            redirect_uri   TEXT NOT NULL,
            code_challenge TEXT NOT NULL DEFAULT '',
            scope          TEXT NOT NULL DEFAULT '',
            expires_at     TIMESTAMPTZ NOT NULL,
            used_at        TIMESTAMPTZ,
            created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
    await optional(`
        CREATE TABLE IF NOT EXISTS mcp_tokens (
            id                 TEXT PRIMARY KEY,
            user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            client_id          TEXT NOT NULL DEFAULT '',
            client_name        TEXT NOT NULL DEFAULT '',
            access_hash        TEXT NOT NULL,
            refresh_hash       TEXT NOT NULL,
            scope              TEXT NOT NULL DEFAULT '',
            access_expires_at  TIMESTAMPTZ NOT NULL,
            refresh_expires_at TIMESTAMPTZ NOT NULL,
            revoked_at         TIMESTAMPTZ,
            created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
    await optional(`CREATE INDEX IF NOT EXISTS idx_mcp_tokens_refresh ON mcp_tokens(refresh_hash)`);
    await optional(`CREATE INDEX IF NOT EXISTS idx_mcp_tokens_user ON mcp_tokens(user_id)`);

    await optional(`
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
        )`);

    await optional(`
        CREATE TABLE IF NOT EXISTS linked_applications (
            id           TEXT PRIMARY KEY,
            user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name         TEXT NOT NULL,
            url          TEXT NOT NULL,
            api_key_hash TEXT NOT NULL,
            api_key_hint TEXT NOT NULL DEFAULT '',
            status       TEXT NOT NULL DEFAULT 'connected',
            auto_publish INTEGER NOT NULL DEFAULT 1,
            created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);

    // An application is configured by name, URL and API key. Older installs stored
    // a free-form `platform` and `account`; those become name and url so the rows
    // stay usable.
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS name TEXT`);
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS url TEXT`);
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS api_key_hash TEXT`);
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS api_key_hint TEXT NOT NULL DEFAULT ''`);
    // Library applications: the catalogue entry they came from, their protocol
    // metadata, the key itself (encrypted — it has to be replayed to the app) and
    // the result of the last connection test.
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS library_id TEXT NOT NULL DEFAULT ''`);
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS api TEXT`);
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS api_key_encrypted TEXT NOT NULL DEFAULT ''`);
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ`);
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS last_status TEXT NOT NULL DEFAULT ''`);
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS last_message TEXT NOT NULL DEFAULT ''`);
    // Some applications need one more thing before they can take a post — Outrank
    // publishes into a *product*, so it needs the product id. Kept as free-form
    // settings (no secrets: the key stays in api_key_encrypted) rather than a
    // column per integration.
    await optional(`ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS settings TEXT NOT NULL DEFAULT '{}'`);
    await optional(`
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public' AND table_name = 'linked_applications' AND column_name = 'platform') THEN
                UPDATE linked_applications SET name = platform WHERE name IS NULL;
                UPDATE linked_applications SET url = COALESCE(NULLIF(account, ''), 'https://example.com') WHERE url IS NULL;
            END IF;
            UPDATE linked_applications SET name = 'Application' WHERE name IS NULL;
            UPDATE linked_applications SET url = 'https://example.com' WHERE url IS NULL;
            UPDATE linked_applications SET api_key_hash = '' WHERE api_key_hash IS NULL;
        END $$`);
    await optional(`ALTER TABLE linked_applications ALTER COLUMN name SET NOT NULL`);
    await optional(`ALTER TABLE linked_applications ALTER COLUMN url SET NOT NULL`);
    await optional(`ALTER TABLE linked_applications ALTER COLUMN api_key_hash SET NOT NULL`);
    // The old free-form columns are block NOT NULL; drop them now that their data
    // has been carried into `name` and `url`.
    await optional(`ALTER TABLE linked_applications DROP COLUMN IF EXISTS platform`);
    await optional(`ALTER TABLE linked_applications DROP COLUMN IF EXISTS account`);

    await optional(`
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
        )`);

    // Scheduling: a draft with a date becomes a real publish when the date arrives.
    await optional(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ`);
    await optional(`CREATE INDEX IF NOT EXISTS idx_posts_scheduled ON posts(status, scheduled_at)`);

    // Publish records: what happened when a post was pushed to a linked application.
    // One row per post + application keeps the remote id (needed to take the article
    // down again) and the error, when there was one.
    await optional(`
        CREATE TABLE IF NOT EXISTS publish_records (
            id                TEXT PRIMARY KEY,
            user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            post_id           TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
            app_id            TEXT NOT NULL,
            app_name          TEXT NOT NULL DEFAULT '',
            remote_id         TEXT,
            remote_url        TEXT,
            sync_mode         TEXT NOT NULL DEFAULT 'manual',
            ok                INTEGER NOT NULL DEFAULT 0,
            message           TEXT NOT NULL DEFAULT '',
            created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
            unpublished_at    TIMESTAMPTZ
        )`);
    await optional(`CREATE INDEX IF NOT EXISTS idx_publish_records_post ON publish_records(user_id, post_id)`);
    await optional(`CREATE INDEX IF NOT EXISTS idx_publish_records_app ON publish_records(user_id, app_id)`);

    await optional(`CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id)`);
    await optional(`CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(user_id, status)`);
    await optional(`CREATE INDEX IF NOT EXISTS idx_posts_unpublish ON posts(user_id, unpublish_at)`);
    // Drafts may share a working title; only published posts need a unique URL.
    await optional(`DROP INDEX IF EXISTS idx_posts_user_slug`);
    await optional(`CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_published_slug ON posts(user_id, slug) WHERE status = 'published'`);

    await optional(`
        CREATE TABLE IF NOT EXISTS activity (
            id         SERIAL PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            kind       TEXT NOT NULL,
            message    TEXT NOT NULL,
            post_id    TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
    await optional(`CREATE INDEX IF NOT EXISTS idx_activity_user ON activity(user_id, created_at DESC)`);

    await optional(`
        CREATE TABLE IF NOT EXISTS settings_audit (
            id         SERIAL PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            section    TEXT NOT NULL,
            summary    TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);

    const tables = [
        "users",
        "sessions",
        "invites",
        "publish_settings",
        "api_settings",
        "api_keys",
        "mcp_servers",
        "linked_applications",
        "posts",
        "activity",
        "settings_audit",
    ];

    // Tables created above may have been created by the owner connection (when
    // this role does not own them), so re-apply the API role's privileges now —
    // otherwise reads succeed but writes fail with 42501 on the new tables.
    await syncGrants();

    // Supabase exposes the public schema over PostgREST with the anon key, so
    // every workspace table must deny anon/authenticated access: all reads and
    // writes go through this API on its own connection, never from the browser.
    //
    // Two independent layers, because the API role does not always own the
    // tables (Supabase's SQL editor creates them as postgres):
    //   1. If this role owns a table, lock it down with row level security.
    //   2. Regardless of ownership, revoke the PostgREST roles' privileges — that
    //      is what actually protects the data, and it works from any role that
    //      granted those privileges.
    const owned = await sql`
        SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
          AND c.relname = ANY(${tables}::text[])
          AND pg_has_role(current_user, c.relowner, 'USAGE')`;

    for (const { relname } of owned) {
        try {
            await sql.unsafe(`ALTER TABLE "${relname}" ENABLE ROW LEVEL SECURITY`);
        } catch (error) {
            if (error.code !== "42501") throw error;
            // Ownership can be revoked between the check and the ALTER; layer 2
            // still applies, so this is not fatal.
            console.warn(`[schema] not the owner of ${relname}; relying on revoked PostgREST privileges`);
        }
    }

    // Defence in depth: even if RLS were relaxed by a later migration, the
    // PostgREST roles must not hold table privileges in the first place.
    await sql.unsafe(`
        DO $$
        DECLARE role_name TEXT;
        BEGIN
            FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                    BEGIN
                        EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', role_name);
                        EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
                    EXCEPTION WHEN insufficient_privilege THEN
                        RAISE WARNING 'could not revoke table privileges from %', role_name;
                    END;
                    BEGIN
                        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', role_name);
                    EXCEPTION WHEN insufficient_privilege THEN
                        RAISE WARNING 'could not change default privileges for %', role_name;
                    END;
                END IF;
            END LOOP;
        END $$`);
}

/**
 * Grants the API role its table/sequence privileges, running as the owner when
 * this role is not one. Silent no-op without an owner connection, because the
 * role then owns the tables and already has everything it needs.
 */
async function syncGrants() {
    const owner = await connectAsOwner();
    if (!owner) return;
    const [{ current_user: role }] = await owner`SELECT current_user`;
    if (!role) return;
    // Identifiers come from the catalogue, not from a request.
    const ident = `"${String(role).replace(/"/g, '""')}"`;
    for (const statement of [
        `GRANT USAGE, CREATE ON SCHEMA public TO ${ident}`,
        `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${ident}`,
        `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${ident}`,
        `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${ident}`,
        `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${ident}`,
    ]) {
        try {
            await owner.unsafe(statement);
        } catch (error) {
            console.warn("[schema] grant skipped:", statement.slice(0, 60), error.message);
        }
    }
}

/**
 * Tables the current role can neither read through nor write to: row level
 * security is on, the role does not bypass it, and it does not own the table.
 * Reads then look empty and writes fail with 42501 — the failure mode that is
 * easiest to misdiagnose as "database unreachable".
 */
export async function rlsBlockedTables() {
    const rows = await sql`
        SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
          AND c.relrowsecurity
          AND NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user)
          AND NOT pg_has_role(current_user, c.relowner, 'USAGE')
        ORDER BY c.relname`;
    return rows.map((row) => row.relname);
}

/**
 * Columns the API reads that the live database may not have yet.
 *
 * A missing column is not a connection problem, but it *looks* like one: every
 * query selecting it fails with 42703, the error handler classifies that as a
 * database failure, and the browser shows "Database unavailable". This list lets
 * the health check say which column is missing instead. It has to be maintained
 * by hand, so it only covers columns added by hand as well — the ones most likely
 * to be skipped when a deployment runs ahead of its migrations.
 */
const REQUIRED_COLUMNS = [
    { table: "linked_applications", column: "settings", migration: "20261130003000_linked_app_settings.sql" },
];

/** Required columns that the live database does not have. */
export async function missingColumns() {
    try {
        const rows = await sql`
            SELECT table_name, column_name
            FROM information_schema.columns
            WHERE table_schema = 'public'`;
        const present = new Set(rows.map((row) => `${row.table_name}.${row.column_name}`));
        return REQUIRED_COLUMNS.filter((item) => !present.has(`${item.table}.${item.column}`));
    } catch {
        // The health check already reports an unreachable database; this is a
        // second opinion, so a failure here must not turn into a third error.
        return [];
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
