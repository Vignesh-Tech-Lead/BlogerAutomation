import express from "express";
import { sql, nowIso } from "./db.js";
import { createApiSecret, encryptCredential, newId, randomToken, sha256 } from "./security.js";
import { APPLICATION_LIBRARY, FOREM_ACCEPT, libraryEntry } from "./library.js";
import { appApiForKey, normaliseBaseUrl, testApplication, unpublishArticle } from "./forem.js";
import {
    IMAGE_BUCKET,
    isImageReference,
    MAX_INLINE_BYTES,
    MAX_UPLOAD_BYTES,
    decodeDataUrl,
    storageConfigured,
    storeImage,
} from "./images.js";
import {
    liveCopies,
    publishPostToApplications,
    publishScheduledPost,
    publishStatus,
    pushToApplication,
    refreshLiveCopies,
    refreshSyncPlatforms,
    runScheduledPublishes,
    unpublishFromTargets,
} from "./publishing.js";
import {
    API_KEY_ROTATION_CHOICES,
    annotateKey,
    backfillRecycleDates,
    computeUnpublishAt,
    daysLeftUntil,
    getApiSettings,
    getPublishSettings,
    httpError,
    logActivity,
    logSettingsAudit,
    normalizePublishSettings,
    restampUnpublishDates,
    resolveRotation,
    rotationChoice,
    rotationExpiry,
    rotationPhrase,
    runRecycleSweep,
    saveApiRotation,
    savePublishSettings,
    sweepApiKeys,
} from "./policy.js";
import { asyncRoute, requireAuth, publicUser } from "./routes-auth.js";
import { slugify } from "./slug.js";

const DAY = 24 * 60 * 60 * 1000;

const toMillis = (value) => (value ? new Date(value).getTime() : null);

const parseTags = (value) =>
    Array.isArray(value)
        ? value.filter(Boolean)
        : String(value || "")
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean);

const serializePost = (post) => ({
    ...post,
    tags: parseTags(post.tags),
    sync_platforms: parseTags(post.sync_platforms),
    days_left: daysLeftUntil(post.unpublish_at),
    // Milliseconds until it goes out, for the "publishing in …" line.
    scheduled_in_ms: post.status === "scheduled" && post.scheduled_at ? new Date(post.scheduled_at).getTime() - Date.now() : null,
});

/** A future timestamp, or a 400 that says what is wrong with it. */
function scheduledTime(value) {
    if (!value) throw httpError(400, "Pick a date and time to publish.");
    const when = new Date(value);
    if (Number.isNaN(when.getTime())) throw httpError(400, "That date could not be read.");
    if (when.getTime() < Date.now() - 60_000) throw httpError(400, "Pick a time in the future.");
    return when.toISOString();
}

async function getPostOrThrow(userId, id) {
    const rows = await sql`SELECT * FROM posts WHERE user_id = ${userId} AND id = ${id} LIMIT 1`;
    if (!rows.length) throw httpError(404, "That post no longer exists.");
    return rows[0];
}

export const api = express.Router();
api.use(requireAuth);

/* ------------------------------------------------------------------ *
 *  Overview / dashboard
 * ------------------------------------------------------------------ */

api.get(
    "/overview",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        await runScheduledPublishes(userId);
        await backfillRecycleDates(userId);
        const sweep = await runRecycleSweep(userId);
        const settings = await getApiSettings(userId);
        const publish = await getPublishSettings(userId);

        const statusRows = await sql`
            SELECT status, COUNT(*)::int AS total FROM posts WHERE user_id = ${userId} GROUP BY status`;
        const counts = statusRows.reduce((acc, row) => ({ ...acc, [row.status]: row.total }), {});

        const [totals] = await sql`
            SELECT COUNT(*)::int AS posts,
                   COALESCE(SUM(views), 0)::int AS views,
                   COALESCE(SUM(word_count), 0)::int AS words
            FROM posts WHERE user_id = ${userId}`;

        const linked = await sql`SELECT * FROM linked_applications WHERE user_id = ${userId}`;
        const mcp = await sql`SELECT * FROM mcp_servers WHERE user_id = ${userId}`;
        const keys = await sweepApiKeys(userId, settings);

        const posts = await sql`
            SELECT * FROM posts WHERE user_id = ${userId} ORDER BY updated_at DESC`;
        const serialized = posts.map(serializePost);

        // 14 day publishing trend derived from real post dates
        const trend = Array.from({ length: 14 }, (_, index) => {
            const day = new Date(Date.now() - (13 - index) * DAY);
            const key = day.toISOString().slice(0, 10);
            const published = serialized.filter((post) => (post.published_at || "").slice(0, 10) === key).length;
            const recycled = serialized.filter((post) => (post.recycled_at || "").slice(0, 10) === key).length;
            const views = serialized
                .filter((post) => (post.published_at || "").slice(0, 10) <= key)
                .reduce((sum, post) => sum + Math.round(post.views / 12), 0);
            return {
                date: key,
                label: day.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
                published,
                recycled,
                views,
            };
        });

        const categories = await sql`
            SELECT category, COUNT(*)::int AS total, COALESCE(SUM(views), 0)::int AS views
            FROM posts WHERE user_id = ${userId}
            GROUP BY category ORDER BY total DESC`;

        const activity = await sql`
            SELECT * FROM activity WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 8`;

        const needsAttention =
            linked.filter((app) => app.status !== "connected").length +
            keys.filter((key) => key.state !== "active").length +
            serialized.filter((post) => post.status === "published" && post.days_left <= 3).length;

        const upcoming = serialized
            .filter((post) => post.status === "published" && post.unpublish_at)
            .sort((a, b) => toMillis(a.unpublish_at) - toMillis(b.unpublish_at))
            .slice(0, 5);

        const recentPosts = [...serialized]
            .sort((a, b) => toMillis(b.updated_at) - toMillis(a.updated_at))
            .slice(0, 5);

        res.json({
            user: await publicUser(req.user),
            // Publishing policy (recycle period) is reported separately from the
            // API key settings, because they are different concerns.
            settings: publish,
            stats: {
                posts: totals.posts,
                views: totals.views,
                words: totals.words,
                published: counts.published || 0,
                drafts: counts.draft || 0,
                scheduled: counts.scheduled || 0,
                recycled: counts.recycled || 0,
                linkedApps: linked.length,
                activeKeys: keys.filter((key) => key.state === "active").length,
                mcpServers: mcp.filter((server) => server.enabled).length,
                needsAttention,
            },
            sweep,
            trend,
            categories,
            activity,
            upcoming,
            recentPosts,
        });
    }),
);

