import { sql, nowIso } from "./db.js";
import { appApiForKey, unpublishArticle } from "./forem.js";
import { addDays } from "./security.js";

const DAY = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ *
 *  Recycle policy (applies to published applications only)
 * ------------------------------------------------------------------ *
 *  The period is a publishing rule, not an API rule: it governs how long a
 *  post stays live on an application it was published to. API keys keep a
 *  fixed rotation window of their own (API_KEY_ROTATION_DAYS).
 *
 *  The user chooses a recycle period in days (1 – 365). The day a post is
 *  published we stamp  unpublish_at = published_at + recycle period.
 *  On that day the scheduler moves the post from "published" to "recycled":
 *  it is removed from the public platform, kept in My Blogs so it can be
 *  restored, edited or republished (which starts a brand new period).
 * ------------------------------------------------------------------ */

/**
 * Rotation windows an API key can be given, deliberately independent of the
 * recycle period. The person chooses one when the key is created (or rotated):
 * a week, a month, three months, six months, a year — or never, which stores a
 * NULL expiry and leaves the key active until it is revoked by hand.
 *
 * A month is a calendar month (28–31 days depending on the date), not 30 days.
 */
export const API_KEY_ROTATION_CHOICES = [
    { id: "1w", label: "Every week", days: 7 },
    { id: "1m", label: "Every month", months: 1 },
    { id: "3m", label: "Every 3 months", months: 3 },
    { id: "6m", label: "Every 6 months", months: 6 },
    { id: "1y", label: "Every year", months: 12 },
    { id: "never", label: "Never", days: null },
];

/** Tags are stored comma-separated; every reader wants the list. */
export const parsePostTags = (value) =>
    Array.isArray(value)
        ? value.filter(Boolean)
        : String(value || "")
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean);

/** The window assumed when a workspace has not chosen one. */
export const API_KEY_ROTATION_DEFAULT = "1m";

export const rotationChoice = (id) => API_KEY_ROTATION_CHOICES.find((choice) => choice.id === id) ?? null;

/**
 * The first candidate that is a real choice, else the default. Used wherever a
 * window comes from outside (a request body, a stored row) so a stale or
 * hand-edited value can never turn into a crash or a key without a window.
 */
