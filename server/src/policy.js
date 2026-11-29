import { sql, nowIso } from "./db.js";
import { addDays } from "./security.js";

const DAY = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ *
 *  Password policy
 * ------------------------------------------------------------------ */

/**
 * Applied to a brand new account. Production default: 12 characters with every
 * character class, rotating every 90 days. Admins can strengthen this from
 * Settings → Administration, and each user can tune their own row.
 */
export const DEFAULT_POLICY = {
    min_length: 12,
    require_upper: 1,
    require_lower: 1,
    require_number: 1,
    require_symbol: 1,
    expiry_days: 90,
};

const POLICY_COLUMNS =
    "min_length, require_upper, require_lower, require_number, require_symbol, expiry_days";

/** Policy for one signed-in user. */
export async function getPasswordPolicy(userId) {
    const rows = await sql`SELECT * FROM password_policy WHERE user_id = ${userId} LIMIT 1`;
    if (!rows.length) return { ...DEFAULT_POLICY, password_changed_at: nowIso() };
    return rows[0];
}

/**
 * Workspace-wide policy applied to every new signup, including the anonymous
 * "does this password pass?" preview on the login page.
 */
export async function getRegistrationPolicy() {
    const rows = await sql`SELECT * FROM registration_policy WHERE id = 1 LIMIT 1`;
    return rows.length ? rows[0] : { ...DEFAULT_POLICY, updated_at: nowIso() };
}

const POLICY_COLUMN_LIST = ["min_length", "require_upper", "require_lower", "require_number", "require_symbol", "expiry_days"];

const pickPolicy = (row) =>
    POLICY_COLUMN_LIST.reduce((acc, key) => ({ ...acc, [key]: row[key] }), {});

/** Server-side fail-fast for user input outside the allowed ranges. */
export function assertUserId(userId) {
    if (!Number.isInteger(Number(userId))) throw httpError(401, "Sign in to continue.");
    return Number(userId);
}

const SYMBOL_RE = /[^A-Za-z0-9]/;

/**
 * Single source of truth for password validation. Used on account creation,
 * password change, the policy editor and the login page preview — the browser
 * never decides whether a password is acceptable.
 */
export function validatePassword(password, policy = DEFAULT_POLICY) {
    const rules = [
        {
            key: "length",
            label: `At least ${policy.min_length} characters`,
            met: password.length >= policy.min_length,
            enabled: true,
        },
        {
            key: "upper",
            label: "One uppercase letter",
            met: /[A-Z]/.test(password),
            enabled: Boolean(policy.require_upper),
        },
        {
            key: "lower",
            label: "One lowercase letter",
            met: /[a-z]/.test(password),
            enabled: Boolean(policy.require_lower),
        },
        {
            key: "number",
            label: "One number",
            met: /[0-9]/.test(password),
            enabled: Boolean(policy.require_number),
        },
        {
            key: "symbol",
            label: "One symbol",
            met: SYMBOL_RE.test(password),
            enabled: Boolean(policy.require_symbol),
        },
    ];

    const active = rules.filter((rule) => rule.enabled);
    const failures = active.filter((rule) => !rule.met);
    const checks = rules.map(({ key, label, met, enabled }) => ({ key, label, met, enabled }));

    return {
        valid: failures.length === 0 && password.length > 0,
        checks,
        failures: failures.map((rule) => rule.label),
    };
}

export function policySummary(policy) {
    const bits = [`min ${policy.min_length} chars`];
    if (policy.require_upper) bits.push("uppercase");
    if (policy.require_lower) bits.push("lowercase");
    if (policy.require_number) bits.push("number");
    if (policy.require_symbol) bits.push("symbol");
    return bits.join(" · ");
}

export function normalizePolicyInput(input) {
    const minLength = Number(input.min_length);
    if (!Number.isInteger(minLength) || minLength < 8 || minLength > 64) {
        throw httpError(400, "Minimum length must be a whole number between 8 and 64.");
    }
    const expiryDays = Number(input.expiry_days);
    if (!Number.isInteger(expiryDays) || expiryDays < 0 || expiryDays > 730) {
        throw httpError(400, "Password expiry must be between 0 and 730 days (0 = never expires).");
    }
    const normalized = {
        min_length: minLength,
        require_upper: input.require_upper ? 1 : 0,
        require_lower: input.require_lower ? 1 : 0,
        require_number: input.require_number ? 1 : 0,
        require_symbol: input.require_symbol ? 1 : 0,
        expiry_days: expiryDays,
    };
    const enabledCount = ["require_upper", "require_lower", "require_number", "require_symbol"].filter((key) => normalized[key]).length;
    if (enabledCount === 0 && minLength < 14) {
        throw httpError(400, "Without character rules the minimum length must be at least 14 characters.");
    }
    return normalized;
}

/* ------------------------------------------------------------------ *
 *  Recycle policy (core of the product)
 * ------------------------------------------------------------------ *
 *  The user chooses a recycle period in days (1 – 365). The day a post is
 *  published we stamp  unpublish_at = published_at + recycle period.
 *  On that day the scheduler moves the post from "published" to "recycled":
 *  it is removed from the public platform, kept in My Blogs so it can be
 *  restored, edited or republished (which starts a brand new period).
 * ------------------------------------------------------------------ */

export const DEFAULT_API_SETTINGS = {
    recycle_period_days: 30,
    auto_recycle_enabled: 1,
    grace_period_days: 3,
};

export async function getApiSettings(userId) {
    const rows = await sql`SELECT * FROM api_settings WHERE user_id = ${userId} LIMIT 1`;
    return rows.length ? rows[0] : { ...DEFAULT_API_SETTINGS, updated_at: nowIso() };
}

