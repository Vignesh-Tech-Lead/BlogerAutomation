#!/usr/bin/env node
/**
 * Creates (or upgrades) the BlogFlow schema in the configured Supabase database.
 *
 *   DATABASE_URL="postgres://..." npm run db:migrate
 *
 * The API also runs this automatically on first request, so this is only needed
 * when you want to prepare the database ahead of a deploy. No rows are created:
 * this application ships empty — no demo workspace, no sample posts.
 */
import { sql } from "../server/src/db.js";
import { ensureSchema } from "../server/src/schema.js";
import { supabaseConfig } from "../server/src/supabase-auth.js";

const TABLES = [
    "users",
    "sessions",
    "invites",
    "api_settings",
    "api_keys",
    "mcp_servers",
    "linked_applications",
    "posts",
    "activity",
    "settings_audit",
];

try {
    await ensureSchema();
    const [{ tables }] = await sql`
        SELECT COUNT(*)::int AS tables FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = ANY(${TABLES})`;
    const [{ users }] = await sql`SELECT COUNT(*)::int AS users FROM users`;
    const auth = supabaseConfig();
    console.log(`✓ schema ready (${tables}/${TABLES.length} tables) · ${users} workspace member(s)`);
    console.log(
        `  auth: supabase ${auth.configured ? "configured" : "NOT configured"} · invites ${auth.canInvite ? "enabled" : "disabled"}`,
    );
} catch (error) {
    console.error("✗ migration failed:", error.message);
    process.exitCode = 1;
} finally {
    await sql.end({ timeout: 5 });
}
