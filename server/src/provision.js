import { sql, nowIso } from "./db.js";
import { DEFAULT_PUBLISH_SETTINGS, logActivity } from "./policy.js";
import { authError } from "./supabase-auth.js";

/**
 * Workspace provisioning.
 *
 * Supabase Auth owns accounts and passwords. This module only links a Supabase
 * user id to the app's workspace rows (recycle settings, activity). There are no
 * roles and no self-service sign-up: an account exists only because an invite
 * was sent from Supabase.
 */

export const normalizeEmail = (value) => String(value || "").trim().toLowerCase();

const nameFromUser = (authUser) =>
    String(
        authUser?.user_metadata?.full_name ||
            authUser?.user_metadata?.name ||
            authUser?.email?.split("@")[0] ||
            "Member",
    ).trim();

/**
 * Finds or creates the workspace row for a Supabase user, then makes sure its
 * default settings exist. Idempotent: safe to call on every sign-in.
 */
export async function linkWorkspace(authUser) {
    if (!authUser?.id) throw authError(401, "Sign-in failed.");
    const email = normalizeEmail(authUser.email);
    if (!email) throw authError(400, "This account has no email address.");

    const existing = await sql`SELECT * FROM users WHERE supabase_user_id = ${authUser.id} LIMIT 1`;
    if (existing.length) {
        // Keep the email in sync if it changed in Supabase.
        if (existing[0].email !== email) {
            await sql`UPDATE users SET email = ${email} WHERE id = ${existing[0].id}`;
            return { ...existing[0], email };
        }
        return existing[0];
    }

    // A workspace row may already exist for this email (created before Supabase
    // took over identity). Adopt it instead of creating a duplicate.
    const byEmail = await sql`SELECT * FROM users WHERE email = ${email} LIMIT 1`;
    if (byEmail.length) {
        await sql`UPDATE users SET supabase_user_id = ${authUser.id} WHERE id = ${byEmail[0].id}`;
        return { ...byEmail[0], supabase_user_id: authUser.id };
    }

    const now = nowIso();
    const [user] = await sql`
        INSERT INTO users (supabase_user_id, name, email, created_at, last_login_at)
        VALUES (${authUser.id}, ${nameFromUser(authUser)}, ${email}, ${now}, ${now})
        ON CONFLICT (supabase_user_id) DO UPDATE SET email = EXCLUDED.email
        RETURNING *`;

    await sql`
        INSERT INTO publish_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at)
        VALUES (${user.id}, ${DEFAULT_PUBLISH_SETTINGS.recycle_period_days}, ${DEFAULT_PUBLISH_SETTINGS.auto_recycle_enabled},
                ${DEFAULT_PUBLISH_SETTINGS.grace_period_days}, ${now})
        ON CONFLICT (user_id) DO NOTHING`;

    await logActivity(
        user.id,
        "account",
        `Workspace created with a ${DEFAULT_PUBLISH_SETTINGS.recycle_period_days}-day recycle period.`,
        null,
        now,
    );

    return user;
}

/** Refreshes the display name / last sign-in for a workspace user. */
export async function touchUser(userId, { name, at = nowIso() } = {}) {
    if (name) {
        await sql`UPDATE users SET name = ${name}, last_login_at = ${at} WHERE id = ${userId}`;
    } else {
        await sql`UPDATE users SET last_login_at = ${at} WHERE id = ${userId}`;
    }
}

/** Deletes a workspace's data (used when an invited person needs a clean slate). */
export async function deleteWorkspace(userId) {
    await sql`DELETE FROM users WHERE id = ${userId}`;
}
