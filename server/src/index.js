import { app, ensureSeed } from "./app.js";
import { sql } from "./db.js";
import { getApiSettings, runRecycleSweep } from "./policy.js";

const PORT = Number(process.env.PORT || 4000);

/**
 * Recycle scheduler: every minute the platform checks every workspace for posts
 * that have reached their recycle period and removes them from the platform.
 * (On Vercel this is replaced by /api/cron/recycle — see vercel.json.)
 */
async function sweepAll() {
    const users = await sql`SELECT id FROM users`;
    for (const { id } of users) {
        const settings = await getApiSettings(id);
        if (!settings.auto_recycle_enabled) continue;
        const result = await runRecycleSweep(id);
        if (result.recycled.length) {
            console.log(`[recycler] user ${id}: removed ${result.recycled.length} post(s) past their recycle period`);
        }
    }
}

async function boot() {
    try {
        await ensureSeed();
        await sweepAll();
    } catch (error) {
        console.error("[boot] database not ready:", error.message);
    }

    // Vite dev server proxies /api here, so the SPA needs no rewrite in dev.
    app.listen(PORT, "0.0.0.0", () => {
        console.log(`BlogFlow API listening on http://0.0.0.0:${PORT}`);
    });

    const timer = setInterval(() => {
        sweepAll().catch((error) => console.error("[recycler]", error.message));
    }, 60_000);
    timer.unref?.();
}

boot();