/* ------------------------------------------------------------------ *
 *  Posts
 * ------------------------------------------------------------------ */

api.get(
    "/posts",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        await runScheduledPublishes(userId);
        await runRecycleSweep(userId);
        const { status, search, category } = req.query;

        let posts = (
            await sql`SELECT * FROM posts WHERE user_id = ${userId} ORDER BY updated_at DESC`
        ).map(serializePost);

        if (status && status !== "all") posts = posts.filter((post) => post.status === status);
        if (category && category !== "all") posts = posts.filter((post) => post.category === category);
        if (search) {
            const needle = String(search).toLowerCase();
            posts = posts.filter(
                (post) =>
                    post.title.toLowerCase().includes(needle) ||
                    post.excerpt.toLowerCase().includes(needle) ||
                    post.tags.some((tag) => tag.toLowerCase().includes(needle)),
            );
        }
        res.json({ posts });
    }),
);

api.get(
    "/posts/:id",
    asyncRoute(async (req, res) => {
        const post = await getPostOrThrow(req.user.id, req.params.id);
        res.json({
            post: serializePost(post),
            // Where this post actually is, per application.
            publish: await publishStatus(req.user.id, post.id),
        });
    }),
);

/**
 * The cover is either one of the workspace tints (`violet`, `slate`, …) or an
 * image URL, so a post can lead with a picture instead of a neutral swatch. No
 * third possibility is stored, because the list views render whichever it is.
 */
const coverValue = (value, fallback) => {
    const cover = String(value ?? fallback ?? "violet").trim() || "violet";
    // Anything with a scheme is meant to be an image (http(s) or an uploaded data
    // URL) and has to survive the same check a body image does; anything else is
    // one of the tints, which are short names.
    if (!/^[a-z][a-z0-9+.-]*:/i.test(cover)) return cover.slice(0, 40);
    if (!isImageReference(cover)) throw httpError(400, "A cover image has to be an http(s) address or an uploaded image.");
    return cover;
};

function postPayload(body, current = {}) {
    const title = String(body.title ?? current.title ?? "").trim();
    if (title.length < 3) throw httpError(400, "Give your post a title of at least 3 characters.");
    const content = String(body.content ?? current.content ?? "");
    // An inline image lives in the body, so the body is bigger than the 2 MB JSON
    // limit only when someone is pasting something enormous — say so clearly.
    if (content.length > 6 * 1024 * 1024) {
        throw httpError(413, "That post is too large to save — images are best uploaded (which stores them and keeps the body small).");
    }
    return {
        title,
        slug: slugify(body.slug || title),
        excerpt: String(body.excerpt ?? current.excerpt ?? "").slice(0, 400),
        content,
        category: String(body.category ?? current.category ?? "General"),
        tags: parseTags(body.tags ?? current.tags).join(","),
        cover: coverValue(body.cover, current.cover),
        word_count: content.split(/\s+/).filter(Boolean).length,
    };
}

api.post(
    "/posts",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const data = postPayload(req.body || {});
        const id = newId("post");
        const now = nowIso();
        await sql`
            INSERT INTO posts (id, user_id, title, slug, excerpt, content, category, tags, cover, status, author, views, word_count,
                created_at, updated_at, published_at, unpublish_at, recycled_at, sync_platforms)
            VALUES (${id}, ${userId}, ${data.title}, ${data.slug}, ${data.excerpt}, ${data.content}, ${data.category},
                    ${data.tags}, ${data.cover}, ${"draft"}, ${req.user.name}, 0, ${data.word_count}, ${now}, ${now},
                    ${null}, ${null}, ${null}, ${""})`;
        await logActivity(userId, "draft", `Created draft “${data.title}”.`, id);
        res.status(201).json({ post: serializePost(await getPostOrThrow(userId, id)) });
    }),
);

/**
 * Edit a post — any post.
 *
 * Nothing about a post makes it uneditable: a draft written by Claude over MCP, a
 * scheduled one, and a post that is already live all open in the same composer.
 * Two things follow from that, and both are why this route is not a plain UPDATE:
 *
 *   - a recycled post comes back to drafts (otherwise it would be edited and left
 *     invisible), and
 *   - a copy that is live on an application is updated there too, so the review
 *     actually reaches dev.to / Mataroa instead of only changing BlogFlow. A
 *     failure is reported per application and never undoes the save.
 */
api.put(
    "/posts/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const current = await getPostOrThrow(userId, req.params.id);
        const data = postPayload(req.body || {}, current);
        await sql`
            UPDATE posts SET title = ${data.title}, slug = ${data.slug}, excerpt = ${data.excerpt}, content = ${data.content},
                category = ${data.category}, tags = ${data.tags}, cover = ${data.cover}, word_count = ${data.word_count},
                updated_at = ${nowIso()}
            WHERE id = ${current.id} AND user_id = ${userId}`;
        if (current.status === "recycled") {
            await sql`UPDATE posts SET status = 'draft', recycled_at = NULL WHERE id = ${current.id} AND user_id = ${userId}`;
        }

        const edited = await getPostOrThrow(userId, current.id);
        // Only reach out when something the application renders has changed; a
        // rename of the summary alone is not worth a round trip.
        const bodyChanged =
            data.title !== current.title ||
            data.content !== current.content ||
            data.excerpt !== current.excerpt ||
            data.category !== current.category ||
            data.tags !== current.tags;
        let update = null;
        if (bodyChanged && (await liveCopies(userId, current.id)).length) {
            update = await refreshLiveCopies({ userId, post: edited });
            await refreshSyncPlatforms(userId, current.id);
            await logActivity(
                userId,
                update.failed.length ? "attention" : "draft",
                update.failed.length
                    ? `Edited “${data.title}”, but ${update.failed.map((row) => row.app).join(", ")} could not be updated.`
                    : `Edited “${data.title}” — the live copy on ${update.updated.join(", ")} was updated.`,
                current.id,
            );
        }

        res.json({ post: serializePost(await getPostOrThrow(userId, current.id)), live_update: update });
    }),
);

