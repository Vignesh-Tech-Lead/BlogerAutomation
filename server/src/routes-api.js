import express from "express";
import { sql, nowIso } from "./db.js";
import { addDays, createApiSecret, hashPassword, newId } from "./security.js";
import {
    annotateKey,
    backfillRecycleDates,
    computeUnpublishAt,
    daysLeftUntil,
    getApiSettings,
    getPasswordPolicy,
    getRegistrationPolicy,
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
import { asyncRoute, requireAuth, publicUser } from "./routes-auth.js";
import { createUser, pickPolicy } from "./provision.js";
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
        const policy = await getPasswordPolicy(userId);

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
        res.json({ post: serializePost(await getPostOrThrow(req.user.id, req.params.id)) });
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
        const settings = await getApiSettings(userId);
        const now = nowIso();
        const unpublishAt = settings.auto_recycle_enabled ? computeUnpublishAt(now, settings.recycle_period_days) : null;
        const platforms = (
            await sql`
                SELECT platform FROM linked_applications
                WHERE user_id = ${userId} AND status = 'connected' AND auto_publish = 1`
        )
            .map((row) => row.platform)
            .join(",");
        await sql`
            UPDATE posts SET status = 'published', published_at = ${now}, unpublish_at = ${unpublishAt},
                recycled_at = NULL, sync_platforms = ${platforms}, updated_at = ${now}
            WHERE id = ${post.id}`;
        await logActivity(
            userId,
            "published",
            `Published “${post.title}”${platforms ? ` to ${platforms.split(",").length} platforms` : ""}. Recycle date ${new Date(unpublishAt).toLocaleDateString()}.`,
            post.id,
        );
        res.json({ post: serializePost(await getPostOrThrow(userId, post.id)) });
    }),
);

api.post(
    "/posts/:id/recycle",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const post = await getPostOrThrow(userId, req.params.id);
        const now = nowIso();
        await sql`
            UPDATE posts SET status = 'recycled', recycled_at = ${now}, sync_platforms = '', updated_at = ${now}
            WHERE id = ${post.id}`;
        await logActivity(userId, "recycled", `“${post.title}” was removed from your platform and moved to recycled.`, post.id);
        res.json({ post: serializePost(await getPostOrThrow(userId, post.id)) });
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
 * ------------------------------------------------------------------ */

api.get(
    "/linked-apps",
    asyncRoute(async (req, res) => {
        const apps = await sql`SELECT * FROM linked_applications WHERE user_id = ${req.user.id} ORDER BY created_at ASC`;
        res.json({ apps });
    }),
);

api.patch(
    "/linked-apps/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const rows = await sql`SELECT * FROM linked_applications WHERE user_id = ${userId} AND id = ${req.params.id} LIMIT 1`;
        const app = rows[0];
        if (!app) throw httpError(404, "That application is not linked.");
        const status = req.body.status ?? app.status;
        const autoPublish = req.body.auto_publish == null ? app.auto_publish : req.body.auto_publish ? 1 : 0;
        await sql`UPDATE linked_applications SET status = ${status}, auto_publish = ${autoPublish} WHERE id = ${app.id}`;
        await logActivity(userId, "linked", `${app.platform} is now ${status}.`);
        const [updated] = await sql`SELECT * FROM linked_applications WHERE id = ${app.id}`;
        res.json({ app: updated });
    }),
);

api.post(
    "/linked-apps",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const platform = String(req.body?.platform || "").trim();
        const account = String(req.body?.account || "").trim();
        if (!platform || !account) throw httpError(400, "Platform and account are required.");
        const id = newId("app");
        await sql`
            INSERT INTO linked_applications (id, user_id, platform, account, status, auto_publish, created_at)
            VALUES (${id}, ${userId}, ${platform}, ${account}, ${"connected"}, 1, ${nowIso()})`;
        await logActivity(userId, "linked", `Connected ${platform} (${account}).`);
        const [app] = await sql`SELECT * FROM linked_applications WHERE id = ${id}`;
        res.status(201).json({ app });
    }),
);

api.delete(
    "/linked-apps/:id",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const rows = await sql`SELECT * FROM linked_applications WHERE user_id = ${userId} AND id = ${req.params.id} LIMIT 1`;
        if (!rows.length) throw httpError(404, "That application is not linked.");
        await sql`DELETE FROM linked_applications WHERE id = ${rows[0].id}`;
        await logActivity(userId, "linked", `Disconnected ${rows[0].platform}.`);
        res.json({ ok: true });
    }),
);

/* ------------------------------------------------------------------ *
 *  Settings — password policy
 * ------------------------------------------------------------------ */

api.get(
    "/settings/password-policy",
    asyncRoute(async (req, res) => {
        const policy = await getPasswordPolicy(req.user.id);
        res.json({ policy: { ...policy, summary: policySummary(policy) } });
    }),
);

