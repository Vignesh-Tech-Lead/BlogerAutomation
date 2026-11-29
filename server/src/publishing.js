/**
 * Outbound publishing, shared by the HTTP routes and the MCP server.
 *
 * "Published" has to mean the article exists somewhere a reader can reach, so a
 * publish is not finished until every connected application that is set to
 * receive posts has answered. Each attempt is written to publish_records, and
 * `sync_platforms` is derived from those records so it only ever lists articles
 * that are actually live.
 */

import { sql, nowIso } from "./db.js";
import { appApiForKey, publishArticle, unpublishArticle, updateArticle } from "./forem.js";
import { computeUnpublishAt, getPublishSettings as getPublishSettingsFor, logActivity, parsePostTags } from "./policy.js";
import { newId } from "./security.js";

/**
 * The payload for one outbound publish.
 *
 * It is expressed in the article shape the protocols share (title, body, excerpt,
 * published) and each client maps it to its own API: Forem wraps it in
 * `{ article: … }`, Mataroa takes the fields directly.
 */
export const foremArticle = (post, { published = true } = {}) => {
    const tags = parsePostTags(post.tags).slice(0, 4);
    const body = {
        title: post.title,
        body_markdown: post.content || post.excerpt || post.title,
        published,
        // Series is what Forem calls a category; it is created on first use.
        ...(post.category && post.category !== "General" ? { series: post.category } : {}),
        ...(tags.length ? { tags: tags.join(", ") } : {}),
    };
    if (post.excerpt) body.description = post.excerpt.slice(0, 250);
    return body;
};

/** Mataroa identifies a post by its slug, so the slug is what a takedown sends. */
export const remoteIdFor = (created) => created?.remote_id ?? (created?.id == null ? "" : String(created.id));

/** Applications linked to this workspace. */
export const publishTargets = async (userId) =>
    sql`SELECT * FROM linked_applications WHERE user_id = ${userId}`;

async function recordPublish({ id, userId, postId, appId, appName, mode, ok, remoteId, remoteUrl, message }) {
    await sql`
        INSERT INTO publish_records (id, user_id, post_id, app_id, app_name, remote_id, remote_url, sync_mode, ok, message)
        VALUES (${id}, ${userId}, ${postId}, ${appId}, ${appName}, ${remoteId ?? null}, ${remoteUrl ?? null},
                ${mode}, ${ok}, ${message})`;
}

/**
 * Push one post to one application and record the outcome. Never throws for a
 * remote failure — the caller reports it — but a missing key is worth surfacing
 * per application.
 */
