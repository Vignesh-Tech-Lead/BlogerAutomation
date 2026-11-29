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
 * The workspace tables have row level security enabled so PostgREST cannot read
 * them with the anon key. That leaves the API role two ways to see data: own the
 * tables, or hold BYPASSRLS. A freshly created role does neither and silently
 * reads zero rows, so run supabase/migrations/*_app_role_rls.sql before pointing
 * a new role at the database — it grants the table privileges and sets BYPASSRLS.
 *
 * The composed URL is percent-encoded, so passwords containing / + = etc. work.
 */
export const SUPABASE_DEFAULTS = {
    host: "aws-1-ap-south-1.pooler.supabase.com",
    port: 6543,
    database: "postgres",
};

/**
 * Supabase moved projects between pooler hostnames: older projects use
 * `aws-0-<region>.pooler.supabase.com`, newer ones `aws-1-…`. Both names resolve
 * and serve *only* the tenants they host, so pointing at the wrong one fails as
 * "tenant/user not found". When the configured host is one of these, the other
 * number is a candidate fallback.
 */
export function alternatePoolerHost(host) {
    // "aws-<n>-<region>.pooler.supabase.com" → same region, the other <n>.
    const parts = String(host || "").toLowerCase().split(".");
    if (parts.length !== 4) return null;
    if (parts[1] !== "pooler" || parts[2] !== "supabase" || parts[3] !== "com") return null;
    const label = parts[0];
    if (!label.startsWith("aws-")) return null;
    const remainder = label.slice(4); // "1-ap-south-1"
    const dash = remainder.indexOf("-");
    if (dash < 1) return null;
    const index = Number(remainder.slice(0, dash));
    if (!Number.isInteger(index)) return null;
    const region = remainder.slice(dash); // "-ap-south-1"
    const other = index === 1 ? 0 : 1;
    return `aws-${other}${region}.pooler.supabase.com`;
}

