#!/usr/bin/env node
/**
 * Provisions an admin account in an empty or existing workspace.
 *
 *   ADMIN_EMAIL=you@company.com ADMIN_PASSWORD='…' ADMIN_NAME='Your Name' npm run admin:create
 *
 * The password is validated against the workspace policy and stored as a scrypt
 * hash. Nothing else is created — no posts, no demo data.
 */
import { sql } from "../server/src/db.js";
import { ensureSchema } from "../server/src/schema.js";
import { createUser, normalizeEmail } from "../server/src/provision.js";
import { getRegistrationPolicy, validatePassword } from "../server/src/policy.js";

const email = normalizeEmail(process.env.ADMIN_EMAIL);
const password = String(process.env.ADMIN_PASSWORD || "");
const name = String(process.env.ADMIN_NAME || "Workspace owner").trim();

if (!email || !password) {
    console.error("usage: ADMIN_EMAIL=… ADMIN_PASSWORD=… ADMIN_NAME=… npm run admin:create");
    process.exit(1);
}

try {
    await ensureSchema();
    const policy = await getRegistrationPolicy();
    const { valid, failures } = validatePassword(password, policy);
    if (!valid) {
        console.error(`✗ password does not meet the workspace policy: ${failures.join(", ")}`);
        process.exit(1);
    }

    const existing = await sql`SELECT id, role FROM users WHERE email = ${email} LIMIT 1`;
    if (existing.length) {
        if (existing[0].role !== "admin") {
            await sql`UPDATE users SET role = 'admin' WHERE id = ${existing[0].id}`;
            console.log(`✓ promoted existing account ${email} to admin`);
        } else {
            console.log(`• ${email} is already an admin`);
        }
    } else {
        await createUser({ name, email, password, role: "admin", policy });
        console.log(`✓ admin account created: ${email}`);
    }
} catch (error) {
    console.error("✗ failed:", error.message);
    process.exitCode = 1;
} finally {
    await sql.end({ timeout: 5 });
}