export function normalizeApiSettings(input) {
    const recycleDays = Number(input.recycle_period_days);
    if (!Number.isInteger(recycleDays) || recycleDays < 1 || recycleDays > 365) {
        throw httpError(400, "Recycle period must be a whole number of days between 1 and 365.");
    }
    const graceDays = Number(input.grace_period_days ?? 0);
    if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 30) {
        throw httpError(400, "Grace period must be between 0 and 30 days.");
    }
    return {
        recycle_period_days: recycleDays,
        auto_recycle_enabled: input.auto_recycle_enabled ? 1 : 0,
        grace_period_days: graceDays,
    };
}

/** The date a freshly published post leaves the platform. */
export function computeUnpublishAt(publishedAt, recyclePeriodDays) {
    return addDays(publishedAt, recyclePeriodDays).toISOString();
}

/**
 * Whole days remaining before a post leaves the platform: 30 today means it is
 * removed in 30 days. Every endpoint and page uses this one calculation.
 */
export function daysLeftUntil(unpublishAt, now = Date.now()) {
    if (!unpublishAt) return null;
    const due = new Date(unpublishAt).getTime();
    if (Number.isNaN(due)) return null;
    return Math.max(0, Math.ceil((due - now) / DAY));
}

/**
 * Re-stamps every live post when the recycle period changes, so a new period
 * applies to content that is already published.
 */
export async function restampUnpublishDates(userId, recyclePeriodDays) {
    const rows = await sql`
        SELECT id, published_at FROM posts
        WHERE user_id = ${userId} AND status = 'published' AND published_at IS NOT NULL`;
    for (const row of rows) {
        await sql`UPDATE posts SET unpublish_at = ${computeUnpublishAt(row.published_at, recyclePeriodDays)} WHERE id = ${row.id}`;
    }
    return rows.length;
}

/**
 * The scheduler. Runs on every dashboard read plus from the cron endpoint.
 * Published posts whose recycle date has passed are removed from the platform
 * (status = recycled). A workspace with auto-recycle switched off keeps them,
 * but the sweep still reports what is overdue.
 */
export async function runRecycleSweep(userId) {
    const settings = await getApiSettings(userId);
    const now = Date.now();
    const nowIsoValue = nowIso();
    const recycled = [];

    const live = await sql`
        SELECT * FROM posts
        WHERE user_id = ${userId} AND status = 'published' AND unpublish_at IS NOT NULL`;

    for (const post of live) {
        const due = new Date(post.unpublish_at).getTime();
        if (settings.auto_recycle_enabled && now >= due) {
            await sql`
                UPDATE posts
                SET status = 'recycled', recycled_at = ${nowIsoValue}, sync_platforms = ''
                WHERE id = ${post.id}`;
            await logActivity(
                userId,
                "recycled",
                `"${post.title}" reached its ${settings.recycle_period_days}-day recycle period and was removed from your platform.`,
                post.id,
                nowIsoValue,
            );
            recycled.push({ id: post.id, title: post.title });
        }
    }

    const upcoming = (await sql`
        SELECT * FROM posts
        WHERE user_id = ${userId} AND status = 'published' AND unpublish_at IS NOT NULL`)
        .map((post) => ({ ...post, days_left: daysLeftUntil(post.unpublish_at, now) }))
        .filter((post) => post.days_left !== null && post.days_left <= 7)
        .sort((a, b) => a.days_left - b.days_left);

    return { recycled, upcoming };
}

/** Re-adds any published post whose recycle date was never stamped. */
export async function backfillRecycleDates(userId) {
    const settings = await getApiSettings(userId);
    const rows = await sql`
        SELECT id, published_at FROM posts
        WHERE user_id = ${userId} AND status = 'published'
          AND published_at IS NOT NULL AND unpublish_at IS NULL`;
    for (const row of rows) {
        await sql`UPDATE posts SET unpublish_at = ${computeUnpublishAt(row.published_at, settings.recycle_period_days)} WHERE id = ${row.id}`;
    }
    return rows.length;
}

/* ------------------------------------------------------------------ *
 *  API key lifecycle (API Recycle Period)
 * ------------------------------------------------------------------ */

export function annotateKey(key, settings) {
    const expires = new Date(key.expires_at).getTime();
    const daysLeft = Math.ceil((expires - Date.now()) / DAY);
    let state = "active";
    if (key.revoked_at) state = "revoked";
    else if (daysLeft <= 0) state = "expired";
    else if (daysLeft <= Math.max(1, Math.round(settings.recycle_period_days * 0.2))) state = "rotating";
    return { ...key, secret_hash: undefined, days_left: daysLeft, state };
}

export async function sweepApiKeys(userId, settings) {
    const rows = await sql`SELECT * FROM api_keys WHERE user_id = ${userId} ORDER BY created_at DESC`;
    return rows.map((key) => annotateKey(key, settings));
}

/* ------------------------------------------------------------------ *
 *  Small helpers
 * ------------------------------------------------------------------ */

export function httpError(status, message, extra = {}) {
    const error = new Error(message);
    error.status = status;
    error.extra = extra;
    return error;
}

export async function logActivity(userId, kind, message, postId = null, createdAt = nowIso()) {
    await sql`
        INSERT INTO activity (user_id, kind, message, post_id, created_at)
        VALUES (${userId}, ${kind}, ${message}, ${postId}, ${createdAt})`;
}

export async function logSettingsAudit(userId, section, summary) {
    await sql`
        INSERT INTO settings_audit (user_id, section, summary, created_at)
        VALUES (${userId}, ${section}, ${summary}, ${nowIso()})`;
}

export { POLICY_COLUMNS, DAY };
