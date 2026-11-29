#!/usr/bin/env node
/**
 * DESTRUCTIVE. Drops every BlogFlow table and recreates the empty schema.
 * Workspace profiles, posts, keys and settings are deleted. Supabase Auth users
 * are **not** touched — they live in Supabase, not in this schema.
 *
 *   DATABASE_URL="postgres://..." npm run db:reset
 *
 * Requires CONFIRM_RESET=yes so it cannot run by accident in production.
 */
import { sql } from "../server/src/db.js";
import { ensureSchema } from "../server/src/schema.js";

if (process.env.CONFIRM_RESET !== "yes") {
    console.error("✗ refusing to drop data. Re-run with CONFIRM_RESET=yes npm run db:reset");
    process.exit(1);
}

const TABLES = [
    "settings_audit",
    "activity",
    "posts",
    "linked_applications",
    "mcp_servers",
    "api_keys",
    "api_settings",
    "invites",
    "sessions",
    "users",
];

try {
    for (const table of TABLES) {
        await sql.unsafe(`DROP TABLE IF EXISTS ${table} CASCADE`);
    }
    await ensureSchema();
    console.log("✓ database reset — schema recreated with zero rows");
} catch (error) {
    console.error("✗ reset failed:", error.message);
    process.exitCode = 1;
} finally {
    await sql.end({ timeout: 5 });
}
