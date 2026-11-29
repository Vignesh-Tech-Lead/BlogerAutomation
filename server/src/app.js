import express from "express";
import cookieParser from "cookie-parser";

import { attachUser, authRouter } from "./routes-auth.js";
import { handleRpc, publicBaseUrl, sendRpc } from "./mcp.js";
import { oauthRouter, userForAccessToken, wellKnown, wellKnownAuthServer } from "./oauth.js";
import { api } from "./routes-api.js";
import { ensureSchemaOnce } from "./schema.js";
import { activeConnection, connectDatabase, missingDatabaseSetting } from "./db.js";
import { missingColumns, rlsBlockedTables } from "./schema.js";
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
// OAuth's token endpoint and the consent form are form-encoded; nothing else is.
app.use(express.urlencoded({ extended: false, limit: "256kb" }));
app.use(cookieParser());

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

// Who is calling. Public routes that must not require it (OAuth registration and
// discovery) are declared before anything that needs a session, or run before
// this middleware themselves, so this only ever annotates the request.
app.use(attachUser);

app.get("/api/health", async (_req, res) => {
    const started = Date.now();
    try {
        const { sql } = await import("./db.js");
        const joined = await connectDatabase();
        const blocked = await rlsBlockedTables();
        // A deployment that runs ahead of its migrations is a configuration
        // problem, not an outage — say so, because the app's own error handler
        // reports a missing column as "Database unavailable".
        const drift = await missingColumns();
        if (drift.length) {
            return res.status(503).json({
                ok: false,
                error: "Database is missing a column this deployment needs.",
                hint: `Apply the migration(s) for: ${drift.map((item) => `${item.table}.${item.column}`).join(", ")}. The API connects as a role that does not own the tables, so the automatic ADD COLUMN in the schema bootstrap cannot run without SUPABASE_DB_OWNER_PASSWORD.`,
                detail: "SCHEMA_DRIFT",
                missing_columns: drift,
                connection: joined.connection,
            });
        }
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

// OAuth service + MCP endpoint. Mounted before the workspace API because they
// have their own authentication (bearer tokens) and their own public metadata.
app.get("/.well-known/oauth-protected-resource", wellKnown);
app.get("/.well-known/oauth-protected-resource/api/mcp", wellKnown);
app.get("/.well-known/oauth-authorization-server", wellKnownAuthServer);
app.get("/.well-known/mcp-configuration", wellKnownAuthServer);
app.use("/api/oauth", oauthRouter);
/** The OAuth access token, if the client sent one. */
const bearerToken = (req) => {
    const header = req.get("authorization") || "";
    return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
};

app.all("/api/mcp", async (req, res, next) => {
    try {
        const baseUrl = publicBaseUrl(req);
        // Discovery is unauthenticated: a client probes before it has a token.
        if (req.method === "GET" && !bearerToken(req)) {
            return res.json({
                mcp: `${baseUrl}/api/mcp`,
                transport: "streamable-http",
                protocolVersion: "2025-06-18",
                authentication: { type: "oauth", protected_resource_metadata: `${baseUrl}/.well-known/oauth-protected-resource` },
            });
        }

        // A signed-in browser session counts too, but only for POST (a browser
        // fetch of /api/mcp would otherwise turn a cookie into an MCP session).
        let user = req.method === "POST" ? req.user : null;
        if (!user) {
            const token = bearerToken(req);
            user = token ? await userForAccessToken(token) : null;
        }
        if (!user) {
            // RFC 9728: the 401 names the metadata so the client can start OAuth.
            res.setHeader("WWW-Authenticate", `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`);
            return res.status(401).json({ error: "unauthorized", message: "Sign in and authorise this client to use the MCP endpoint." });
        }

        // Streamable HTTP has three verbs. This endpoint has no server-initiated
        // stream, so GET is answered 405 (as the spec requires) and DELETE, which
        // ends a session, is a no-op here because the transport is stateless.
        if (req.method === "GET") {
            res.setHeader("Allow", "POST, DELETE");
            return res.status(405).json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "This endpoint accepts POST only." } });
        }
        if (req.method === "DELETE") return res.status(204).end();

        // A client that accepts both may be answered either way; JSON is the more
        // robust choice, so SSE is only used for a client that can take nothing else.
        const accept = String(req.get("accept") || "");
        const wantsSse = accept.includes("text/event-stream") && !accept.includes("application/json");
        const body = req.body;

        // A notification (no id) still gets 202, per the transport spec.
        if (Array.isArray(body)) {
            const replies = [];
            for (const message of body) {
                const reply = await handleRpc(message, user.id, baseUrl);
                if (reply) replies.push(reply);
            }
            return sendRpc(res, replies.length ? replies : null, { sse: wantsSse });
        }
        if (!body || typeof body !== "object") {
            return res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
        }
        if (body.id === undefined && body.method) {
            await handleRpc(body, user.id, baseUrl);
            return res.status(202).end();
        }
        return sendRpc(res, await handleRpc(body, user.id, baseUrl), { sse: wantsSse });
    } catch (error) {
        next(error);
    }
});

// The workspace API (everything else under /api). Last, so it cannot shadow the
// OAuth and MCP routes above; its own router applies requireAuth.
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
    if (String(error.code) === "42703") {
        // undefined_column. Nothing is wrong with the connection: this deployment
        // selects a column the database does not have yet. Saying "database
        // unavailable" here sent developers to check credentials and host names.
        console.error("[db] schema drift:", error.message);
        return res.status(503).json({
            ok: false,
            error: "Database is missing a column this deployment needs.",
            hint: "A column selected by the API does not exist in the database. Apply the pending migration in supabase/migrations, then reload. The automatic bootstrap cannot add it unless SUPABASE_DB_OWNER_PASSWORD is set, because the API's role does not own the tables.",
            detail: "SCHEMA_DRIFT",
            reason: error.message,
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
