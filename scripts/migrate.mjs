#!/usr/bin/env node
/**
 * Creates the BlogFlow schema in the configured Postgres / Supabase database.
 *
 *   DATABASE_URL="postgres://..." npm run db:migrate
 *
 * The API also runs this automatically on first request, so this is only needed
 * when you want to prepare the database ahead of a deploy.
 */
import { sql } from "../server/src/db.js";
import { ensureSchema } from "../server/src/schema.js";

try {
    await ensureSchema();
    const [{ tables }] = await sql`
        SELECT COUNT(*)::int AS tables FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name IN
            ('users','sessions','password_policy','api_settings','api_keys','mcp_servers','linked_applications','posts','activity','settings_audit')`;
    console.log(`✓ schema ready (${tables}/10 tables present)`);
} catch (error) {
    console.error("✗ migration failed:", error.message);
    process.exitCode = 1;
} finally {
    await sql.end({ timeout: 5 });
}
