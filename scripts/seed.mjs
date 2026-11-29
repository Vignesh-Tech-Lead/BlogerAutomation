#!/usr/bin/env node
/**
 * Seeds the demo workspace (idempotent).
 *
 *   DATABASE_URL="postgres://..." npm run db:seed
 */
import { sql } from "../server/src/db.js";
import { ensureSchemaOnce } from "../server/src/schema.js";
import { seed, DEMO_EMAIL, DEMO_PASSWORD } from "../server/src/seed.js";

try {
    await ensureSchemaOnce();
    const result = await seed();
    console.log(result.created ? "✓ demo workspace seeded" : "• demo workspace already exists");
    console.log(`  login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
} catch (error) {
    console.error("✗ seed failed:", error.message);
    process.exitCode = 1;
} finally {
    await sql.end({ timeout: 5 });
}
