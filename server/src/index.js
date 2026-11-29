import express from "express";
import cookieParser from "cookie-parser";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { db } from "./db.js";
import { attachUser, authRouter, seed } from "./routes-auth.js";
import { api } from "./routes-api.js";
import { getApiSettings, runRecycleSweep } from "./policy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 4000);

app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(attachUser);

app.get("/api/health", (_req, res) => {
    const users = db.prepare("SELECT COUNT(*) AS total FROM users").get().total;
    res.json({ ok: true, service: "blogflow-api", users, time: new Date().toISOString() });
});

app.use("/api/auth", authRouter);
app.use("/api", api);

// Serve the built SPA when it exists (production / preview mode)
const dist = path.join(__dirname, "..", "..", "web", "dist");
if (existsSync(dist)) {
    app.use(express.static(dist, { index: false }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((req, res) => res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` }));

// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: error.message || "Something went wrong.", ...(error.extra || {}) });
});

seed();

/**
 * Recycle scheduler: every minute the platform checks every workspace for posts
 * that have reached their recycle period and removes them from the platform.
 */
const sweepAll = () => {
    const users = db.prepare("SELECT id FROM users").all();
    for (const { id } of users) {
        const settings = getApiSettings(id);
        if (!settings.auto_recycle_enabled) continue;
        const result = runRecycleSweep(id);
        if (result.recycled.length) {
            console.log(`[recycler] user ${id}: removed ${result.recycled.length} post(s) past their recycle period`);
        }
    }
};
sweepAll();
const timer = setInterval(sweepAll, 60_000);
timer.unref?.();

app.listen(PORT, "0.0.0.0", () => {
    console.log(`BlogFlow API listening on http://0.0.0.0:${PORT}`);
});