api.put(
    "/settings/password-policy",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const policy = normalizePolicyInput(req.body || {});
        const changedAt = (await getPasswordPolicy(userId)).password_changed_at;
        await sql`
            UPDATE password_policy SET min_length = ${policy.min_length}, require_upper = ${policy.require_upper},
                require_lower = ${policy.require_lower}, require_number = ${policy.require_number},
                require_symbol = ${policy.require_symbol}, expiry_days = ${policy.expiry_days},
                password_changed_at = ${changedAt}
            WHERE user_id = ${userId}`;
        const summary = `Password policy updated → ${policySummary(policy)} · expiry ${policy.expiry_days || "never"} days`;
        await logSettingsAudit(userId, "password", summary);
        await logActivity(userId, "security", summary);
        res.json({ policy: { ...(await getPasswordPolicy(userId)), summary: policySummary(policy) } });
    }),
);

api.post(
    "/settings/password-policy/preview",
    asyncRoute(async (req, res) => {
        const policy = await getPasswordPolicy(req.user.id);
        res.json(validatePassword(String(req.body?.password || ""), policy));
    }),
);

/* ------------------------------------------------------------------ *
 *  Settings — recycle period
 * ------------------------------------------------------------------ */

api.get(
    "/settings/api",
    asyncRoute(async (req, res) => {
        const settings = await getApiSettings(req.user.id);
        res.json({ settings, keys: await sweepApiKeys(req.user.id, settings) });
    }),
);

api.put(
    "/settings/api",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const settings = normalizeApiSettings(req.body || {});
        const previous = await getApiSettings(userId);
        await sql`
            INSERT INTO api_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at)
            VALUES (${userId}, ${settings.recycle_period_days}, ${settings.auto_recycle_enabled}, ${settings.grace_period_days}, ${nowIso()})
            ON CONFLICT (user_id) DO UPDATE SET
                recycle_period_days = EXCLUDED.recycle_period_days,
                auto_recycle_enabled = EXCLUDED.auto_recycle_enabled,
                grace_period_days = EXCLUDED.grace_period_days,
                updated_at = EXCLUDED.updated_at`;

        const restamped = await restampUnpublishDates(userId, settings.recycle_period_days);
        const sweep = await runRecycleSweep(userId);
        const summary = `Recycle period set to ${settings.recycle_period_days} days (was ${previous.recycle_period_days}) · ${restamped} live post(s) re-stamped`;
        await logSettingsAudit(userId, "recycle", summary);
        if (previous.recycle_period_days !== settings.recycle_period_days) {
            await logActivity(userId, "settings", summary);
        }

        res.json({
            settings: await getApiSettings(userId),
            keys: await sweepApiKeys(userId, settings),
            restamped,
            sweep,
            previousPeriod: previous.recycle_period_days,
        });
    }),
);

