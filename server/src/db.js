import postgres from "postgres";

/**
 * Supabase Postgres connection.
 *
 * You can supply a full connection string:
 *   DATABASE_URL=postgresql://user:password@host:6543/postgres
 *
 * Or let the app compose one from parts (handy because Vercel cannot read a
 * Supabase secret to build the string for you):
 *   SUPABASE_DB_USER      e.g. blogflow_app.<project-ref>
 *   SUPABASE_DB_PASSWORD  the role's password
 *   SUPABASE_DB_HOST      e.g. aws-1-<region>.pooler.supabase.com
 *   SUPABASE_DB_PORT      defaults to 6543 (transaction pooler)
 *
 * The composed URL is percent-encoded, so passwords containing / + = etc. work.
 */
export const SUPABASE_DEFAULTS = {
    host: "aws-1-ap-south-1.pooler.supabase.com",
    port: 6543,
    database: "postgres",
};

/** True when the app has enough configuration to reach a real database. */
export const isDatabaseConfigured = (env = process.env) =>
    Boolean(env.DATABASE_URL || env.SUPABASE_DB_URL || (env.SUPABASE_DB_USER && env.SUPABASE_DB_PASSWORD));

/** Which setting is missing, for an operator-facing error message. */
export function missingDatabaseSetting(env = process.env) {
    if (env.DATABASE_URL || env.SUPABASE_DB_URL) return null;
    if (!env.SUPABASE_DB_USER) return "SUPABASE_DB_USER";
    if (!env.SUPABASE_DB_PASSWORD) return "SUPABASE_DB_PASSWORD";
    return null;
}

export function resolveConnectionString(env = process.env) {
    const explicit = env.DATABASE_URL || env.SUPABASE_DB_URL;
    if (explicit) return explicit.trim();

    const user = (env.SUPABASE_DB_USER || "").trim();
    const password = env.SUPABASE_DB_PASSWORD ?? "";
    if (user && password) {
        const host = (env.SUPABASE_DB_HOST || SUPABASE_DEFAULTS.host).trim();
        const port = String(env.SUPABASE_DB_PORT || SUPABASE_DEFAULTS.port);
        const database = (env.SUPABASE_DB_NAME || SUPABASE_DEFAULTS.database).trim();
        return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
    }

    // Unconfigured. Locally this is the developer socket/loopback default; in a
    // deployment it must fail loudly instead of looking like a dead database.
    return env.VERCEL || env.NODE_ENV === "production"
        ? ""
        : "postgres://postgres:postgres@127.0.0.1:5432/postgres";
}

const connectionString = resolveConnectionString();

const missingSetting = missingDatabaseSetting();

// Local/dev Postgres (socket or loopback) does not use TLS; Supabase always does.
const isLocal = /127\.0\.0\.1|localhost|host=\/|\/tmp\//.test(connectionString);

// The transaction pooler (port 6543) cannot use prepared statements.
const isPooler = /pooler\.supabase\.com/.test(connectionString) && /:6543(\/|$)/.test(connectionString);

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

/**
 * Error raised when the connection settings are absent. `postgres()` would
 * otherwise treat "" as a unix socket path and fail with a confusing ENOENT.
 */
export class DatabaseConfigError extends Error {
    constructor(setting) {
        super("Database is not configured.");
        this.name = "DatabaseConfigError";
        this.status = 503;
        this.code = "DB_NOT_CONFIGURED";
        this.extra = {
            hint: setting
                ? `${setting} is not set on this deployment. Supabase → Project Settings → Database → Connection string (transaction pooler) gives you the user, password and host; add them in Vercel → Settings → Environment Variables, then redeploy.`
                : "No database connection settings were found. Set DATABASE_URL (or SUPABASE_DB_USER + SUPABASE_DB_PASSWORD + SUPABASE_DB_HOST) in Vercel → Settings → Environment Variables, then redeploy.",
        };
    }
}

/**
 * The query function. When nothing is configured it throws `DatabaseConfigError`
 * on every call, so the API answers with a precise 503 instead of a socket error.
 */
const unconfigured = () => {
    throw new DatabaseConfigError(missingSetting);
};

export const sql = connectionString
    ? postgres(connectionString, {
          prepare: isLocal && !isPooler,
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
      })
    : Object.assign(unconfigured, { unsafe: unconfigured, end: async () => {} });

export const nowIso = () => new Date().toISOString();
