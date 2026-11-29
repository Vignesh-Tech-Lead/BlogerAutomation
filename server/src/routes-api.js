import express from "express";
import { db, nowIso } from "./db.js";
import { addDays, createApiSecret, newId } from "./security.js";
import {
    annotateKey,
    computeUnpublishAt,
    getApiSettings,
    getPasswordPolicy,
    httpError,
    logActivity,
    logSettingsAudit,
    normalizeApiSettings,
    normalizePolicyInput,
    policySummary,
    restampUnpublishDates,
    runRecycleSweep,
    sweepApiKeys,
    validatePassword,
} from "./policy.js";
import { requireAuth, publicUser } from "./routes-auth.js";
import { slugify } from "./seed.js";

const DAY = 24 * 60 * 60 * 1000;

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
    days_left: post.unpublish_at
        ? Math.max(0, Math.ceil((new Date(post.unpublish_at).getTime() - Date.now()) / DAY))
        : null,
});

const getPostOrThrow = (userId, id) => {
    const post = db.prepare("SELECT * FROM posts WHERE user_id = ? AND id = ?").get(userId, id);
    if (!post) throw httpError(404, "That post no longer exists.");
    return post;
};

export const api = express.Router();
api.use(requireAuth);

/* ------------------------------------------------------------------ *
 *  Overview / dashboard
 * ------------------------------------------------------------------ */

api.get("/overview", (req, res) => {
    const userId = req.user.id;
    const sweep = runRecycleSweep(userId);
    const settings = getApiSettings(userId);
    const policy = getPasswordPolicy(userId);

    const counts = db
        .prepare("SELECT status, COUNT(*) AS total FROM posts WHERE user_id = ? GROUP BY status")
        .all(userId)
        .reduce((acc, row) => ({ ...acc, [row.status]: row.total }), {});

    const totals = db
        .prepare(
            `SELECT COUNT(*) AS posts, COALESCE(SUM(views), 0) AS views, COALESCE(SUM(word_count), 0) AS words
             FROM posts WHERE user_id = ?`,
        )
        .get(userId);

    const linked = db.prepare("SELECT * FROM linked_applications WHERE user_id = ?").all(userId);
    const mcp = db.prepare("SELECT * FROM mcp_servers WHERE user_id = ?").all(userId);
    const keys = sweepApiKeys(userId, settings);

    // 14 day publishing trend derived from real post dates
    const posts = db.prepare("SELECT * FROM posts WHERE user_id = ?").all(userId).map(serializePost);
    const trend = Array.from({ length: 14 }, (_, index) => {
        const day = new Date(Date.now() - (13 - index) * DAY);
        const key = day.toISOString().slice(0, 10);
        const published = posts.filter((post) => (post.published_at || "").slice(0, 10) === key).length;
        const recycled = posts.filter((post) => (post.recycled_at || "").slice(0, 10) === key).length;
        const views = posts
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

    const categories = db
        .prepare("SELECT category, COUNT(*) AS total, SUM(views) AS views FROM posts WHERE user_id = ? GROUP BY category ORDER BY total DESC")
        .all(userId);

    const activity = db
        .prepare("SELECT * FROM activity WHERE user_id = ? ORDER BY created_at DESC LIMIT 8")
        .all(userId);

    const needsAttention =
        linked.filter((app) => app.status !== "connected").length +
        keys.filter((key) => key.state !== "active").length +
        posts.filter((post) => post.status === "published" && post.days_left <= 3).length;

    res.json({
        user: publicUser(req.user),
        settings,
        policy: { ...policy, summary: policySummary(policy) },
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
        upcoming: posts
            .filter((post) => post.status === "published" && post.unpublish_at)
            .sort((a, b) => new Date(a.unpublish_at) - new Date(b.unpublish_at))
            .slice(0, 5),
        recentPosts: posts.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)).slice(0, 5),
    });
});

/* ------------------------------------------------------------------ *
 *  Posts
 * ------------------------------------------------------------------ */

api.get("/posts", (req, res) => {
    const userId = req.user.id;
    runRecycleSweep(userId);
    const { status, search, category } = req.query;
    let posts = db.prepare("SELECT * FROM posts WHERE user_id = ? ORDER BY updated_at DESC").all(userId).map(serializePost);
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
});

