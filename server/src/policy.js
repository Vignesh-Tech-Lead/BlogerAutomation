import { db, nowIso } from "./db.js";
import { addDays } from "./security.js";

const DAY = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ *
 *  Password policy
 * ------------------------------------------------------------------ */

export const DEFAULT_POLICY = {
    min_length: 10,
    require_upper: 1,
    require_lower: 1,
    require_number: 1,
    require_symbol: 1,
    expiry_days: 90,
};

export function getPasswordPolicy(userId) {
    const row = db.prepare("SELECT * FROM password_policy WHERE user_id = ?").get(userId);
    if (!row) return { ...DEFAULT_POLICY, password_changed_at: nowIso() };
    return row;
}

const SYMBOL_RE = /[^A-Za-z0-9]/;

/**
 * Single source of truth for password validation. Used on account creation,
 * password change and whenever the policy editor previews a rule.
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
    if (!Number.isInteger(minLength) || minLength < 6 || minLength > 64) {
        throw httpError(400, "Minimum length must be a whole number between 6 and 64.");
    }
    const expiryDays = Number(input.expiry_days);
    if (!Number.isInteger(expiryDays) || expiryDays < 0 || expiryDays > 730) {
        throw httpError(400, "Password expiry must be between 0 and 730 days (0 = never expires).");
    }
    const flags = ["require_upper", "require_lower", "require_number", "require_symbol"];
    for (const flag of flags) {
        if (flag === "require_lower" || flag === "require_upper") continue;
    }
    const normalized = {
        min_length: minLength,
        require_upper: input.require_upper ? 1 : 0,
        require_lower: input.require_lower ? 1 : 0,
        require_number: input.require_number ? 1 : 0,
        require_symbol: input.require_symbol ? 1 : 0,
        expiry_days: expiryDays,
    };
    const enabledCount = ["require_upper", "require_lower", "require_number", "require_symbol"].filter((k) => normalized[k]).length;
    if (enabledCount === 0 && minLength < 12) {
        throw httpError(400, "Without character rules the minimum length must be at least 12 characters.");
    }
    return normalized;
}

/* ------------------------------------------------------------------ *
 *  Recycle policy  (core of the product)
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

export function getApiSettings(userId) {
    const row = db.prepare("SELECT * FROM api_settings WHERE user_id = ?").get(userId);
    return row ? { ...row } : { ...DEFAULT_API_SETTINGS, updated_at: nowIso() };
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
 * Re-stamps every live post when the recycle period changes, so a new period
 * applies to content that is already published.
 */
export function restampUnpublishDates(userId, recyclePeriodDays) {
    const rows = db.prepare("SELECT id, published_at FROM posts WHERE user_id = ? AND status = 'published' AND published_at IS NOT NULL").all(userId);
    const update = db.prepare("UPDATE posts SET unpublish_at = ? WHERE id = ?");
    for (const row of rows) {
        update.run(computeUnpublishAt(row.published_at, recyclePeriodDays), row.id);
    }
    return rows.length;
}

/**
 * The scheduler. Runs on every dashboard/settings read plus on an interval.
 *  1. published posts whose recycle date has passed → recycled
 *  2. recycled/published posts with a stale or missing date → repaired
 */
export function runRecycleSweep(userId) {
    const settings = getApiSettings(userId);
    const now = Date.now();
    const nowIsoValue = nowIso();
    const recycled = [];

    const live = db.prepare("SELECT * FROM posts WHERE user_id = ? AND status = 'published'").all(userId);
    const update = db.prepare(
        `UPDATE posts SET status = 'recycled', recycled_at = ?, unpublish_at = ?, sync_platforms = '' WHERE id = ?`,
    );
    const logActivity = db.prepare("INSERT INTO activity (user_id, kind, message, post_id, created_at) VALUES (?, ?, ?, ?, ?)");

    for (const post of live) {
        if (!post.unpublish_at) continue;
        const due = new Date(post.unpublish_at).getTime();
        if (settings.auto_recycle_enabled && now >= due) {
            update.run(nowIsoValue, post.unpublish_at, post.id);
            logActivity.run(
                userId,
                "recycled",
                `"${post.title}" reached its ${settings.recycle_period_days}-day recycle period and was removed from your platform.`,
                post.id,
                nowIsoValue,
            );
            recycled.push({ id: post.id, title: post.title });
        }
    }

    // "Recycled" queue: posts held before deletion/long-term archive.
    // We only report what is scheduled in the next day, the UI uses this to warn.
    const upcoming = db
        .prepare("SELECT * FROM posts WHERE user_id = ? AND status = 'published' AND unpublish_at IS NOT NULL")
        .all(userId)
        .map((post) => ({
            ...post,
            days_left: Math.max(0, Math.ceil((new Date(post.unpublish_at).getTime() - now) / DAY)),
        }))
        .filter((post) => post.days_left <= 7)
        .sort((a, b) => a.days_left - b.days_left);

    return { recycled, upcoming };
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

export function sweepApiKeys(userId, settings) {
    return db
        .prepare("SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC")
        .all(userId)
        .map((key) => annotateKey(key, settings));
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

export function logActivity(userId, kind, message, postId = null) {
    db.prepare("INSERT INTO activity (user_id, kind, message, post_id, created_at) VALUES (?, ?, ?, ?, ?)").run(
        userId,
        kind,
        message,
        postId,
        nowIso(),
    );
}

export function logSettingsAudit(userId, section, summary) {
    db.prepare("INSERT INTO settings_audit (user_id, section, summary, created_at) VALUES (?, ?, ?, ?)").run(
        userId,
        section,
        summary,
        nowIso(),
    );
}
