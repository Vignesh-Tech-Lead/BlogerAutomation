import { sql, nowIso } from "./db.js";
import { hashPassword } from "./security.js";
import {
    DEFAULT_API_SETTINGS,
    getRegistrationPolicy,
    logActivity,
    normalizePolicyInput,
    validatePassword,
} from "./policy.js";

/**
 * Account provisioning shared by signup, admin creation and the operator
 * bootstrap script. There is no seed data anywhere in this application: a
 * workspace only ever contains what its owner created.
 */

export const ROLES = ["admin", "user"];

export const normalizeEmail = (value) => String(value || "").trim().toLowerCase();

export async function userCount() {
    const [{ total }] = await sql`SELECT COUNT(*)::int AS total FROM users`;
    return total;
}

/**
 * Creates a user with the given policy, recycle defaults and role.
 * Throws an http-style error when the input is unusable.
 */
export async function createUser({
    name,
    email,
    password,
    role = "user",
    policy,
    recycle = DEFAULT_API_SETTINGS,
    enforcePolicy = true,
}) {
    const cleanName = String(name || "").trim();
    const cleanEmail = normalizeEmail(email);

    if (cleanName.length < 2) throw httpError(400, "Please enter your full name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw httpError(400, "Please enter a valid email address.");
    if (!ROLES.includes(role)) throw httpError(400, "Unknown role.");

    const effectivePolicy = policy ?? pickPolicy(await getRegistrationPolicy());
    if (enforcePolicy) {
        const { valid, failures } = validatePassword(String(password || ""), effectivePolicy);
        if (!valid) {
            throw httpError(400, `Password does not meet the policy: ${failures.join(", ")}.`, { failures });
        }
    }

    const existing = await sql`SELECT id FROM users WHERE email = ${cleanEmail} LIMIT 1`;
    if (existing.length) throw httpError(409, "An account with this email already exists.");

    const now = nowIso();
    const [user] = await sql`
        INSERT INTO users (name, email, password_hash, role, created_at, password_changed_at)
        VALUES (${cleanName}, ${cleanEmail}, ${hashPassword(password)}, ${role}, ${now}, ${now})
        RETURNING *`;

    await sql`
        INSERT INTO password_policy (user_id, min_length, require_upper, require_lower, require_number, require_symbol, expiry_days, password_changed_at)
        VALUES (${user.id}, ${effectivePolicy.min_length}, ${effectivePolicy.require_upper}, ${effectivePolicy.require_lower},
                ${effectivePolicy.require_number}, ${effectivePolicy.require_symbol}, ${effectivePolicy.expiry_days}, ${now})`;

    await sql`
        INSERT INTO api_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at)
        VALUES (${user.id}, ${recycle.recycle_period_days}, ${recycle.auto_recycle_enabled}, ${recycle.grace_period_days}, ${now})`;

    await logActivity(
        user.id,
        "account",
        `Workspace created with a ${effectivePolicy.min_length}-character password policy and a ${recycle.recycle_period_days}-day recycle period.`,
        null,
        now,
    );

    return user;
}

/** Copy the workspace policy into a shape the policy engine understands. */
export function pickPolicy(row) {
    const normalized = normalizePolicyInput({
        min_length: row.min_length,
        require_upper: row.require_upper,
        require_lower: row.require_lower,
        require_number: row.require_number,
        require_symbol: row.require_symbol,
        expiry_days: row.expiry_days,
    });
    return normalized;
}

export function httpError(status, message, extra = {}) {
    const error = new Error(message);
    error.status = status;
    error.extra = extra;
    return error;
}

/**
 * Operator bootstrap, run once at boot and idempotently.
 *
 *  1. BOOTSTRAP_ADMIN_EMAIL + BOOTSTRAP_ADMIN_PASSWORD → provisions that admin
 *     account if the user does not exist yet (the password is never stored in
 *     plain text and never logged).
 *  2. Empty database, no operator credentials → the first account to sign up is
 *     promoted to admin, so the workspace always has exactly one owner.
 */
export async function ensureBootstrapAdmin() {
    const email = normalizeEmail(process.env.BOOTSTRAP_ADMIN_EMAIL);
    const password = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || "");
    const name = String(process.env.BOOTSTRAP_ADMIN_NAME || "Workspace owner").trim();

    if (email && password) {
        const rows = await sql`SELECT id, role FROM users WHERE email = ${email} LIMIT 1`;
        if (rows.length) {
            if (rows[0].role !== "admin") {
                await sql`UPDATE users SET role = 'admin' WHERE id = ${rows[0].id}`;
                console.log(`[bootstrap] promoted existing account ${email} to admin`);
            }
            return { created: false, promoted: rows[0].role !== "admin", email };
        }

        const policy = pickPolicy(await getRegistrationPolicy());
        const { valid, failures } = validatePassword(password, policy);
        if (!valid) {
            console.error(`[bootstrap] BOOTSTRAP_ADMIN_PASSWORD does not meet the password policy: ${failures.join(", ")}`);
            return { created: false, error: "weak-password" };
        }

        await createUser({ name, email, password, role: "admin", policy });
        console.log(`[bootstrap] created admin account ${email}`);
        return { created: true, email };
    }

    const [{ total }] = await sql`SELECT COUNT(*)::int AS total FROM users`;
    if (total === 0) {
        return { created: false, awaitingFirstSignup: true };
    }
    return { created: false };
}

/** Promotes the very first account to admin (registration path). */
export async function claimFirstAdmin(userId) {
    const [{ admins }] = await sql`SELECT COUNT(*)::int AS admins FROM users WHERE role = 'admin'`;
    if (admins > 0) return false;
    await sql`UPDATE users SET role = 'admin' WHERE id = ${userId}`;
    await logActivity(userId, "account", "This account was promoted to workspace admin because the workspace had no owner.");
    return true;
}