/** Describes the connection for logs — host/port/database, never the password. */
export function describeConnection(connectionString) {
    // A socket connection ("...?host=/path") is not a valid URL, so describe it
    // from the parts instead of letting the parser throw.
    const socket = /[?&]host=(?:%2F|\/)[^&]*/i.test(connectionString || "");
    try {
        const url = new URL(connectionString);
        return {
            host: url.hostname || "unix socket",
            port: url.port || (socket ? "socket" : "5432"),
            database: decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres",
            user: decodeURIComponent(url.username),
            ...(socket ? { socket: true } : {}),
        };
    } catch {
        if (!socket) return null;
        const rest = connectionString.replace(/^[a-z]+:\/\//i, "");
        const [credentials, tail = ""] = rest.split("@");
        const user = decodeURIComponent(credentials.split(":")[0] || "");
        const database = (tail.split("?")[0] || "").replace(/^\//, "") || "postgres";
        return { host: "unix socket", port: "socket", database, user, socket: true };
    }
}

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

/** The user part includes the project ref when the pooler requires it. */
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

/**
 * TLS mode. `require` (the default for hosted Postgres) encrypts without
 * verifying the chain; set SUPABASE_DB_SSL=verify-full for strict verification.
 */
const sslMode = isLocal ? false : (process.env.SUPABASE_DB_SSL || "require").trim() || "require";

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

/** Options for every client. `postgres()` reads them once, when a client is built. */
export const clientOptions = {
    prepare: isLocal && !isPooler,
    ssl: sslMode,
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
};

/** Build a client for any connection string with the same options. */
export const createClient = (target) => postgres(target, clientOptions);

/**
 * The pooler answers "tenant \u2026 not found" when it does not host this
 * project — usually the other `aws-N` hostname generation. A failed password
 * is different: the credentials are wrong, and another host will not fix that.
 */
export const isWrongTenant = (error) => {
    const text = `${error?.message || ""} ${error?.detail || ""}`.toLowerCase();
    return text.includes("tenant") || text.includes("no such user");
};

/**
 * The active query function. Starts as the configured client; `connectDatabase()`
 * may replace it with a fallback once at start-up.
 */
export let sql = connectionString
    ? createClient(connectionString)
    : Object.assign(unconfigured, { unsafe: unconfigured, end: async () => {} });

/** True once a client has answered a real query. */
export let databaseReady = false;

// Remains the configured string unless a fallback host is proven to work.
let activeTarget = connectionString;
const primary = describeConnection(connectionString);

/**
 * Connects for real, once per process. If the configured pooler hostname is the
 * wrong generation for this project, tries the alternative `aws-N` host and
 * keeps it if it answers. Any other failure is thrown with the real code so the
 * API can report it.
 */
export async function connectDatabase() {
    if (!sql || databaseReady || !primary) return { ready: Boolean(databaseReady), connection: activeConnection() };

    try {
        await sql`SELECT 1`;
        databaseReady = true;
        return { ready: true, connection: primary };
    } catch (error) {
        const fallbackHost = alternatePoolerHost(primary.host);
        if (!isWrongTenant(error) || !fallbackHost) {
            error.database = primary;
            throw error;
        }

        const fallbackUrl = new URL(connectionString);
        fallbackUrl.hostname = fallbackHost;
        const fallback = describeConnection(fallbackUrl.toString());
        try {
            const client = createClient(fallbackUrl.toString());
            await client`SELECT 1`;
            sql = client;
            activeTarget = fallbackUrl.toString();
            databaseReady = true;
            console.warn(`[db] ${primary.host} did not serve this project; using ${fallbackHost}`);
            return { ready: true, connection: fallback, fallbackUsed: true };
        } catch (fallbackError) {
            fallbackError.database = primary;
            throw error;
        }
    }
}

/**
 * Opens a client as the project's privileged Postgres user, which owns the
 * workspace tables. The schema bootstrap uses it only for the few statements that
 * require table ownership (adding a column on an install that predates it).
 *
 * Enabled by SUPABASE_DB_OWNER_PASSWORD (the database password from
 * Supabase → Database → Connection string). A pooler username carries the project
 * ref, so that part is kept. Returns null when unavailable — callers then degrade
 * to a warning instead of failing the request.
 */
let ownerClient;
export async function connectAsOwner() {
    if (ownerClient !== undefined) return ownerClient;
    ownerClient = null;

    const password = process.env.SUPABASE_DB_OWNER_PASSWORD;
    if (!password || !connectionString) return null;

    try {
        // Swap the credentials in place, so this works for both a pooler URL and
        // a unix-socket URL ("postgres:///db?host=/tmp"), which new URL() rejects.
        const current = describeConnection(activeTarget);
        const suffix = current?.user?.includes(".") ? current.user.slice(current.user.indexOf(".")) : "";
        const schemeEnd = activeTarget.indexOf("://");
        if (schemeEnd < 0) return null;
        const head = activeTarget.slice(0, schemeEnd + 3);
        const tail = activeTarget.slice(schemeEnd + 3);
        const slash = tail.indexOf("/");
        const authority = slash === -1 ? tail : tail.slice(0, slash);
        const rest = slash === -1 ? "" : tail.slice(slash);
        const at = authority.lastIndexOf("@");
        const hostPart = at === -1 ? authority : authority.slice(at + 1);
        const ownerUrl = `${head}postgres${suffix}:${encodeURIComponent(password)}@${hostPart}${rest}`;

        const client = createClient(ownerUrl);
        await client`SELECT 1`;
        ownerClient = client;
        return ownerClient;
    } catch (error) {
        console.warn("[db] owner connection unavailable:", error.message);
        return null;
    }
}

/** Which connection the API is actually using, after any fallback (for /api/health). */
export const activeConnection = () => describeConnection(activeTarget);

export const nowIso = () => new Date().toISOString();
