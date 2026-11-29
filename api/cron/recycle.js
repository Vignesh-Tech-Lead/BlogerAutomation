import { sql } from "../../server/src/db.js";
import { ensureSchemaOnce } from "../../server/src/schema.js";
import { getApiSettings, runRecycleSweep } from "../../server/src/policy.js";

/**
 * Scheduled recycle sweep, invoked by Vercel Cron (see vercel.json).
 *
 * Serverless functions cannot keep a 60-second interval alive, so the same
 * sweep that runs on every dashboard read also runs here on a schedule.
 * Vercel sends `Authorization: Bearer $CRON_SECRET` when that env var is set.
 */
export default async function handler(req, res) {
    const secret = process.env.CRON_SECRET;
    if (secret && req.headers.authorization !== `Bearer ${secret}`) {
        return res.status(401).json({ error: "Unauthorized" });
    }

    try {
        await ensureSchemaOnce();
        const users = await sql`SELECT id FROM users`;
        const results = [];
        for (const { id } of users) {
            const settings = await getApiSettings(id);
            if (!settings.auto_recycle_enabled) continue;
            const sweep = await runRecycleSweep(id);
            if (sweep.recycled.length) {
                results.push({ userId: id, recycled: sweep.recycled });
            }
        }
        res.json({ ok: true, at: new Date().toISOString(), workspacesProcessed: users.length, recycled: results });
    } catch (error) {
        console.error("[cron/recycle]", error);
        res.status(500).json({ ok: false, error: error.message });
    }
}
