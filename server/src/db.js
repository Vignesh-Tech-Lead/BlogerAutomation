import postgres from "postgres";

/**
 * Supabase Postgres connection pool.
 *
 * Uses the Supabase connection string (Project Settings → Database → Connection
 * string → "Transaction pooler" for serverless). Locally you can point
 * DATABASE_URL at any Postgres instance, including `docker run postgres`.
 */
const connectionString =
    process.env.DATABASE_URL ||
    process.env.SUPABASE_DB_URL ||
    "postgres://postgres:postgres@127.0.0.1:5432/postgres";

// Local/dev Postgres (socket or loopback) does not use TLS; Supabase always does.
const isLocal = /127\.0\.0\.1|localhost|host=\/|\/tmp\//.test(connectionString);

/**
 * Postgres hands back `Date` objects for timestamp columns. The API contract
 * (and the React client) expects ISO-8601 strings everywhere, so parse both
 * timestamp OIDs straight into ISO strings.
 */
export const toIso = (value) => {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    let text = String(value).trim().replace(" ", "T");
    // Postgres may emit a hours-only offset ("+00"); normalise it to "+00:00".
    text = text.replace(/([+-]\d{2})$/, "$1:00");
    const hasZone = /[zZ]$|[+-]\d{2}:\d{2}$/.test(text);
    const date = new Date(hasZone ? text : `${text}Z`);
    return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
};

const isoType = (oid) => ({
    to: oid,
    from: [oid],
    serialize: (value) => String(value),
    parse: toIso,
});

export const sql = postgres(connectionString, {
    // Supabase's transaction pooler (port 6543) cannot use prepared statements.
    prepare: isLocal,
    ssl: isLocal ? false : "require",
    max: Number(process.env.PG_POOL_MAX || 4),
    idle_timeout: 20,
    connect_timeout: 15,
    transform: { undefined: null },
    // `CREATE TABLE IF NOT EXISTS` emits a NOTICE per existing object; keep logs clean.
    onnotice: () => {},
    types: {
        timestamptz: isoType(1184),
        timestamp: isoType(1114),
        date: isoType(1082),
    },
});

export const nowIso = () => new Date().toISOString();