api.post(
    "/posts/:id/publish",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        const settings = await getPublishSettings(userId);
        const now = nowIso();
        const unpublishAt = settings.auto_recycle_enabled ? computeUnpublishAt(now, settings.recycle_period_days) : null;

        // Publishing is only finished when the applications have the article. The
        // post becomes "published" locally first so a slow application cannot lose
        // a post that is already live somewhere.
        const report = await publishPostToApplications(userId, post, "auto");
        const accepted = report.synced;
        const failed = report.failed;

        await sql`
            UPDATE posts SET status = 'published', published_at = ${now}, unpublish_at = ${unpublishAt},
                recycled_at = NULL, scheduled_at = NULL, sync_platforms = ${accepted.join(",")}, updated_at = ${now}
            WHERE id = ${post.id}`;
        await logActivity(
            userId,
            failed.length ? "attention" : "published",
            `Published “${post.title}” — ${report.summary}. ` +
                `${unpublishAt ? `Recycle date ${new Date(unpublishAt).toLocaleDateString()}.` : "No recycle date."}`,
            post.id,
        );
        if (failed.length) {
            // The post is live locally; the caller shows which applications refused.
            await logActivity(userId, "attention", `Could not publish “${post.title}” to ${failed.map((r) => r.app).join(", ")}.`, post.id);
        }
        res.status(failed.length && !accepted.length ? 502 : 200).json({
            post: serializePost(await getPostOrThrow(userId, post.id)),
            publish: { results: report.results, synced: report.synced, failed: report.failed },
        });
    }),
);

/* ------------------------------------------------------------------ *
 *  Images
 * ------------------------------------------------------------------ *
 *  An image in a body is Markdown, so the composer only needs somewhere to put
 *  the file: this route stores it (Supabase Storage when configured, inlined
 *  otherwise) and answers with the URL to insert. It is its own route rather than
 *  part of the post payload because a file has to be sent whole, before the post
 *  it belongs to exists — a composer uploads while you type.
 * ------------------------------------------------------------------ */

/** What this deployment can do, so the composer can explain itself. */
api.get(
    "/images/status",
    asyncRoute(async (_req, res) => {
        res.json({
            storage: storageConfigured() ? "supabase" : "inline",
            bucket: IMAGE_BUCKET,
            max_upload_bytes: MAX_UPLOAD_BYTES,
            max_inline_bytes: MAX_INLINE_BYTES,
            types: ["image/png", "image/jpeg", "image/gif", "image/webp"],
            note: storageConfigured()
                ? "Uploads go to Supabase Storage and the post points at the public URL."
                : "No Supabase Storage is configured, so an image is inlined into the post as a data URL — keep it small.",
        });
    }),
);

/**
 * Upload a file: `POST /images` with the image as the raw request body.
 *
 * Binary rather than base64 in JSON, so a 9 MB photo does not become a 12 MB
 * request against the API's JSON limit. The name rides in `x-file-name` — it only
 * seeds the alt text, the stored name is generated server-side.
 */
api.post(
    "/images",
    express.raw({ type: ["image/*", "application/octet-stream"], limit: MAX_UPLOAD_BYTES }),
    asyncRoute(async (req, res) => {
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (!buffer.length) throw httpError(400, "Send the image as the request body (content-type: image/png).");
        const name = req.get("x-file-name") ? safeDecodeURIComponent(req.get("x-file-name")) : "";
        const image = await storeImage({ userId: req.user.id, buffer, name });
        await logActivity(req.user.id, "image", `Added an image${image.alt ? ` (“${image.alt}”)` : ""}${image.stored === "storage" ? " to storage" : ""}.`);
        res.status(201).json({ image });
    }),
);

/**
 * The same upload as a data URL, for clients that cannot send a body (a small
 * paste, a script, the MCP-adjacent tooling). Kept because it is the easier shape
 * to document; the composer uses the binary route above.
 */
api.post(
    "/images/base64",
    asyncRoute(async (req, res) => {
        const decoded = decodeDataUrl(req.body?.data_url ?? req.body?.dataUrl);
        if (!decoded) throw httpError(400, "Send the image as a data URL (data:image/png;base64,…).");
        const image = await storeImage({ userId: req.user.id, buffer: decoded.buffer, name: req.body?.name });
        await logActivity(req.user.id, "image", `Added an image${image.alt ? ` (“${image.alt}”)` : ""}${image.stored === "storage" ? " to storage" : ""}.`);
        res.status(201).json({ image });
    }),
);

/** Header values are percent-encoded; a malformed one is not worth a 400. */
const safeDecodeURIComponent = (value) => {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
};

/**
 * Link an image that already lives on the web — an Unsplash photo, a diagram in a
 * repo. Nothing is fetched or copied: the URL is validated so the composer cannot
 * insert something a blog would refuse (`javascript:`, a relative path).
 */
api.post(
    "/images/link",
    asyncRoute(async (req, res) => {
        const raw = String(req.body?.url ?? "").trim();
        let parsed;
        try {
            parsed = new URL(raw);
        } catch {
            throw httpError(400, "Paste the full address of the image, starting with https://.");
        }
        if (!["http:", "https:"].includes(parsed.protocol)) throw httpError(400, "Only http(s) image addresses can be inserted.");
        const alt = String(req.body?.alt ?? "").trim().slice(0, 160);
        res.json({
            image: { url: parsed.toString(), alt, stored: "link", bytes: null, markdown: `![${alt}](${parsed.toString()})` },
        });
    }),
);

/** Schedule: keep the draft, publish it when the date arrives. */
api.post(
    "/posts/:id/schedule",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        if (post.status === "published") throw httpError(400, "This post is already published.");
        if (post.status === "recycled") throw httpError(400, "Restore the post to drafts before scheduling it.");
        const when = scheduledTime(req.body?.scheduled_at ?? req.body?.when);
        await sql`
            UPDATE posts SET status = 'scheduled', scheduled_at = ${when}, updated_at = ${nowIso()}
            WHERE id = ${post.id} AND user_id = ${userId}`;
        await logActivity(userId, "scheduled", `Scheduled “${post.title}” for ${new Date(when).toLocaleString()}.`, post.id);
        res.json({ post: serializePost(await getPostOrThrow(userId, post.id)) });
    }),
);

