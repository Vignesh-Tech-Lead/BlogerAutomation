#!/usr/bin/env node
/**
 * Test helper: push a post's published_at into the past so that its recycle
 * date (unpublish_at) is already behind us, letting the smoke test prove the
 * sweep removes it.
 *
 *   node scripts/backdate-post.mjs <postId> [daysOverdue]
 */
import { sql } from "../server/src/db.js";

const id = process.argv[2];
const overdueDays = Number(process.argv[3] || 3);

if (!id) {
    console.error("usage: node scripts/backdate-post.mjs <postId> [daysOverdue]");
    process.exit(1);
}

try {
    const rows = await sql`
        UPDATE posts
        SET published_at = now() - make_interval(days => ${overdueDays + 5}),
            unpublish_at = now() - make_interval(days => ${overdueDays})
        WHERE id = ${id}
        RETURNING id, title`;
    console.log(rows[0] ? `  backdated ${rows[0].id}` : "  no such post");
} catch (error) {
    console.error("  backdate failed:", error.message);
    process.exitCode = 1;
} finally {
    await sql.end({ timeout: 5 });
}
