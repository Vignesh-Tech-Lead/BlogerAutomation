import express from "express";
import { sql, nowIso } from "./db.js";
import { createApiSecret, encryptCredential, newId, sha256 } from "./security.js";
import { APPLICATION_LIBRARY, FOREM_ACCEPT, libraryEntry } from "./library.js";
import { appApiForKey, normaliseBaseUrl, publishArticle, testApplication, unpublishArticle } from "./forem.js";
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
});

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
 *  Publishing to linked applications
 * ------------------------------------------------------------------ *
 *  "Published" has to mean the article exists somewhere the reader can reach,
 *  so a publish is not finished until every connected application that is set to
 *  receive posts has answered. Each attempt is recorded in publish_records, and
 *  the post's sync_platforms lists only the applications that accepted it.
 * ------------------------------------------------------------------ */

/** The article shape a Forem instance expects for `POST /api/articles`. */
const foremArticle = (post, { published = true } = {}) => {
    const tags = parseTags(post.tags).slice(0, 4);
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

/** Applications that should receive a post when it is published. */
const publishTargets = async (userId) =>
    sql`
        SELECT * FROM linked_applications
        WHERE user_id = ${userId}`;

/**
 * Push one post to one application and record the outcome. Never throws for a
 * remote failure — the caller reports it — but a missing key is an error worth
 * surfacing per application.
 */
async function pushToApplication({ userId, post, app, mode }) {
    const { api, apiKey } = appApiForKey(app);
    const record = {
        id: newId("push"),
        userId,
        postId: post.id,
        appId: app.id,
        appName: app.name,
        mode,
    };

    if (!apiKey) {
        const message = "No API key is stored for this application — add one and test it.";
        await recordPublish({ ...record, ok: 0, message });
        return { app_id: app.id, app: app.name, ok: false, message };
    }

    try {
        const created = await publishArticle({ url: app.url, apiKey, api, article: foremArticle(post) });
        await recordPublish({
            ...record,
            ok: 1,
            remoteId: created.remote_id,
            remoteUrl: created.remote_url,
            message: created.remote_url ? `Published to ${created.remote_url}` : "Published.",
        });
        return {
            app_id: app.id,
            app: app.name,
            ok: true,
            remote_id: created.remote_id,
            url: created.remote_url,
            message: created.remote_url ? `Live at ${created.remote_url}` : "Published.",
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : "The application could not be reached.";
        await recordPublish({ ...record, ok: 0, message });
        return { app_id: app.id, app: app.name, ok: false, message };
    }
}

async function recordPublish({ id, userId, postId, appId, appName, mode, ok, remoteId, remoteUrl, message }) {
    await sql`
        INSERT INTO publish_records (id, user_id, post_id, app_id, app_name, remote_id, remote_url, sync_mode, ok, message)
        VALUES (${id}, ${userId}, ${postId}, ${appId}, ${appName}, ${remoteId ?? null}, ${remoteUrl ?? null},
                ${mode}, ${ok}, ${message})`;
}

/** Where a post has actually been published, newest attempt per application. */
const publishStatus = async (userId, postId) =>
    sql`
        SELECT DISTINCT ON (app_id) app_id, app_name, remote_id, remote_url, sync_mode, ok, message, created_at, unpublished_at
        FROM publish_records
        WHERE user_id = ${userId} AND post_id = ${postId}
        ORDER BY app_id, created_at DESC`;

/** Push a post to every application that takes posts automatically. */
async function publishToTargets(userId, post, mode = "auto") {
    const apps = (await publishTargets(userId)).filter((app) => Number(app.auto_publish) === 1);
    const results = [];
    // Sequential on purpose: a handful of applications, and a rate-limited API is
    // easier to reason about one request at a time.
    for (const app of apps) {
        results.push(await pushToApplication({ userId, post, app, mode }));
    }
    return results;
}

/** The names of the applications that accepted a post. */
const acceptedNames = (results) => results.filter((result) => result.ok).map((result) => result.app);

/**
 * `sync_platforms` is the post's answer to "where is this live?" — recompute it
 * from the publish records instead of setting it by hand in each route.
 */
async function refreshSyncPlatforms(userId, postId) {
    const live = (await publishStatus(userId, postId)).filter((row) => row.ok && !row.unpublished_at);
    await sql`
        UPDATE posts SET sync_platforms = ${live.map((row) => row.app_name).join(",")}
        WHERE id = ${postId} AND user_id = ${userId}`;
    return live.map((row) => row.app_name);
}

/** Human sentence for the activity log, listing whatever went wrong. */
const publishSummary = (results) => {
    if (!results.length) return "No application is set to receive posts automatically.";
    const ok = results.filter((result) => result.ok);
    const failed = results.filter((result) => !result.ok);
    const parts = [];
    if (ok.length) parts.push(`published to ${ok.map((result) => result.app).join(", ")}`);
    if (failed.length) {
        parts.push(`${failed.map((result) => `${result.app}: ${result.message}`).join("; ")}`);
    }
    return parts.join(" — ");
};

/** Take a post down from the applications that took it automatically. */
async function unpublishFromTargets(userId, post) {
    const records = await sql`
        SELECT p.*, a.url, a.api, a.api_key_encrypted, a.name AS live_name
        FROM publish_records p
        JOIN linked_applications a ON a.id = p.app_id AND a.user_id = p.user_id
        WHERE p.user_id = ${userId} AND p.post_id = ${post.id}
          AND p.ok = 1 AND p.sync_mode = 'auto' AND p.unpublished_at IS NULL`;
    const results = [];
    for (const record of records) {
        const { api, apiKey } = appApiForKey(record);
        try {
            await unpublishArticle({ url: record.url, apiKey, api, remoteId: record.remote_id });
            await sql`UPDATE publish_records SET unpublished_at = ${nowIso()} WHERE id = ${record.id}`;
            results.push({ app: record.app_name, ok: true });
        } catch (error) {
            results.push({ app: record.app_name, ok: false, message: error instanceof Error ? error.message : "Could not remove the article." });
        }
    }
    return results;
}

/* ------------------------------------------------------------------ *
 *  Posts
 * ------------------------------------------------------------------ */

api.get(
    "/posts",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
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

function postPayload(body, current = {}) {
    const title = String(body.title ?? current.title ?? "").trim();
    if (title.length < 3) throw httpError(400, "Give your post a title of at least 3 characters.");
    const content = String(body.content ?? current.content ?? "");
    return {
        title,
        slug: slugify(body.slug || title),
        excerpt: String(body.excerpt ?? current.excerpt ?? "").slice(0, 400),
        content,
        category: String(body.category ?? current.category ?? "General"),
        tags: parseTags(body.tags ?? current.tags).join(","),
        cover: String(body.cover ?? current.cover ?? "violet"),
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
        res.json({ post: serializePost(await getPostOrThrow(userId, current.id)) });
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
        const results = await publishToTargets(userId, post, "auto");
        const accepted = acceptedNames(results);
        const failed = results.filter((result) => !result.ok);

        await sql`
            UPDATE posts SET status = 'published', published_at = ${now}, unpublish_at = ${unpublishAt},
                recycled_at = NULL, updated_at = ${now}
            WHERE id = ${post.id}`;
        // Where it is live: everything the applications hold, automatic or asked for.
        await refreshSyncPlatforms(userId, post.id);
        await logActivity(
            userId,
            failed.length ? "attention" : "published",
            `Published “${post.title}” — ${publishSummary(results)}. ` +
                `${unpublishAt ? `Recycle date ${new Date(unpublishAt).toLocaleDateString()}.` : "No recycle date."}`,
            post.id,
        );
        if (failed.length) {
            // The post is live locally; the caller shows which applications refused.
            await logActivity(userId, "attention", `Could not publish “${post.title}” to ${failed.map((r) => r.app).join(", ")}.`, post.id);
        }
        res.status(failed.length && !accepted.length ? 502 : 200).json({
            post: serializePost(await getPostOrThrow(userId, post.id)),
            publish: {
                results,
                synced: accepted,
                failed: failed.map(({ app, message }) => ({ app, message })),
            },
        });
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

        const { api, apiKey } = appApiForKey(app);
        try {
            await unpublishArticle({ url: app.url, apiKey, api, remoteId: record.remote_id });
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
    last_checked_at, last_status, last_message, created_at`;

/** The library catalogue, minus anything the browser does not need. */
api.get(
    "/library",
    asyncRoute(async (_req, res) => {
        res.json({
            applications: APPLICATION_LIBRARY.map(({ id, name, url, docs, description, protocol, api }) => ({
                id,
                name,
                url,
                docs,
                description,
                protocol,
                api,
            })),
        });
    }),
);

const appForUser = async (userId, id) => {
    const rows = await sql`SELECT * FROM linked_applications WHERE user_id = ${userId} AND id = ${id} LIMIT 1`;
    if (!rows.length) throw httpError(404, "That application is not linked.");
    return rows[0];
};

/** Validate a bare API key against an application before anything is saved. */
const proveKey = async ({ url, apiKey, api }) => {
    if (!apiKey) throw httpError(400, "Enter the API key for this application.");
    if (apiKey.length < 8) throw httpError(400, "That API key is too short to be valid.");
    const result = await testApplication({ url, apiKey, api });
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
        const api = entry?.api ?? req.body?.api ?? { accept: FOREM_ACCEPT, key_header: "api-key" };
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
        const url = req.body?.url ? normaliseBaseUrl(String(req.body.url)) : entry.url;

        const checked = await proveKey({ url, apiKey, api: entry.api });

        const id = newId("app");
        const hint = `••••${apiKey.slice(-4)}`;
        await sql`
            INSERT INTO linked_applications (id, user_id, name, url, library_id, api, api_key_hash, api_key_encrypted,
                api_key_hint, status, auto_publish, last_checked_at, last_status, last_message, created_at)
            VALUES (${id}, ${userId}, ${entry.name}, ${url}, ${entry.id}, ${JSON.stringify(entry.api)},
                ${sha256(apiKey)}, ${encryptCredential(apiKey)}, ${hint}, ${"connected"}, 1, ${nowIso()},
                ${checked.ok ? "ok" : "error"}, ${checked.message}, ${nowIso()})`;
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
        const { api, apiKey } = appApiForKey(app);
        const result = await testApplication({ url: app.url, apiKey, api });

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
                throw httpError(400, "Enter a valid URL, for example https://dev.to.");
            }
        }
        const api = entry?.api ?? req.body?.api ?? { accept: FOREM_ACCEPT, key_header: "api-key" };
        const result = await testApplication({ url, apiKey, api });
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

        // A new key replaces the stored one; leaving the field out keeps it.
        const newKey = String(req.body.api_key || "").trim();
        if (newKey) {
            const { api } = appApiForKey(app);
            await proveKey({ url: normaliseBaseUrl(url), apiKey: newKey, api });
        }
        const keyHash = newKey ? sha256(newKey) : app.api_key_hash;
        const keyEncrypted = newKey ? encryptCredential(newKey) : app.api_key_encrypted;
        const keyHint = newKey ? `••••${newKey.slice(-4)}` : app.api_key_hint;

        await sql`
            UPDATE linked_applications
            SET name = ${name}, url = ${url}, status = ${status}, auto_publish = ${autoPublish},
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
        const servers = await sql`SELECT * FROM mcp_servers WHERE user_id = ${req.user.id} ORDER BY created_at ASC`;
        res.json({ servers });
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