/** Cancel a schedule: back to a plain draft, nothing is sent. */
api.delete(
    "/posts/:id/schedule",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        if (post.status !== "scheduled") throw httpError(400, "That post is not scheduled.");
        await sql`
            UPDATE posts SET status = 'draft', scheduled_at = NULL, updated_at = ${nowIso()}
            WHERE id = ${post.id} AND user_id = ${userId}`;
        await logActivity(userId, "draft", `Cancelled the schedule for “${post.title}”.`, post.id);
        res.json({ post: serializePost(await getPostOrThrow(userId, post.id)) });
    }),
);

/** Publish one scheduled post right now, without waiting for its date. */
api.post(
    "/posts/:id/publish-now",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        if (post.status === "published") throw httpError(400, "This post is already published.");
        const { post: done } = await publishScheduledPost(userId, post);
        res.json({ post: serializePost(await getPostOrThrow(userId, done.id)) });
    }),
);

api.post(
    "/posts/:id/recycle",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        const now = nowIso();
        // Take the article down before calling the post recycled; a remote failure is
        // reported instead of pretending the article is gone.
        const results = await unpublishFromTargets(userId, post);
        await sql`
            UPDATE posts SET status = 'recycled', recycled_at = ${now}, updated_at = ${now}
            WHERE id = ${post.id}`;
        await refreshSyncPlatforms(userId, post.id);
        const failed = results.filter((result) => !result.ok);
        await logActivity(
            userId,
            failed.length ? "attention" : "recycled",
            `“${post.title}” moved to recycled` +
                (results.length
                    ? ` — removed from ${results.filter((r) => r.ok).map((r) => r.app).join(", ") || "no application"}` +
                      (failed.length ? `; could not remove from ${failed.map((r) => `${r.app} (${r.message})`).join("; ")}` : "")
                    : "") +
                ".",
            post.id,
        );
        res.json({
            post: serializePost(await getPostOrThrow(userId, post.id)),
            publish: { results },
        });
    }),
);

api.post(
    "/posts/:id/restore",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        await sql`
            UPDATE posts SET status = 'draft', recycled_at = NULL, unpublish_at = NULL, updated_at = ${nowIso()}
            WHERE id = ${post.id}`;
        await logActivity(userId, "draft", `Restored “${post.title}” to drafts.`, post.id);
        res.json({ post: serializePost(await getPostOrThrow(userId, post.id)) });
    }),
);

/**
 * Send a post to one application on demand — the "Test post" / "send now" action.
 * This is how a post reaches an application whose auto-publish is off.
 */
api.post(
    "/posts/:id/publish/:appId",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        const app = await appForUser(userId, req.params.appId);
        const result = await pushToApplication({ userId, post, app, mode: "manual" });
        if (result.ok) await refreshSyncPlatforms(userId, post.id);
        await logActivity(
            userId,
            result.ok ? "published" : "attention",
            result.ok
                ? `Sent “${post.title}” to ${app.name}${result.url ? ` — ${result.url}` : ""}.`
                : `Could not send “${post.title}” to ${app.name}: ${result.message}`,
            post.id,
        );
        res.status(result.ok ? 200 : 502).json({ result, publish: await publishStatus(userId, post.id) });
    }),
);

/** Take this post down from one application. */
api.delete(
    "/posts/:id/publish/:appId",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        const app = await appForUser(userId, req.params.appId);
        const [record] = await sql`
            SELECT * FROM publish_records
            WHERE user_id = ${userId} AND post_id = ${post.id} AND app_id = ${app.id}
              AND ok = 1 AND unpublished_at IS NULL
            ORDER BY created_at DESC LIMIT 1`;
        if (!record) throw httpError(404, "This post is not published to that application.");

        const { api, apiKey, settings } = appApiForKey(app);
        try {
            await unpublishArticle({ url: app.url, apiKey, api, settings, remoteId: record.remote_id });
        } catch (error) {
            throw httpError(502, error instanceof Error ? error.message : "The application could not be reached.");
        }
        await sql`UPDATE publish_records SET unpublished_at = ${nowIso()} WHERE id = ${record.id}`;
        await refreshSyncPlatforms(userId, post.id);
        await sql`UPDATE posts SET updated_at = ${nowIso()} WHERE id = ${post.id}`;
        await logActivity(userId, "recycled", `Removed “${post.title}” from ${app.name}.`, post.id);
        res.json({ ok: true, publish: await publishStatus(userId, post.id) });
    }),
);

api.delete(
    "/posts/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        await sql`DELETE FROM posts WHERE id = ${post.id} AND user_id = ${userId}`;
        await logActivity(userId, "deleted", `Deleted “${post.title}”.`, post.id);
        res.json({ ok: true });
    }),
);

/* ------------------------------------------------------------------ *
 *  Linked applications
 * ------------------------------------------------------------------ *
 *  An application is added from the library (dev.to / Forem) by its API key
 *  alone, or configured by hand with a name, URL and key. The key is kept
 *  encrypted because publishing has to replay it to the remote application; only
 *  a masked hint is ever returned. Every application can be tested, and a key is
 *  proven before it is stored.
 * ------------------------------------------------------------------ */

const APP_COLUMNS = `id, user_id, name, url, library_id, api, api_key_hint, status, auto_publish,
    settings, last_checked_at, last_status, last_message, created_at`;

/** The library catalogue, minus anything the browser does not need. */
api.get(
    "/library",
    asyncRoute(async (_req, res) => {
        res.json({
            // Logo included: the picker and the linked list both show it.
            applications: APPLICATION_LIBRARY.map(({ id, name, url, logo, docs, description, protocol, api }) => ({
                id,
                name,
                url,
                logo: logo ?? null,
                docs,
                description,
                protocol,
                api,
            })),
        });
    }),
);

/**
 * The non-secret settings a library entry needs (Outrank's product id). Only the
 * keys the entry declares are kept, so nothing arbitrary reaches the database, and
 * a required one must be present before anything is stored.
 */
const settingsForEntry = (entry, body, required = true) => {
    const declared = entry?.api?.settings ?? [];
    const incoming = body?.settings && typeof body.settings === "object" ? body.settings : {};
    const values = {};
    for (const field of declared) {
        const value = String(incoming[field.key] ?? "").trim();
        if (!value) {
            if (required && field.required) throw httpError(400, `Enter the ${field.label.toLowerCase()} for ${entry.name}.`);
            continue;
        }
        values[field.key] = value;
    }
    return values;
};

const appForUser = async (userId, id) => {
    const rows = await sql`SELECT * FROM linked_applications WHERE user_id = ${userId} AND id = ${id} LIMIT 1`;
    if (!rows.length) throw httpError(404, "That application is not linked.");
    return rows[0];
};