export const resolveRotation = (...candidates) => {
    for (const candidate of candidates) {
        if (rotationChoice(candidate)) return candidate;
    }
    return API_KEY_ROTATION_DEFAULT;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a key created now would next need rotating, or null for "never".
 * Calendar windows keep the day of the month, which is what a person expects
 * from "every 3 months"; JavaScript rolls 31 Feb over to 3 March for us.
 */
export function rotationExpiry(choiceId, from = new Date()) {
    const choice = rotationChoice(choiceId) ?? rotationChoice(API_KEY_ROTATION_DEFAULT);
    if (choice.days === null) return null;
    if (choice.days) return new Date(from.getTime() + choice.days * DAY_MS);
    const next = new Date(from.getTime());
    next.setMonth(next.getMonth() + choice.months);
    return next;
}

/** Whole days until `expires_at`; null means the key never expires. */
export const daysUntil = (expiresAt, now = Date.now()) =>
    expiresAt ? Math.ceil((new Date(expiresAt).getTime() - now) / DAY_MS) : null;

/** A short phrase for the activity log, e.g. "rotates every 3 months". */
export const rotationPhrase = (choiceId) => {
    const choice = rotationChoice(choiceId) ?? rotationChoice(API_KEY_ROTATION_DEFAULT);
    return choice.days === null ? "never rotates" : `rotates ${choice.label.toLowerCase()}`;
};

/** Defaults for the publishing policy (kept under the historical name). */
export const DEFAULT_PUBLISH_SETTINGS = {
    recycle_period_days: 30,
    auto_recycle_enabled: 1,
    grace_period_days: 3,
};


/**
 * The publishing policy: when a published post is recycled from its application.
 * Read from `publish_settings`, never from the API settings table.
 */
export async function getPublishSettings(userId) {
    const rows = await sql`SELECT * FROM publish_settings WHERE user_id = ${userId} LIMIT 1`;
    // A workspace without a saved policy gets the defaults; the legacy columns
    // are gone from api_settings, so they are never read here.
    return rows[0] ?? { user_id: userId, ...DEFAULT_PUBLISH_SETTINGS, updated_at: nowIso() };
}

export async function savePublishSettings(userId, settings) {
    const now = nowIso();
    await sql`
        INSERT INTO publish_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at)
        VALUES (${userId}, ${settings.recycle_period_days}, ${settings.auto_recycle_enabled}, ${settings.grace_period_days}, ${now})
        ON CONFLICT (user_id) DO UPDATE SET
            recycle_period_days  = EXCLUDED.recycle_period_days,
            auto_recycle_enabled = EXCLUDED.auto_recycle_enabled,
            grace_period_days    = EXCLUDED.grace_period_days,
            updated_at           = EXCLUDED.updated_at`;
    return { ...settings, user_id: userId, updated_at: now };
}

/**
 * API-side view: the key rotation window only.
 *
 * `rotation` is the choice new keys are created with; every key keeps its own
 * expiry, so changing this never moves a key that already exists.
 */
export async function getApiSettings(userId) {
    const rows = await sql`SELECT * FROM api_settings WHERE user_id = ${userId} LIMIT 1`;
    const rotation = rotationChoice(rows[0]?.key_rotation) ? rows[0].key_rotation : API_KEY_ROTATION_DEFAULT;
    return {
        user_id: userId,
        rotation,
        rotation_days: rotationChoice(rotation).days,
        choices: API_KEY_ROTATION_CHOICES,
        updated_at: rows[0]?.updated_at ?? nowIso(),
    };
}

/** Remember the window new keys should be created with. */
export async function saveApiRotation(userId, rotation) {
    const choice = rotationChoice(rotation);
    if (!choice) {
        throw httpError(400, "Choose a rotation period from the list.");
    }
    const now = nowIso();
    await sql`
        INSERT INTO api_settings (user_id, key_rotation, updated_at)
        VALUES (${userId}, ${choice.id}, ${now})
        ON CONFLICT (user_id) DO UPDATE SET key_rotation = EXCLUDED.key_rotation, updated_at = EXCLUDED.updated_at`;
    return getApiSettings(userId);
}

export function normalizePublishSettings(input) {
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
/**
 * Remove a post's automatically published articles from the applications that
 * hold them. Manual pushes are left alone: a person asked for those.
 */
async function removeRemoteArticles(userId, postId) {
    const records = await sql`
        SELECT p.id, p.app_name, p.remote_id, a.url, a.api, a.settings, a.api_key_encrypted
        FROM publish_records p
        JOIN linked_applications a ON a.id = p.app_id AND a.user_id = p.user_id
        WHERE p.user_id = ${userId} AND p.post_id = ${postId}
          AND p.ok = 1 AND p.sync_mode = 'auto' AND p.unpublished_at IS NULL`;
    const results = [];
    for (const record of records) {
        const { api, apiKey, settings } = appApiForKey(record);
        try {
            await unpublishArticle({ url: record.url, apiKey, api, settings, remoteId: record.remote_id });
            await sql`UPDATE publish_records SET unpublished_at = ${nowIso()} WHERE id = ${record.id}`;
            results.push({ app: record.app_name, ok: true });
        } catch (error) {
            results.push({
                app: record.app_name,
                ok: false,
                message: error instanceof Error ? error.message : "Could not remove the article.",
            });
        }
    }
    return results;
}

export async function runRecycleSweep(userId) {
    const settings = await getPublishSettings(userId);
    const now = Date.now();
    const nowIsoValue = nowIso();
    const recycled = [];

    const live = await sql`
        SELECT * FROM posts
        WHERE user_id = ${userId} AND status = 'published' AND unpublish_at IS NOT NULL`;

    for (const post of live) {
        const due = new Date(post.unpublish_at).getTime();
        if (settings.auto_recycle_enabled && now >= due) {
            // The article is live on the applications, so it has to come down there
            // as well — otherwise "recycled" would only be a local label.
            const remote = await removeRemoteArticles(userId, post.id);
            await sql`
                UPDATE posts
                SET status = 'recycled', recycled_at = ${nowIsoValue}, sync_platforms = ''
                WHERE id = ${post.id}`;
            const stillLive = remote.filter((result) => !result.ok);
            await logActivity(
                userId,
                stillLive.length ? "attention" : "recycled",
                `"${post.title}" reached its ${settings.recycle_period_days}-day recycle period and was removed` +
                    (remote.filter((r) => r.ok).length ? ` from ${remote.filter((r) => r.ok).map((r) => r.app).join(", ")}` : "") +
                    (stillLive.length ? `; could not remove it from ${stillLive.map((r) => r.app).join(", ")}` : "") +
                    ".",
                post.id,
                nowIsoValue,
            );
            recycled.push({
                id: post.id,
                title: post.title,
                removed_from: remote.filter((result) => result.ok).map((result) => result.app),
                failed: stillLive,
            });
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
    const settings = await getPublishSettings(userId);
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
    const daysLeft = daysUntil(key.expires_at);
    // "Rotating" starts in the last fifth of the key's own window; a key that
    // never expires is never due for rotation, only revocable.
    const windowDays = key.rotation_days ?? rotationChoice(key.rotation)?.days ?? null;
    const warning = windowDays ? Math.max(1, Math.round(windowDays * 0.2)) : null;
    let state = "active";
    if (key.revoked_at) state = "revoked";
    else if (daysLeft === null) state = "active";
    else if (daysLeft <= 0) state = "expired";
    else if (warning !== null && daysLeft <= warning) state = "rotating";
    // A key's stored window is the choice id it was issued with; anything
    // unrecognised (a row from before the choice existed) reads as the default.
    const storedRotation = rotationChoice(key.rotation) ? key.rotation : null;
    return {
        ...key,
        secret_hash: undefined,
        days_left: daysLeft,
        never_expires: daysLeft === null,
        rotation: storedRotation ?? (windowDays === null ? "never" : API_KEY_ROTATION_DEFAULT),
        state,
    };
}

export async function sweepApiKeys(userId, settings) {
    const rows = await sql`SELECT * FROM api_keys WHERE user_id = ${userId} ORDER BY created_at DESC`;
    return rows.map((key) => annotateKey(key, settings));
}

/* ------------------------------------------------------------------ *
 *  Small helpers
 * ------------------------------------------------------------------ */

export const httpError = (status, message, extra = {}) => {
    const error = new Error(message);
    error.status = status;
    error.extra = extra;
    return error;
};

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

export { DAY };
