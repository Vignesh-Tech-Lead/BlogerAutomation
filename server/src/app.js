import express from "express";
import cookieParser from "cookie-parser";

import { attachUser, authRouter } from "./routes-auth.js";
import { api } from "./routes-api.js";
import { ensureSchemaOnce } from "./schema.js";
import { ensureBootstrapAdmin } from "./provision.js";
import { normalizeEmail } from "./provision.js";

/**
 * The whole HTTP app. Imported by both the local dev server (index.js) and the
 * Vercel serverless function (../api/index.js), so behaviour is identical.
 *
 * This is a production application: it ships with an empty database. No demo
 * workspace, no sample posts, no shared credentials — the only account that can
 * exist is one the operator provisions or a real person creates.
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
        const [{ users }] = await sql`SELECT COUNT(*)::int AS users FROM users`;
        const [{ admins }] = await sql`SELECT COUNT(*)::int AS admins FROM users WHERE role = 'admin'`;
        res.json({
            ok: true,
            service: "blogflow-api",
            database: "supabase-postgres",
            environment: process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
            users,
            admins,
            latencyMs: Date.now() - started,
            time: new Date().toISOString(),
        });
    } catch (error) {
        // A friendly, explicit response while DATABASE_URL is unset or wrong.
        res.status(503).json({
            ok: false,
            service: "blogflow-api",
            error: "Database unavailable.",
            hint: "Set DATABASE_URL to your Supabase Postgres connection string (Project Settings → Database → Connection string → Transaction pooler), then redeploy.",
            detail: error.code || error.message,
        });
    }
});

app.use("/api/auth", authRouter);
app.use("/api", api);

app.use((req, res) => res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` }));

const isDbError = (error) =>
    Boolean(error.code) &&
    ["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "28P01", "3D000", "0A000", "XX000", "57P01"].includes(String(error.code));

// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
    const status = error.status || (isDbError(error) ? 503 : 500);
    if (status >= 500) console.error(error);
    if (isDbError(error)) {
        return res.status(503).json({
            ok: false,
            error: "Database unavailable.",
            hint: "Check DATABASE_URL on Vercel: Project Settings → Database → Connection string → Transaction pooler, then redeploy.",
            detail: error.code,
        });
    }
    res.status(status).json({ error: error.message || "Something went wrong.", ...(error.extra || {}) });
});

let booted = null;
/**
 * One-time production bootstrap per process: schema, then the optional operator
 * admin account. Safe to call on every request — the promise is shared.
 */
export function ensureBootstrapped() {
    if (!booted) {
        booted = (async () => {
            await ensureSchemaOnce();
            return ensureBootstrapAdmin();
        })().catch((error) => {
            booted = null;
            throw error;
        });
    }
    return booted;
}

/** Small helper used by the admin routes to resolve the operator email. */
export const operatorEmail = () => normalizeEmail(process.env.BOOTSTRAP_ADMIN_EMAIL);