/**
 * Which protocol a hand-configured application speaks, when it names none.
 *
 * The library is the normal way in, but "configure manually" has to keep working:
 * a URL on qiita.com is a Qiita application (its key is a Bearer token), anything
 * else is assumed to be a Forem instance — the historical default.
 */
const apiForKeyedUrl = (parsedUrl) => {
    const host = parsedUrl?.hostname ?? "";
    if (host === "qiita.com" || host.endsWith(".qiita.com")) return libraryEntry("qiita").api;
    return { protocol: "forem", accept: FOREM_ACCEPT, key_header: "api-key" };
};

/** Validate a bare API key against an application before anything is saved. */
const proveKey = async ({ url, apiKey, api, settings }) => {
    if (!apiKey) throw httpError(400, "Enter the API key for this application.");
    if (apiKey.length < 8) throw httpError(400, "That API key is too short to be valid.");
    const result = await testApplication({ url, apiKey, api, settings });
    if (!result.ok) throw httpError(400, result.message);
    return result;
};

api.get(
    "/linked-apps",
    asyncRoute(async (req, res) => {
        const apps = await sql.unsafe(
            `SELECT ${APP_COLUMNS} FROM linked_applications WHERE user_id = $1 ORDER BY created_at ASC`,
            [req.user.id],
        );
        res.json({ apps });
    }),
);

/** Configure an application by hand: name, URL, key — proven before it is stored. */
api.post(
    "/linked-apps",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const name = String(req.body?.name || "").trim();
        const rawUrl = String(req.body?.url || "").trim();
        const apiKey = String(req.body?.api_key || "").trim();

        if (!name || name.length > 80) throw httpError(400, "Enter the application name.");
        let url;
        try {
            url = new URL(rawUrl);
        } catch {
            throw httpError(400, "Enter a valid URL, for example https://app.example.com.");
        }
        if (!["http:", "https:"].includes(url.protocol)) throw httpError(400, "The URL must start with http:// or https://.");

        const entry = libraryEntry(req.body?.library_id);
        const api = entry?.api ?? req.body?.api ?? apiForKeyedUrl(url);
        const checked = await proveKey({ url: normaliseBaseUrl(url.toString()), apiKey, api });

        const id = newId("app");
        const hint = `••••${apiKey.slice(-4)}`;
        await sql`
            INSERT INTO linked_applications (id, user_id, name, url, library_id, api, api_key_hash, api_key_encrypted,
                api_key_hint, status, auto_publish, last_checked_at, last_status, last_message, created_at)
            VALUES (${id}, ${userId}, ${name}, ${normaliseBaseUrl(url.toString())}, ${entry?.id ?? ""}, ${JSON.stringify(api)},
                ${sha256(apiKey)}, ${encryptCredential(apiKey)}, ${hint}, ${"connected"}, 1, ${nowIso()},
                ${checked.ok ? "ok" : "error"}, ${checked.message}, ${nowIso()})`;
        await logActivity(userId, "linked", `Connected ${name}.`);
        const [app] = await sql.unsafe(`SELECT ${APP_COLUMNS} FROM linked_applications WHERE id = $1`, [id]);
        res.status(201).json({ app, test: checked });
    }),
);

/** Add an application from the library: pick the entry, paste the key. */
api.post(
    "/linked-apps/from-library",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const entry = libraryEntry(req.body?.library_id);
        if (!entry) throw httpError(400, "Choose an application from the library.");
        const apiKey = String(req.body?.api_key || "").trim();
        if (!apiKey) throw httpError(400, `Enter the API key for ${entry.name}.`);
        let url = entry.url;
        if (req.body?.url) {
            try {
                url = normaliseBaseUrl(String(req.body.url));
            } catch {
                throw httpError(400, `Enter a valid URL, for example ${entry.url}.`);
            }
        }

        // Some applications need one more thing than a key (Outrank: a product).
        const settings = settingsForEntry(entry, req.body);
        const checked = await proveKey({ url, apiKey, api: entry.api, settings });

        const id = newId("app");
        const hint = `••••${apiKey.slice(-4)}`;
        await sql`
            INSERT INTO linked_applications (id, user_id, name, url, library_id, api, api_key_hash, api_key_encrypted,
                api_key_hint, status, auto_publish, settings, last_checked_at, last_status, last_message, created_at)
            VALUES (${id}, ${userId}, ${entry.name}, ${url}, ${entry.id}, ${JSON.stringify(entry.api)},
                ${sha256(apiKey)}, ${encryptCredential(apiKey)}, ${hint}, ${"connected"}, 1, ${JSON.stringify(settings)},
                ${nowIso()}, ${checked.ok ? "ok" : "error"}, ${checked.message}, ${nowIso()})`;
        await logActivity(userId, "linked", `Connected ${entry.name} as ${checked.username ? `@${checked.username}` : "the account"}.`);
        const [app] = await sql.unsafe(`SELECT ${APP_COLUMNS} FROM linked_applications WHERE id = $1`, [id]);
        res.status(201).json({ app, test: checked });
    }),
);

/** Test a saved application with its stored key. */
api.post(
    "/linked-apps/:id/test",
    asyncRoute(async (req, res) => {
        const app = await appForUser(req.user.id, req.params.id);
        const { api, apiKey, settings } = appApiForKey(app);
        const result = await testApplication({ url: app.url, apiKey, api, settings });

        await sql`
            UPDATE linked_applications
            SET last_checked_at = ${nowIso()}, last_status = ${result.ok ? "ok" : "error"},
                last_message = ${result.message}, status = ${result.ok ? "connected" : "attention"}
            WHERE id = ${app.id}`;
        const [updated] = await sql.unsafe(`SELECT ${APP_COLUMNS} FROM linked_applications WHERE id = $1`, [app.id]);
        res.json({ ok: result.ok, test: result, app: updated });
    }),
);