api.get("/posts/:id", (req, res) => {
    const post = getPostOrThrow(req.user.id, req.params.id);
    res.json({ post: serializePost(post) });
});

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

api.post("/posts", (req, res) => {
    const userId = req.user.id;
    const data = postPayload(req.body || {});
    const id = newId("post");
    const now = nowIso();
    db.prepare(
        `INSERT INTO posts (id, user_id, title, slug, excerpt, content, category, tags, cover, status, author, views, word_count,
            created_at, updated_at, published_at, unpublish_at, recycled_at, sync_platforms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, 0, ?, ?, ?, NULL, NULL, NULL, '')`,
    ).run(id, userId, data.title, data.slug, data.excerpt, data.content, data.category, data.tags, data.cover, req.user.name, data.word_count, now, now);
    logActivity(userId, "draft", `Created draft “${data.title}”.`, id);
    res.status(201).json({ post: serializePost(getPostOrThrow(userId, id)) });
  });

api.put("/posts/:id", (req, res) => {
    const userId = req.user.id;
    const current = getPostOrThrow(userId, req.params.id);
    const data = postPayload(req.body || {}, current);
    db.prepare(
        `UPDATE posts SET title = ?, slug = ?, excerpt = ?, content = ?, category = ?, tags = ?, cover = ?, word_count = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
    ).run(data.title, data.slug, data.excerpt, data.content, data.category, data.tags, data.cover, data.word_count, nowIso(), current.id, userId);
    res.json({ post: serializePost(getPostOrThrow(userId, current.id)) });
});

api.post("/posts/:id/publish", (req, res) => {
    const userId = req.user.id;
    const post = getPostOrThrow(userId, req.params.id);
    const settings = getApiSettings(userId);
    const now = nowIso();
    const unpublishAt = settings.auto_recycle_enabled ? computeUnpublishAt(now, settings.recycle_period_days) : null;
    const platforms = db
        .prepare("SELECT platform FROM linked_applications WHERE user_id = ? AND status = 'connected' AND auto_publish = 1")
        .all(userId)
        .map((row) => row.platform)
        .join(",");
    db.prepare(
        `UPDATE posts SET status = 'published', published_at = ?, unpublish_at = ?, recycled_at = NULL, sync_platforms = ?, updated_at = ? WHERE id = ?`,
    ).run(now, unpublishAt, platforms, now, post.id);
    logActivity(
        userId,
        "published",
        `Published “${post.title}”${platforms ? ` to ${platforms.split(",").length} platforms` : ""}. Recycle date ${new Date(unpublishAt).toLocaleDateString()}.`,
        post.id,
    );
    res.json({ post: serializePost(getPostOrThrow(userId, post.id)) });
});

api.post("/posts/:id/recycle", (req, res) => {
    const userId = req.user.id;
    const post = getPostOrThrow(userId, req.params.id);
    db.prepare("UPDATE posts SET status = 'recycled', recycled_at = ?, sync_platforms = '', updated_at = ? WHERE id = ?").run(nowIso(), nowIso(), post.id);
    logActivity(userId, "recycled", `“${post.title}” was removed from your platform and moved to recycled.`, post.id);
    res.json({ post: serializePost(getPostOrThrow(userId, post.id)) });
});

api.post("/posts/:id/restore", (req, res) => {
    const userId = req.user.id;
    const post = getPostOrThrow(userId, req.params.id);
    db.prepare("UPDATE posts SET status = 'draft', recycled_at = NULL, unpublish_at = NULL, updated_at = ? WHERE id = ?").run(nowIso(), post.id);
    logActivity(userId, "draft", `Restored “${post.title}” to drafts.`, post.id);
    res.json({ post: serializePost(getPostOrThrow(userId, post.id)) });
});

api.delete("/posts/:id", (req, res) => {
    const userId = req.user.id;
    const post = getPostOrThrow(userId, req.params.id);
    db.prepare("DELETE FROM posts WHERE id = ? AND user_id = ?").run(post.id, userId);
    logActivity(userId, "deleted", `Deleted “${post.title}”.`, post.id);
    res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 *  Linked applications
 * ------------------------------------------------------------------ */

api.get("/linked-apps", (req, res) => {
    const apps = db.prepare("SELECT * FROM linked_applications WHERE user_id = ? ORDER BY created_at ASC").all(req.user.id);
    res.json({ apps });
});

api.patch("/linked-apps/:id", (req, res) => {
    const userId = req.user.id;
    const app = db.prepare("SELECT * FROM linked_applications WHERE user_id = ? AND id = ?").get(userId, req.params.id);
    if (!app) throw httpError(404, "That application is not linked.");
    const status = req.body.status ?? app.status;
    const autoPublish = req.body.auto_publish == null ? app.auto_publish : req.body.auto_publish ? 1 : 0;
    db.prepare("UPDATE linked_applications SET status = ?, auto_publish = ? WHERE id = ?").run(status, autoPublish, app.id);
    logActivity(userId, "linked", `${app.platform} is now ${status}.`);
    res.json({ app: db.prepare("SELECT * FROM linked_applications WHERE id = ?").get(app.id) });
});

api.post("/linked-apps", (req, res) => {
    const userId = req.user.id;
    const platform = String(req.body?.platform || "").trim();
    const account = String(req.body?.account || "").trim();
    if (!platform || !account) throw httpError(400, "Platform and account are required.");
    const id = newId("app");
    db.prepare(
        "INSERT INTO linked_applications (id, user_id, platform, account, status, auto_publish, created_at) VALUES (?, ?, ?, ?, 'connected', 1, ?)",
    ).run(id, userId, platform, account, nowIso());
    logActivity(userId, "linked", `Connected ${platform} (${account}).`);
    res.status(201).json({ app: db.prepare("SELECT * FROM linked_applications WHERE id = ?").get(id) });
});

api.delete("/linked-apps/:id", (req, res) => {
    const userId = req.user.id;
    const app = db.prepare("SELECT * FROM linked_applications WHERE user_id = ? AND id = ?").get(userId, req.params.id);
    if (!app) throw httpError(404, "That application is not linked.");
    db.prepare("DELETE FROM linked_applications WHERE id = ?").run(app.id);
    logActivity(userId, "linked", `Disconnected ${app.platform}.`);
    res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 *  Settings — password policy
 * ------------------------------------------------------------------ */

api.get("/settings/password-policy", (req, res) => {
    const policy = getPasswordPolicy(req.user.id);
    res.json({ policy: { ...policy, summary: policySummary(policy) } });
});

api.put("/settings/password-policy", (req, res) => {
    const userId = req.user.id;
    const policy = normalizePolicyInput(req.body || {});
    const changedAt = getPasswordPolicy(userId).password_changed_at;
    db.prepare(
        `UPDATE password_policy SET min_length = ?, require_upper = ?, require_lower = ?, require_number = ?, require_symbol = ?, expiry_days = ?
         WHERE user_id = ?`,
    ).run(policy.min_length, policy.require_upper, policy.require_lower, policy.require_number, policy.require_symbol, policy.expiry_days, userId);
    db.prepare("UPDATE password_policy SET password_changed_at = ? WHERE user_id = ?").run(changedAt, userId);
    const summary = `Password policy updated → ${policySummary(policy)} · expiry ${policy.expiry_days || "never"} days`;
    logSettingsAudit(userId, "password", summary);
    logActivity(userId, "security", summary);
    res.json({ policy: { ...getPasswordPolicy(userId), summary: policySummary(policy) } });
});

api.post("/settings/password-policy/preview", (req, res) => {
    const policy = getPasswordPolicy(req.user.id);
    res.json(validatePassword(String(req.body?.password || ""), policy));
});

/* ------------------------------------------------------------------ *
 *  Settings — recycle period
 * ------------------------------------------------------------------ */

api.get("/settings/api", (req, res) => {
    const settings = getApiSettings(req.user.id);
    const keys = sweepApiKeys(req.user.id, settings);
    res.json({ settings, keys });
});

api.put("/settings/api", (req, res) => {
    const userId = req.user.id;
    const settings = normalizeApiSettings(req.body || {});
    const previous = getApiSettings(userId);
    db.prepare(
        `INSERT INTO api_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET recycle_period_days = excluded.recycle_period_days,
            auto_recycle_enabled = excluded.auto_recycle_enabled,
            grace_period_days = excluded.grace_period_days,
            updated_at = excluded.updated_at`,
    ).run(userId, settings.recycle_period_days, settings.auto_recycle_enabled, settings.grace_period_days, nowIso());

    const restamped = restampUnpublishDates(userId, settings.recycle_period_days);
    const sweep = runRecycleSweep(userId);
    const summary = `Recycle period set to ${settings.recycle_period_days} days (was ${previous.recycle_period_days}) · ${restamped} live post(s) re-stamped`;
    logSettingsAudit(userId, "recycle", summary);
    if (previous.recycle_period_days !== settings.recycle_period_days) {
        logActivity(userId, "settings", summary);
    }

    res.json({
        settings: getApiSettings(userId),
        keys: sweepApiKeys(userId, settings),
        restamped,
        sweep,
        previousPeriod: previous.recycle_period_days,
    });
});

/** Live preview of the recycle schedule for a candidate period. */
api.get("/settings/api/preview", (req, res) => {
    const userId = req.user.id;
    const days = Number(req.query.days || getApiSettings(userId).recycle_period_days);
    const posts = db
        .prepare("SELECT * FROM posts WHERE user_id = ? AND status = 'published' AND published_at IS NOT NULL")
        .all(userId)
        .map((post) => {
            const unpublishAt = computeUnpublishAt(post.published_at, days);
            return {
                id: post.id,
                title: post.title,
                published_at: post.published_at,
                unpublish_at: unpublishAt,
                days_left: Math.max(0, Math.ceil((new Date(unpublishAt).getTime() - Date.now()) / DAY)),
                overdue: new Date(unpublishAt).getTime() <= Date.now(),
            };
        })
        .sort((a, b) => new Date(a.unpublish_at) - new Date(b.unpublish_at));
    res.json({ days, posts });
});

/* ------------------------------------------------------------------ *
 *  Settings — API keys
 * ------------------------------------------------------------------ */

api.get("/settings/api-keys", (req, res) => {
    const settings = getApiSettings(req.user.id);
    res.json({ keys: sweepApiKeys(req.user.id, settings), settings });
});

api.post("/settings/api-keys", (req, res) => {
    const userId = req.user.id;
    const settings = getApiSettings(userId);
    const name = String(req.body?.name || "").trim();
    if (name.length < 3) throw httpError(400, "Give the key a name of at least 3 characters.");
    const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : String(req.body?.scopes || "").split(",").filter(Boolean);
    const { prefix, secret, hash } = createApiSecret();
    const id = newId("key");
    const expiresAt = addDays(new Date(), settings.recycle_period_days).toISOString();
    db.prepare(
        "INSERT INTO api_keys (id, user_id, name, prefix, secret_hash, scopes, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)",
    ).run(id, userId, name, prefix, hash, scopes.join(","), nowIso(), expiresAt);
    logActivity(userId, "apikey", `Created API key “${name}”. Rotation in ${settings.recycle_period_days} days.`);
    const key = db.prepare("SELECT * FROM api_keys WHERE id = ?").get(id);
    res.status(201).json({ key: annotateKey(key, settings), secret });
});

api.post("/settings/api-keys/:id/rotate", (req, res) => {
    const userId = req.user.id;
    const settings = getApiSettings(userId);
    const key = db.prepare("SELECT * FROM api_keys WHERE user_id = ? AND id = ?").get(userId, req.params.id);
    if (!key) throw httpError(404, "That API key does not exist.");
    const { prefix, secret, hash } = createApiSecret();
    const expiresAt = addDays(new Date(), settings.recycle_period_days).toISOString();
    db.prepare("UPDATE api_keys SET prefix = ?, secret_hash = ?, created_at = ?, expires_at = ?, revoked_at = NULL WHERE id = ?").run(
        prefix,
        hash,
        nowIso(),
        expiresAt,
        key.id,
    );
    logActivity(userId, "apikey", `Rotated API key “${key.name}”.`);
    res.json({ key: annotateKey(db.prepare("SELECT * FROM api_keys WHERE id = ?").get(key.id), settings), secret });
});

api.delete("/settings/api-keys/:id", (req, res) => {
    const userId = req.user.id;
    const key = db.prepare("SELECT * FROM api_keys WHERE user_id = ? AND id = ?").get(userId, req.params.id);
    if (!key) throw httpError(404, "That API key does not exist.");
    db.prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ?").run(nowIso(), key.id);
    logActivity(userId, "apikey", `Revoked API key “${key.name}”.`);
    res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 *  Settings — MCP
 * ------------------------------------------------------------------ */

api.get("/settings/mcp", (req, res) => {
    const servers = db.prepare("SELECT * FROM mcp_servers WHERE user_id = ? ORDER BY created_at ASC").all(req.user.id);
    res.json({ servers });
});

api.post("/settings/mcp", (req, res) => {
    const userId = req.user.id;
    const name = String(req.body?.name || "").trim();
    const endpoint = String(req.body?.endpoint || "").trim();
    const transport = ["stdio", "http", "sse"].includes(req.body?.transport) ? req.body.transport : "http";
    if (name.length < 2) throw httpError(400, "Give the MCP server a name.");
    if (!endpoint) throw httpError(400, "An endpoint or command is required.");
    const tools = Array.isArray(req.body?.tools) ? req.body.tools.join(",") : String(req.body?.tools || "");
    const id = newId("mcp");
    db.prepare(
        "INSERT INTO mcp_servers (id, user_id, name, transport, endpoint, tools, enabled, created_at, last_ping_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL)",
    ).run(id, userId, name, transport, endpoint, tools, nowIso());
    logActivity(userId, "mcp", `Registered MCP server “${name}”.`);
    res.status(201).json({ server: db.prepare("SELECT * FROM mcp_servers WHERE id = ?").get(id) });
});

api.patch("/settings/mcp/:id", (req, res) => {
    const userId = req.user.id;
    const server = db.prepare("SELECT * FROM mcp_servers WHERE user_id = ? AND id = ?").get(userId, req.params.id);
    if (!server) throw httpError(404, "That MCP server is not registered.");
    const enabled = req.body.enabled == null ? server.enabled : req.body.enabled ? 1 : 0;
    const tools = req.body.tools == null ? server.tools : String(req.body.tools);
    db.prepare("UPDATE mcp_servers SET enabled = ?, tools = ? WHERE id = ?").run(enabled, tools, server.id);
    logActivity(userId, "mcp", `MCP server “${server.name}” ${enabled ? "enabled" : "disabled"}.`);
    res.json({ server: db.prepare("SELECT * FROM mcp_servers WHERE id = ?").get(server.id) });
});

api.post("/settings/mcp/:id/ping", (req, res) => {
    const userId = req.user.id;
    const server = db.prepare("SELECT * FROM mcp_servers WHERE user_id = ? AND id = ?").get(userId, req.params.id);
    if (!server) throw httpError(404, "That MCP server is not registered.");
    db.prepare("UPDATE mcp_servers SET last_ping_at = ? WHERE id = ?").run(nowIso(), server.id);
    res.json({ server: db.prepare("SELECT * FROM mcp_servers WHERE id = ?").get(server.id) });
});

api.delete("/settings/mcp/:id", (req, res) => {
    const userId = req.user.id;
    const server = db.prepare("SELECT * FROM mcp_servers WHERE user_id = ? AND id = ?").get(userId, req.params.id);
    if (!server) throw httpError(404, "That MCP server is not registered.");
    db.prepare("DELETE FROM mcp_servers WHERE id = ?").run(server.id);
    logActivity(userId, "mcp", `Removed MCP server “${server.name}”.`);
    res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 *  Activity + audit trail
 * ------------------------------------------------------------------ */

api.get("/activity", (req, res) => {
    const activity = db.prepare("SELECT * FROM activity WHERE user_id = ? ORDER BY created_at DESC LIMIT 60").all(req.user.id);
    const audit = db.prepare("SELECT * FROM settings_audit WHERE user_id = ? ORDER BY created_at DESC LIMIT 20").all(req.user.id);
    res.json({ activity, audit });
});