/** Live preview of the recycle schedule for a candidate period. */
api.get(
    "/settings/api/preview",
    asyncRoute(async (req, res) => {
        const userId = req.user.id;
        const days = Number(req.query.days || (await getApiSettings(userId)).recycle_period_days);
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
        res.json({ keys: await sweepApiKeys(req.user.id, settings), settings });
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
        const { prefix, secret, hash } = createApiSecret();
        const id = newId("key");
        const expiresAt = addDays(new Date(), settings.recycle_period_days).toISOString();
        await sql`
            INSERT INTO api_keys (id, user_id, name, prefix, secret_hash, scopes, created_at, expires_at, revoked_at)
            VALUES (${id}, ${userId}, ${name}, ${prefix}, ${hash}, ${scopes.join(",")}, ${nowIso()}, ${expiresAt}, ${null})`;
        await logActivity(userId, "apikey", `Created API key “${name}”. Rotation in ${settings.recycle_period_days} days.`);
        const [key] = await sql`SELECT * FROM api_keys WHERE id = ${id}`;
        res.status(201).json({ key: annotateKey(key, settings), secret });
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
        const { prefix, secret, hash } = createApiSecret();
        const expiresAt = addDays(new Date(), settings.recycle_period_days).toISOString();
        await sql`
            UPDATE api_keys SET prefix = ${prefix}, secret_hash = ${hash}, created_at = ${nowIso()},
                expires_at = ${expiresAt}, revoked_at = NULL
            WHERE id = ${key.id}`;
        await logActivity(userId, "apikey", `Rotated API key “${key.name}”.`);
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

/* ------------------------------------------------------------------ *
 *  Administration (admin role only)
 * ------------------------------------------------------------------ */

const requireAdmin = (req, res, next) => {
    if (req.user?.role !== "admin") return res.status(403).json({ error: "Only a workspace admin can do that." });
    next();
};

/** Workspace-wide policy applied to every new signup. */
api.get(
    "/admin/policy",
    requireAdmin,
    asyncRoute(async (_req, res) => {
        const policy = await getRegistrationPolicy();
        const [{ total }] = await sql`SELECT COUNT(*)::int AS total FROM users`;
        res.json({ policy: { ...policy, summary: policySummary(policy) }, members: total });
    }),
);

api.put(
    "/admin/policy",
    requireAdmin,
    asyncRoute(async (req, res) => {
        const policy = normalizePolicyInput(req.body || {});
        await sql`
            UPDATE registration_policy SET
                min_length = ${policy.min_length}, require_upper = ${policy.require_upper},
                require_lower = ${policy.require_lower}, require_number = ${policy.require_number},
                require_symbol = ${policy.require_symbol}, expiry_days = ${policy.expiry_days},
                updated_at = ${nowIso()}, updated_by = ${req.user.id}
            WHERE id = 1`;
        const summary = `Workspace password policy → ${policySummary(policy)} · expiry ${policy.expiry_days || "never"} days`;
        await logSettingsAudit(req.user.id, "registration_policy", summary);
        await logActivity(req.user.id, "security", summary);
        res.json({ policy: { ...(await getRegistrationPolicy()), summary } });
    }),
);

/** Create an account on behalf of someone (they must change the password later). */
api.post(
    "/admin/users",
    requireAdmin,
    asyncRoute(async (req, res) => {
        const name = String(req.body?.name || "").trim();
        const email = String(req.body?.email || "").trim().toLowerCase();
        const password = String(req.body?.password || "");
        const role = req.body?.role === "admin" ? "admin" : "user";

        if (password.length < 8) throw httpError(400, "Set a starting password of at least 8 characters.");
        const policy = pickPolicy(await getRegistrationPolicy());
        const user = await createUser({ name, email, password, role, policy });
        await logActivity(req.user.id, "account", `${req.user.name} created the ${role} account ${email}.`);
        res.status(201).json({ user: await publicUser(user) });
    }),
);

api.get(
    "/admin/users",
    requireAdmin,
    asyncRoute(async (_req, res) => {
        const rows = await sql`
            SELECT id, name, email, role, created_at, last_login_at, disabled_at FROM users ORDER BY created_at ASC`;
        const [{ total }] = await sql`SELECT COUNT(*)::int AS total FROM users`;
        res.json({ users: rows, total });
    }),
);

api.patch(
    "/admin/users/:id",
    requireAdmin,
    asyncRoute(async (req, res) => {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) throw httpError(400, "Unknown account.");

        const rows = await sql`SELECT * FROM users WHERE id = ${id} LIMIT 1`;
        const target = rows[0];
        if (!target) throw httpError(404, "That account does not exist.");

        const nextRole = req.body?.role === undefined ? target.role : req.body.role === "admin" ? "admin" : "user";
        const disable = req.body?.disabled === undefined ? Boolean(target.disabled_at) : Boolean(req.body.disabled);

        // A workspace must never lose its last admin or let an admin lock itself out.
        if (target.role === "admin" && (nextRole !== "admin" || disable)) {
            const [{ admins }] = await sql`SELECT COUNT(*)::int AS admins FROM users WHERE role = 'admin' AND disabled_at IS NULL`;
            if (admins <= 1) throw httpError(400, "At least one admin account must stay active.");
            if (target.id === req.user.id) throw httpError(400, "You cannot demote or disable your own admin account.");
        }
        if (target.id === req.user.id && disable) throw httpError(400, "You cannot disable your own account.");

        await sql`
            UPDATE users SET role = ${nextRole}, disabled_at = ${disable ? nowIso() : null} WHERE id = ${id}`;
        if (disable) await sql`DELETE FROM sessions WHERE user_id = ${id}`;
        await logActivity(req.user.id, "account", `Updated account ${target.email} (role ${nextRole}${disable ? ", disabled" : ""}).`);

        const [fresh] = await sql`
            SELECT id, name, email, role, created_at, last_login_at, disabled_at FROM users WHERE id = ${id}`;
        res.json({ user: fresh });
    }),
);

/** Reset someone's password (admin). All their sessions are revoked. */
api.post(
    "/admin/users/:id/password",
    requireAdmin,
    asyncRoute(async (req, res) => {
        const id = Number(req.params.id);
        const password = String(req.body?.password || "");
        const rows = await sql`SELECT * FROM users WHERE id = ${id} LIMIT 1`;
        if (!rows.length) throw httpError(404, "That account does not exist.");

        const policy = await getPasswordPolicy(id);
        const { valid, failures } = validatePassword(password, policy);
        if (!valid) throw httpError(400, `Password does not meet the policy: ${failures.join(", ")}.`);

        await sql`
            UPDATE users SET password_hash = ${hashPassword(password)}, password_changed_at = ${nowIso()} WHERE id = ${id}`;
        await sql`UPDATE password_policy SET password_changed_at = ${nowIso()} WHERE user_id = ${id}`;
        await sql`DELETE FROM sessions WHERE user_id = ${id}`;
        await logActivity(req.user.id, "security", `Reset the password for ${rows[0].email}.`);
        res.json({ ok: true });
    }),
);