/** Test a key that has not been saved yet — the pre-save check in the form. */
api.post(
    "/linked-apps/test",
    asyncRoute(async (req, res) => {
        const entry = libraryEntry(req.body?.library_id);
        const apiKey = String(req.body?.api_key || "").trim();
        const rawUrl = String(req.body?.url || "").trim();
        if (!entry && !rawUrl) throw httpError(400, "Choose a library application or enter a URL.");
        if (!apiKey) throw httpError(400, "Enter the API key for this application.");
        let url = entry?.url ?? "";
        if (rawUrl) {
            try {
                url = normaliseBaseUrl(rawUrl);
            } catch {
                throw httpError(400, `Enter a valid URL, for example ${entry?.url ?? "https://dev.to"}.`);
            }
        }
        const api = entry?.api ?? req.body?.api ?? apiForKeyedUrl(url ? new URL(url) : null);
        // Unsaved settings are fine here: the form may be testing before saving.
        const settings = settingsForEntry(entry, req.body, false);
        const result = await testApplication({ url, apiKey, api, settings });
        // A failed test is a normal answer here, not an error: the form shows it.
        res.json({ ok: result.ok, test: result });
    }),
);

api.patch(
    "/linked-apps/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const app = await appForUser(userId, req.params.id);

        const name = req.body.name == null ? app.name : String(req.body.name).trim();
        if (!name || name.length > 80) throw httpError(400, "Enter the application name.");

        let url = app.url;
        if (req.body.url != null) {
            try {
                url = new URL(String(req.body.url).trim()).toString();
            } catch {
                throw httpError(400, "Enter a valid URL, for example https://app.example.com.");
            }
        }

        const status = req.body.status ?? app.status;
        const autoPublish = req.body.auto_publish == null ? app.auto_publish : req.body.auto_publish ? 1 : 0;

        // Settings are merged, so a form that edits only the product keeps the rest.
        const current = appApiForKey(app);
        const entry = libraryEntry(app.library_id);
        const settings =
            req.body.settings == null
                ? current.settings
                : { ...current.settings, ...settingsForEntry(entry, req.body, false) };

        // A new key replaces the stored one; leaving the field out keeps it.
        const newKey = String(req.body.api_key || "").trim();
        if (newKey) {
            await proveKey({ url: normaliseBaseUrl(url), apiKey: newKey, api: current.api, settings });
        }
        const keyHash = newKey ? sha256(newKey) : app.api_key_hash;
        const keyEncrypted = newKey ? encryptCredential(newKey) : app.api_key_encrypted;
        const keyHint = newKey ? `••••${newKey.slice(-4)}` : app.api_key_hint;

        await sql`
            UPDATE linked_applications
            SET name = ${name}, url = ${url}, status = ${status}, auto_publish = ${autoPublish},
                settings = ${JSON.stringify(settings)},
                api_key_hash = ${keyHash}, api_key_encrypted = ${keyEncrypted}, api_key_hint = ${keyHint}
            WHERE id = ${app.id}`;
        await logActivity(userId, "linked", `${name} updated.`);
        const [updated] = await sql.unsafe(`SELECT ${APP_COLUMNS} FROM linked_applications WHERE id = $1`, [app.id]);
        res.json({ app: updated });
    }),
);

api.delete(
    "/linked-apps/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const app = await appForUser(userId, req.params.id);
        await sql`DELETE FROM linked_applications WHERE id = ${app.id}`;
        await logActivity(userId, "linked", `Disconnected ${app.name}.`);
        res.json({ ok: true });
    }),
);

/* ------------------------------------------------------------------ *
 *  Settings — public endpoint
 * ------------------------------------------------------------------ *
 *  The app is hosted on Vercel, so the workspace URL an MCP client (or any
 *  other integration) should point at is the deployment URL. It is resolved in
 *  this order: an explicitly configured URL (APP_URL / PUBLIC_APP_URL, or the
 *  X-Forwarded-Proto + Host pair Vercel sends), then whatever host the request
 *  arrived on.
 * ------------------------------------------------------------------ */

// The workspace is hosted on Vercel: the production URL is the endpoint that MCP
// clients and API keys point at, whatever host the request itself arrived on.
const PRODUCTION_URL = "https://blogflow-automation.vercel.app";

const resolveBaseUrl = (req) => {
    const configured = (process.env.APP_URL || process.env.PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
    if (configured) return { baseUrl: configured, source: "configured" };

    const deployment = (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "").trim();
    if (deployment) return { baseUrl: `https://${deployment.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`, source: "configured" };

    // Local runs keep their own host so the API stays callable; every other
    // request is served from the Vercel deployment.
    const host = (req.headers["x-forwarded-host"] || req.headers.host || "").toString().split(",")[0].trim();
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) {
        const proto = (req.headers["x-forwarded-proto"] || req.protocol || "http").toString().split(",")[0].trim();
        return { baseUrl: `${proto}://${host}`, source: "request" };
    }
    return { baseUrl: PRODUCTION_URL, source: "configured" };
};

api.get(
    "/settings/endpoint",
    asyncRoute(async (req, res) => {
        const { baseUrl, source } = resolveBaseUrl(req);
        res.json({ baseUrl, mcpUrl: `${baseUrl}/api/mcp`, source });
    }),
);

/* ------------------------------------------------------------------ *
 *  Settings — publishing policy
 * ------------------------------------------------------------------ *
 *  The recycle period governs how long a post stays live on the application it
 *  was published to. It is a publishing rule, so it lives here and not with the
 *  API keys.
 * ------------------------------------------------------------------ */

api.get(
    "/settings/publish",
    asyncRoute(async (req, res) => {
        res.json({ settings: await getPublishSettings(req.user.id) });
    }),
);

api.put(
    "/settings/publish",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const previous = await getPublishSettings(userId);
        const settings = normalizePublishSettings(req.body || {});
        const saved = await savePublishSettings(userId, settings);

        const restamped = await restampUnpublishDates(userId, settings.recycle_period_days);
        const sweep = await runRecycleSweep(userId);
        const summary = `Recycle period set to ${settings.recycle_period_days} days (was ${previous.recycle_period_days}) · ${restamped} published post(s) re-stamped`;
        await logSettingsAudit(userId, "recycle", summary);
        if (previous.recycle_period_days !== settings.recycle_period_days) {
            await logActivity(userId, "settings", summary);
        }

        res.json({ settings: saved, restamped, sweep, previousPeriod: previous.recycle_period_days });
    }),
);

