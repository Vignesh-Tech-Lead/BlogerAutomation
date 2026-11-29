import express from "express";
import cookieParser from "cookie-parser";

import { attachUser, authRouter } from "./routes-auth.js";
import { api } from "./routes-api.js";
import { ensureSchemaOnce } from "./schema.js";
import { activeConnection, connectDatabase, missingDatabaseSetting } from "./db.js";
import { rlsBlockedTables } from "./schema.js";
import { supabaseConfig } from "./supabase-auth.js";

/**
 * The whole HTTP app. Imported by both the local dev server (index.js) and the
 * Vercel serverless function (../api/index.js), so behaviour is identical.
 *
 * This is a production application: it ships with an empty database. No demo
 * workspace, no sample posts, no self-service sign-up. Accounts live in Supabase
 * Auth and are created only by an invite sent from Supabase.
 */
export const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(attachUser);

// Every API request waits for the (idempotent) schema bootstrap, so a fresh
// Supabase database becomes usable on first hit without a manual migration run.
app.use(async (_req, _res, next) => {
    try {
        await ensureSchemaOnce();
        next();
    } catch (error) {
        next(error);
    }
});

app.get("/api/health", async (_req, res) => {
    const started = Date.now();
    try {
        const { sql } = await import("./db.js");
        const joined = await connectDatabase();
        const blocked = await rlsBlockedTables();
        if (blocked.length) {
            // Row level security is on and this role is neither the owner nor
            // BYPASSRLS: every read returns nothing and every write fails.
            return res.status(503).json({
                ok: false,
                error: "Database unavailable.",
                hint: `The API's database role is blocked by row level security on: ${blocked.join(", ")}. Grant it BYPASSRLS or table ownership (supabase/migrations/*_app_role_rls.sql), then redeploy.`,
                detail: "RLS_BLOCKED",
                tables: blocked,
                connection: joined.connection,
            });
        }
        const [{ users }] = await sql`SELECT COUNT(*)::int AS users FROM users`;
        const auth = supabaseConfig();
        res.json({
            ok: true,
            service: "blogflow-api",
            database: "supabase-postgres",
            connection: { ...joined.connection, fallbackUsed: Boolean(joined.fallbackUsed) },
            auth: { provider: "supabase", configured: auth.configured, invites: auth.canInvite },
            environment: process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
            users,
            latencyMs: Date.now() - started,
            time: new Date().toISOString(),
        });
    } catch (error) {
        // Be explicit: "not configured" and "cannot connect" are different
        // problems and need different fixes.
        const connection = error.database || activeConnection();
        res.status(503).json({
            ok: false,
            service: "blogflow-api",
            error: error.code === "DB_NOT_CONFIGURED" ? "Database is not configured." : "Database unavailable.",
            ...(error.extra || {
                hint: "The API could not open a session to Supabase Postgres. The cause is in `reason`; compare `connection` with Supabase → Project Settings → Database → Connection string.",
            }),
            detail: error.code || error.name || "UNKNOWN",
            reason: error.message,
            ...(connection ? { connection } : {}),
            ...(error.code === "DB_NOT_CONFIGURED" ? { missing: missingDatabaseSetting() } : {}),
        });
    }
});

app.use("/api/auth", authRouter);
app.use("/api", api);

app.use((req, res) => res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` }));

const DB_ERROR_CODES = [
    "DB_NOT_CONFIGURED",
    "ECONNREFUSED",
    "ENOTFOUND",
    "ETIMEDOUT",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "28P01", // invalid_password
    "28000", // invalid_authorization_specification
    "3D000", // invalid_catalog_name (database does not exist)
    "0A000", // feature_not_supported (e.g. prepared statements on the pooler)
    "XX000", // internal_error
    "57P01", // admin_shutdown
    "42501", // insufficient_privilege (role does not own the table)
    "42P01", // undefined_table (schema not provisioned)
    "42703", // undefined_column (schema out of date)
    // Node/undici network failures (wrong host, firewall, paused project).
    "CONNECT_TIMEOUT",
    "CONNECTION_CLOSED",
    "CONNECTION_ENDED",
    "CONNECTION_DESTROYED",
    "CONNECT_THROTTLED",
    "SSL_NOT_SUPPORTED",
    "ENOTFOUND",
    "EAI_AGAIN",
    "ECONNRESET",
    "EPIPE",
];
const isDbError = (error) => Boolean(error.code) && DB_ERROR_CODES.includes(String(error.code));

// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
    const status = error.status || (isDbError(error) ? 503 : 500);
    if (status >= 500) console.error(error);
    if (error.code === "DB_NOT_CONFIGURED") {
        console.error("[db] not configured:", missingDatabaseSetting() || "no DATABASE_URL and no SUPABASE_DB_*");
        return res.status(503).json({
            ok: false,
            error: error.message,
            ...(error.extra || {}),
            detail: error.code,
            missing: missingDatabaseSetting(),
        });
    }
    if (isDbError(error)) {
        console.error("[db]", error.code, error.message);
        const connection = error.database || activeConnection();
        return res.status(503).json({
            ok: false,
            error: "Database unavailable.",
            hint: "The API could not open a session to Supabase Postgres. The cause is in `reason`; compare `connection` with Supabase → Project Settings → Database → Connection string.",
            detail: error.code || error.name || "UNKNOWN",
            reason: error.message,
            ...(connection ? { connection } : {}),
        });
    }
    res.status(status).json({ error: error.message || "Something went wrong.", ...(error.extra || {}) });
});

let booted = null;
/**
 * One-time bootstrap per process: create/upgrade the schema. Safe to call on
 * every request — the promise is shared. There is no account provisioning here:
 * people exist only if Supabase invited them.
 */
export function ensureBootstrapped() {
    if (!booted) {
        booted = (async () => {
            // Open the connection once, so a wrong pooler host can fall back
            // before any schema work runs.
            await connectDatabase();
            await ensureSchemaOnce();
        })().catch((error) => {
            booted = null;
            throw error;
        });
    }
    return booted;
}