export async function pushToApplication({ userId, post, app, mode }) {
    const { api, apiKey, settings } = appApiForKey(app);
    const record = { id: newId("push"), userId, postId: post.id, appId: app.id, appName: app.name, mode };

    if (!apiKey) {
        const message = "No API key is stored for this application — add one and test it.";
        await recordPublish({ ...record, ok: 0, message });
        return { app_id: app.id, app: app.name, ok: false, message };
    }

    try {
        const created = await publishArticle({ url: app.url, apiKey, api, settings, article: foremArticle(post) });
        await recordPublish({
            ...record,
            ok: 1,
            remoteId: remoteIdFor(created),
            remoteUrl: created.remote_url,
            message: created.remote_url ? `Published to ${created.remote_url}` : "Published.",
        });
        return {
            app_id: app.id,
            app: app.name,
            ok: true,
            remote_id: remoteIdFor(created),
            url: created.remote_url,
            message: created.remote_url ? `Live at ${created.remote_url}` : "Published.",
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : "The application could not be reached.";
        await recordPublish({ ...record, ok: 0, message });
        return { app_id: app.id, app: app.name, ok: false, message };
    }
}

/** Where a post has actually been published, newest attempt per application. */
export const publishStatus = async (userId, postId) =>
    sql`
        SELECT DISTINCT ON (app_id) app_id, app_name, remote_id, remote_url, sync_mode, ok, message, created_at, unpublished_at
        FROM publish_records
        WHERE user_id = ${userId} AND post_id = ${postId}
        ORDER BY app_id, created_at DESC`;

/**
 * `sync_platforms` is the post's answer to "where is this live?" — recomputed
 * from the publish records instead of being set by hand in each route.
 */
export async function refreshSyncPlatforms(userId, postId) {
    const live = (await publishStatus(userId, postId)).filter((row) => row.ok && !row.unpublished_at);
    await sql`
        UPDATE posts SET sync_platforms = ${live.map((row) => row.app_name).join(",")}
        WHERE id = ${postId} AND user_id = ${userId}`;
    return live.map((row) => row.app_name);
}

/** Human sentence for the activity log, listing whatever went wrong. */
export const publishSummary = (results) => {
    if (!results.length) return "No application is set to receive posts automatically.";
    const live = results.filter((result) => result.ok);
    const failed = results.filter((result) => !result.ok);
    const parts = [];
    if (live.length) parts.push(`published to ${live.map((result) => result.app).join(", ")}`);
    if (failed.length) parts.push(`${failed.map((result) => `${result.app}: ${result.message}`).join("; ")}`);
    return parts.join(" — ");
};

/**
 * Push a post to every application that takes posts automatically, and hand back
 * a report whose `refreshSyncPlatforms()` settles `sync_platforms`.
 */
export async function publishPostToApplications(userId, post, mode = "auto") {
    const apps = (await publishTargets(userId)).filter((app) => Number(app.auto_publish) === 1);
    const results = [];
    // Sequential on purpose: a handful of applications, and a rate-limited API is
    // easier to reason about one request at a time.
    for (const app of apps) {
        results.push(await pushToApplication({ userId, post, app, mode }));
    }
    return {
        results,
        synced: results.filter((result) => result.ok).map((result) => result.app),
        failed: results.filter((result) => !result.ok).map(({ app, message }) => ({ app, message })),
        summary: publishSummary(results),
        refreshSyncPlatforms: () => refreshSyncPlatforms(userId, post.id),
    };
}

/**
 * Applications where this post is live right now, with the stored key — the
 * records an edit has to update, and a takedown has to close.
 */
export const liveCopies = async (userId, postId) =>
    sql`
        SELECT p.*, a.url, a.api, a.settings, a.api_key_encrypted
        FROM publish_records p
        JOIN linked_applications a ON a.id = p.app_id AND a.user_id = p.user_id
        WHERE p.user_id = ${userId} AND p.post_id = ${postId}
          AND p.ok = 1 AND p.unpublished_at IS NULL`;

/**
 * Push an edited body to the applications that already have the post.
 *
 * This is what makes the composer truthful after "Save changes" on a published
 * post: the copy Claude created can be reviewed, reworded and given images, and
 * the article that is already live on dev.to / Mataroa is updated in place
 * instead of drifting from what BlogFlow shows. A failure never blocks the save —
 * it is reported per application, and the old article simply stays as it was.
 */
export async function refreshLiveCopies({ userId, post }) {
    const records = await liveCopies(userId, post.id);
    const results = [];
    for (const record of records) {
        const { api, apiKey, settings } = appApiForKey(record);
        try {
            const created = await updateArticle({ url: record.url, apiKey, api, settings, remoteId: record.remote_id, article: foremArticle(post) });
            const message = "Updated on the application.";
            await sql`UPDATE publish_records SET message = ${message} WHERE id = ${record.id}`;
            results.push({ app: record.app_name, ok: true, url: record.remote_url });
        } catch (error) {
            const message = error instanceof Error ? error.message : "The application could not be updated.";
            await sql`UPDATE publish_records SET message = ${message} WHERE id = ${record.id}`;
            results.push({ app: record.app_name, ok: false, message });
        }
    }
    return {
        results,
        updated: results.filter((result) => result.ok).map((result) => result.app),
        failed: results.filter((result) => !result.ok).map(({ app, message }) => ({ app, message })),
    };
}

/** Take a post down from the applications that took it automatically. */
export async function unpublishFromTargets(userId, post) {
    const records = await sql`
        SELECT p.*, a.url, a.api, a.settings, a.api_key_encrypted, a.name AS live_name
        FROM publish_records p
        JOIN linked_applications a ON a.id = p.app_id AND a.user_id = p.user_id
        WHERE p.user_id = ${userId} AND p.post_id = ${post.id}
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

/* ------------------------------------------------------------------ *
 *  Scheduling
 * ------------------------------------------------------------------ *
 *  A scheduled post is a draft with a date. The sweep below is what turns it
 *  into a real publish when the date arrives: blogflow's own status flips to
 *  "published" and, if any application accepts posts automatically, the article
 *  goes out then too. Because both the sweep and the cron are best-effort, a
 *  missed minute is harmless — the next sweep picks the post up.
 * ------------------------------------------------------------------ */

/** What to do with a post whose scheduled time has arrived. */
export async function publishScheduledPost(userId, post) {
    const settings = await getPublishSettingsFor(userId);
    const now = nowIso();
    const unpublishAt = settings.auto_recycle_enabled ? computeUnpublishAt(now, settings.recycle_period_days) : null;

    const report = await publishPostToApplications(userId, post, "auto");
    await sql`
        UPDATE posts
        SET status = 'published', published_at = ${now}, unpublish_at = ${unpublishAt},
            recycled_at = NULL, scheduled_at = NULL, updated_at = ${now}
        WHERE id = ${post.id} AND user_id = ${userId}`;
    await report.refreshSyncPlatforms();
    await logActivity(
        userId,
        report.failed.length ? "attention" : "published",
        `Scheduled publish of “${post.title}” ran — ${report.summary}.` +
            (unpublishAt ? ` Recycle date ${new Date(unpublishAt).toLocaleDateString()}.` : ""),
        post.id,
    );
    return { post, report };
}

/**
 * Run every due scheduled post for one workspace. Returns the titles it
 * published so a request can report them, and is safe to call on every read.
 */
export async function runScheduledPublishes(userId) {
    const due = await sql`
        SELECT * FROM posts
        WHERE user_id = ${userId} AND status = 'scheduled'
          AND scheduled_at IS NOT NULL AND scheduled_at <= ${nowIso()}
        ORDER BY scheduled_at ASC`;
    const published = [];
    for (const post of due) {
        try {
            await publishScheduledPost(userId, post);
            published.push(post.title);
        } catch (error) {
            // A failing application must not stop the others; the post stays
            // scheduled and the next sweep retries it.
            await logActivity(userId, "attention", `Scheduled publish of “${post.title}” failed: ${error.message}`, post.id);
        }
    }
    return { published };
}