/** Live preview of the recycle schedule for a candidate period. */
api.get(
    "/settings/publish/preview",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const publish = await getPublishSettings(userId);
        const days = Number(req.query.days || publish.recycle_period_days);
        const posts = (
            await sql`
                SELECT * FROM posts
                WHERE user_id = ${userId} AND status = 'published' AND published_at IS NOT NULL`
        )
            .map((post) => {
                const unpublishAt = computeUnpublishAt(post.published_at, days);
                return {
                    id: post.id,
                    title: post.title,
                    published_at: post.published_at,
                    unpublish_at: unpublishAt,
                    days_left: daysLeftUntil(unpublishAt),
                    overdue: toMillis(unpublishAt) <= Date.now(),
                };
            })
            .sort((a, b) => toMillis(a.unpublish_at) - toMillis(b.unpublish_at));
        res.json({ days, posts });
    }),
);

/* ------------------------------------------------------------------ *
 *  Settings — API keys
 * ------------------------------------------------------------------ */

api.get(
    "/settings/api-keys",
    asyncRoute(async (req, res) => {
        const settings = await getApiSettings(req.user.id);
        res.json({ keys: await sweepApiKeys(req.user.id, settings), settings, choices: API_KEY_ROTATION_CHOICES });
    }),
);

api.post(
    "/settings/api-keys",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const settings = await getApiSettings(userId);
        const name = String(req.body?.name || "").trim();
        if (name.length < 3) throw httpError(400, "Give the key a name of at least 3 characters.");
        const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : String(req.body?.scopes || "").split(",").filter(Boolean);
        // The window is chosen per key; without one, the workspace default applies.
        const rotation = resolveRotation(req.body?.rotation, settings.rotation);
        const choice = rotationChoice(rotation);
        const expiresAt = rotationExpiry(rotation)?.toISOString() ?? null;
        const { prefix, secret, hash } = createApiSecret();
        const id = newId("key");
        await sql`
            INSERT INTO api_keys (id, user_id, name, prefix, secret_hash, scopes, created_at, expires_at, revoked_at, rotation)
            VALUES (${id}, ${userId}, ${name}, ${prefix}, ${hash}, ${scopes.join(",")}, ${nowIso()}, ${expiresAt}, ${null},
                ${choice.id})`;
        await logActivity(
            userId,
            "apikey",
            `Created API key “${name}”. It ${rotationPhrase(rotation)}` +
                (expiresAt ? ` — next rotation ${new Date(expiresAt).toLocaleDateString()}.` : "."),
        );
        const [key] = await sql`SELECT * FROM api_keys WHERE id = ${id}`;
        res.status(201).json({ key: annotateKey(key, settings), secret });
    }),
);

/**
 * The rotation window new keys are created with. Changing it never moves a key
 * that already exists — each key keeps the expiry it was issued with.
 */
api.put(
    "/settings/api-keys/rotation",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const previous = await getApiSettings(userId);
        const settings = await saveApiRotation(userId, req.body?.rotation);
        if (previous.rotation !== settings.rotation) {
            const summary = `New API keys rotate ${rotationPhrase(settings.rotation).replace("rotates ", "")} (was ${rotationPhrase(previous.rotation).replace("rotates ", "")})`;
            await logSettingsAudit(userId, "apikeys", summary);
            await logActivity(userId, "settings", `${summary}. Existing keys keep their own dates.`);
        }
        res.json({ settings });
    }),
);

api.post(
    "/settings/api-keys/:id/rotate",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const settings = await getApiSettings(userId);
        const rows = await sql`SELECT * FROM api_keys WHERE user_id = ${userId} AND id = ${req.params.id} LIMIT 1`;
        const key = rows[0];
        if (!key) throw httpError(404, "That API key does not exist.");
        // Rotating restarts the same window the key was created with, unless the
        // caller asks for a different one. "Never" keys stay without an expiry.
        const rotation = resolveRotation(req.body?.rotation, key.rotation, settings.rotation);
        const choice = rotationChoice(rotation);
        const expiresAt = rotationExpiry(rotation)?.toISOString() ?? null;
        const { prefix, secret, hash } = createApiSecret();
        await sql`
            UPDATE api_keys SET prefix = ${prefix}, secret_hash = ${hash}, created_at = ${nowIso()},
                expires_at = ${expiresAt}, revoked_at = NULL, rotation = ${choice.id}
            WHERE id = ${key.id}`;
        await logActivity(
            userId,
            "apikey",
            `Rotated API key “${key.name}”. It ${rotationPhrase(rotation)}` +
                (expiresAt ? ` — next rotation ${new Date(expiresAt).toLocaleDateString()}.` : "."),
        );
        const [updated] = await sql`SELECT * FROM api_keys WHERE id = ${key.id}`;
        res.json({ key: annotateKey(updated, settings), secret });
    }),
);

api.delete(
    "/settings/api-keys/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const rows = await sql`SELECT * FROM api_keys WHERE user_id = ${userId} AND id = ${req.params.id} LIMIT 1`;
        if (!rows.length) throw httpError(404, "That API key does not exist.");
        await sql`UPDATE api_keys SET revoked_at = ${nowIso()} WHERE id = ${rows[0].id}`;
        await logActivity(userId, "apikey", `Revoked API key “${rows[0].name}”.`);
        res.json({ ok: true });
    }),
);

/* ------------------------------------------------------------------ *
 *  Settings — MCP
 * ------------------------------------------------------------------ */

api.get(
    "/settings/mcp",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const servers = await sql`SELECT * FROM mcp_servers WHERE user_id = ${userId} ORDER BY created_at ASC`;
        // Clients that signed in through OAuth and are still able to call the
        // endpoint. This is the list a user checks when they want to revoke a
        // connector (ChatGPT, Claude, Cursor…).
        const clients = await sql`
            SELECT id, client_id, client_name, scope, access_expires_at, refresh_expires_at, created_at
            FROM mcp_tokens
            WHERE user_id = ${userId} AND revoked_at IS NULL AND refresh_expires_at > ${nowIso()}
            ORDER BY created_at DESC`;
        res.json({ servers, clients });
    }),
);

/** OAuth clients made by hand, for chat clients whose DCR is not available yet. */
api.get(
    "/settings/mcp/oauth-clients",
    asyncRoute(async (req, res) => {
        const clients = await sql`
            SELECT client_id, client_name, redirect_uris, user_id IS NOT NULL AS user_defined, created_at,
                   client_secret_hash IS NOT NULL AS has_secret
            FROM mcp_clients
            WHERE user_id = ${req.user.id} OR user_id IS NULL
            ORDER BY created_at DESC`;
        res.json({ clients });
    }),
);

/**
 * Create a client ChatGPT can be given by hand: "User-Defined OAuth Client" in
 * its form, which asks for a Client ID (and, if used, a secret).
 */
