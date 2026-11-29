import { sql } from "../../server/src/db.js";
import { ensureSchemaOnce } from "../../server/src/schema.js";
import { getApiSettings, runRecycleSweep } from "../../server/src/policy.js";
import { runScheduledPublishes } from "../../server/src/publishing.js";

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
            // Scheduled posts go out on their own date regardless of the recycle
            // setting; recycling is a separate rule.
            const scheduled = await runScheduledPublishes(id);
            const settings = await getApiSettings(id);
            const sweep = settings.auto_recycle_enabled ? await runRecycleSweep(id) : { recycled: [] };
            if (sweep.recycled.length || scheduled.published.length) {
                results.push({ userId: id, recycled: sweep.recycled, scheduled: scheduled.published });
            }
        }
        res.json({ ok: true, at: new Date().toISOString(), workspacesProcessed: users.length, results });
    } catch (error) {
        console.error("[cron/recycle]", error);
        res.status(500).json({ ok: false, error: error.message });
    }
}
