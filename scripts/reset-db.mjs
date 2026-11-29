#!/usr/bin/env node
/**
 * Drops and recreates the BlogFlow tables, then clears the demo user so the
 * next `db:seed` (or first API request) rebuilds the demo workspace.
 *
 *   DATABASE_URL="postgres://..." npm run db:reset
 */
import { sql } from "../server/src/db.js";
import { ensureSchema } from "../server/src/schema.js";

const TABLES = [
    "settings_audit",
    "activity",
    "posts",
    "linked_applications",
    "mcp_servers",
    "api_keys",
    "api_settings",
    "password_policy",
    "sessions",
    "users",
];

try {
    for (const table of TABLES) {
        await sql.unsafe(`DROP TABLE IF EXISTS ${table} CASCADE`);
    }
    await ensureSchema();
    console.log("✓ database reset — demo workspace will be re-seeded on next start");
} catch (error) {
    console.error("✗ reset failed:", error.message);
    process.exitCode = 1;
} finally {
    await sql.end({ timeout: 5 });
}