api.post(
    "/settings/mcp/oauth-clients",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const name = String(req.body?.name || "ChatGPT").trim().slice(0, 120) || "ChatGPT";
        const withSecret = Boolean(req.body?.with_secret);
        const redirects = (Array.isArray(req.body?.redirect_uris) ? req.body.redirect_uris : [])
            .map((uri) => String(uri).trim())
            .filter(Boolean);
        // ChatGPT hands out a per-connector callback; accepting the ChatGPT callback
        // shape is what makes the hand-made client usable. A custom https callback
        // entered by the person is kept too.
        if (!redirects.length) redirects.push("https://chatgpt.com/aip/g-callback");
        const bad = redirects.find((uri) => {
            try {
                const parsed = new URL(uri);
                return parsed.protocol !== "https:";
            } catch {
                return true;
            }
        });
        if (bad) throw httpError(400, `“${bad}” is not an https address.`);

        const clientId = `bf_client_${randomToken(12)}`;
        const clientSecret = withSecret ? `bf_secret_${randomToken(24)}` : "";
        await sql`
            INSERT INTO mcp_clients (client_id, client_name, redirect_uris, client_secret_hash, user_id, created_by, created_at)
            VALUES (${clientId}, ${name}, ${redirects.join(" ")}, ${clientSecret ? sha256(clientSecret) : null},
                ${userId}, 'settings', ${nowIso()})`;
        await logActivity(userId, "mcp", `Created the OAuth client “${name}”.`);
        res.status(201).json({
            client: { client_id: clientId, client_name: name, redirect_uris: redirects },
            client_secret: clientSecret || null,
        });
    }),
);

api.delete(
    "/settings/mcp/oauth-clients/:clientId",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const rows = await sql`SELECT * FROM mcp_clients WHERE client_id = ${req.params.clientId} AND user_id = ${userId} LIMIT 1`;
        if (!rows.length) throw httpError(404, "That OAuth client is not on this workspace.");
        await sql`DELETE FROM mcp_tokens WHERE client_id = ${rows[0].client_id}`;
        await sql`DELETE FROM mcp_clients WHERE client_id = ${rows[0].client_id}`;
        await logActivity(userId, "mcp", `Removed the OAuth client “${rows[0].client_name}”.`);
        res.json({ ok: true });
    }),
);

api.delete(
    "/settings/mcp/clients/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const rows = await sql`SELECT * FROM mcp_tokens WHERE user_id = ${userId} AND id = ${req.params.id} LIMIT 1`;
        if (!rows.length) throw httpError(404, "That connected app is not on this workspace.");
        await sql`UPDATE mcp_tokens SET revoked_at = ${nowIso()} WHERE id = ${rows[0].id}`;
        await logActivity(userId, "mcp", `Disconnected “${rows[0].client_name || "a connected app"}” from the MCP endpoint.`);
        res.json({ ok: true });
    }),
);

api.post(
    "/settings/mcp",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const name = String(req.body?.name || "").trim();
        const endpoint = String(req.body?.endpoint || "").trim();
        const transport = ["stdio", "http", "sse"].includes(req.body?.transport) ? req.body.transport : "http";
        if (name.length < 2) throw httpError(400, "Give the MCP server a name.");
        if (!endpoint) throw httpError(400, "An endpoint or command is required.");
        const tools = Array.isArray(req.body?.tools) ? req.body.tools.join(",") : String(req.body?.tools || "");
        const id = newId("mcp");
        await sql`
            INSERT INTO mcp_servers (id, user_id, name, transport, endpoint, tools, enabled, created_at, last_ping_at)
            VALUES (${id}, ${userId}, ${name}, ${transport}, ${endpoint}, ${tools}, 1, ${nowIso()}, ${null})`;
        await logActivity(userId, "mcp", `Registered MCP server “${name}”.`);
        const [server] = await sql`SELECT * FROM mcp_servers WHERE id = ${id}`;
        res.status(201).json({ server });
    }),
);

api.patch(
    "/settings/mcp/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const rows = await sql`SELECT * FROM mcp_servers WHERE user_id = ${userId} AND id = ${req.params.id} LIMIT 1`;
        const server = rows[0];
        if (!server) throw httpError(404, "That MCP server is not registered.");
        const enabled = req.body.enabled == null ? server.enabled : req.body.enabled ? 1 : 0;
        const tools = req.body.tools == null ? server.tools : String(req.body.tools);
        await sql`UPDATE mcp_servers SET enabled = ${enabled}, tools = ${tools} WHERE id = ${server.id}`;
        await logActivity(userId, "mcp", `MCP server “${server.name}” ${enabled ? "enabled" : "disabled"}.`);
        const [updated] = await sql`SELECT * FROM mcp_servers WHERE id = ${server.id}`;
        res.json({ server: updated });
    }),
);

api.post(
    "/settings/mcp/:id/ping",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const rows = await sql`SELECT * FROM mcp_servers WHERE user_id = ${userId} AND id = ${req.params.id} LIMIT 1`;
        if (!rows.length) throw httpError(404, "That MCP server is not registered.");
        await sql`UPDATE mcp_servers SET last_ping_at = ${nowIso()} WHERE id = ${rows[0].id}`;
        const [server] = await sql`SELECT * FROM mcp_servers WHERE id = ${rows[0].id}`;
        res.json({ server });
    }),
);

api.delete(
    "/settings/mcp/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const rows = await sql`SELECT * FROM mcp_servers WHERE user_id = ${userId} AND id = ${req.params.id} LIMIT 1`;
        if (!rows.length) throw httpError(404, "That MCP server is not registered.");
        await sql`DELETE FROM mcp_servers WHERE id = ${rows[0].id}`;
        await logActivity(userId, "mcp", `Removed MCP server “${rows[0].name}”.`);
        res.json({ ok: true });
    }),
);

/* ------------------------------------------------------------------ *
 *  Activity + audit trail
 * ------------------------------------------------------------------ */

api.get(
    "/activity",
    asyncRoute(async (req, res) => {
        const activity = await sql`SELECT * FROM activity WHERE user_id = ${req.user.id} ORDER BY created_at DESC LIMIT 60`;
        const audit = await sql`SELECT * FROM settings_audit WHERE user_id = ${req.user.id} ORDER BY created_at DESC LIMIT 20`;
        res.json({ activity, audit });
    }),
);
