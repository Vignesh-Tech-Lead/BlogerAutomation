import express from "express";
import cookieParser from "cookie-parser";

import { attachUser, authRouter } from "./routes-auth.js";
import { api } from "./routes-api.js";
import { ensureSchemaOnce } from "./schema.js";
import { seed } from "./seed.js";

/**
 * The whole HTTP app. Imported by both the local dev server (index.js) and the
 * Vercel serverless function (../api/index.js), so behaviour is identical.
 */
export const app = express();

app.disable("x-powered-by");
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

app.get("/api/health", async (_req, res, next) => {
    try {
        const [{ users }] = await (await import("./db.js")).sql`SELECT COUNT(*)::int AS users FROM users`;
        res.json({ ok: true, service: "blogflow-api", users, time: new Date().toISOString() });
    } catch (error) {
        next(error);
    }
});

app.use("/api/auth", authRouter);
app.use("/api", api);

app.use((req, res) => res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` }));

// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: error.message || "Something went wrong.", ...(error.extra || {}) });
});

let seeded = null;
/**
 * Creates the demo workspace once per process. On Vercel this runs on the first
 * request that warms the function; in dev it runs at boot.
 */
export function ensureSeed() {
    if (!seeded) {
        seeded = seed().catch((error) => {
            seeded = null;
            console.error("[seed] failed", error);
            throw error;
        });
    }
    return seeded;
}
