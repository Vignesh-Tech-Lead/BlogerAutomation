/**
 * The Model Context Protocol server.
 *
 * ChatGPT (Apps & Connectors), Claude and other MCP clients reach a workspace
 * through one public endpoint, `/api/mcp`, and act as the person who authorised
 * the connection. The transport is Streamable HTTP: every request is a JSON-RPC
 * 2.0 message, answered as JSON (or as a single `text/event-stream` event when the
 * client asks for SSE). A Vercel function is not node/edge, so this is written
 * against plain Request/Response rather than the SDK's language bindings.
 *
 * ChatGPT only offers OAuth or no authentication for a custom connector — there
 * is no field for a static API key header — so OAuth lives here too (see
 * `./oauth.js`) and this file only deals with tool calls.
 */

import { sql } from "./db.js";
import { newId } from "./security.js";
import {
    getPublishSettings,
    logActivity,
    normalizePublishSettings,
    parsePostTags,
    savePublishSettings,
} from "./policy.js";
import { slugify } from "./slug.js";
import { liveCopies, publishScheduledPost, refreshLiveCopies, refreshSyncPlatforms, runScheduledPublishes } from "./publishing.js";

export const MCP_PROTOCOL_VERSION = "2025-06-18";
export const SERVER_NAME = "blogflow";
export const SERVER_VERSION = "1.0.0";

const PRODUCTION_URL = "https://blogflow-automation.vercel.app";

/** The public base URL, matching what /settings/endpoint reports. */
export const publicBaseUrl = (req) => {
    const configured = (process.env.APP_URL || process.env.PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
    if (configured) return configured;
    const deployment = (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "").trim();
    if (deployment) return `https://${deployment.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
    const host = (req?.headers?.["x-forwarded-host"] || req?.headers?.host || "").toString().split(",")[0].trim();
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) {
        const proto = (req.headers["x-forwarded-proto"] || "http").toString().split(",")[0].trim();
        return `${proto}://${host}`;
    }
    return PRODUCTION_URL;
};

/* ------------------------------------------------------------------ *
 *  Tools
 * ------------------------------------------------------------------ *
 *  Every tool speaks for the signed-in workspace: `run` receives the user id the
 *  OAuth grant belongs to, so a connector can never reach somebody else's posts.
 *  Names are snake_case (ChatGPT shows them verbatim) and each one says what it
 *  changes, so the client can ask for confirmation.
 * ------------------------------------------------------------------ */

const ok = (value) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });
const fail = (message) => ({ content: [{ type: "text", text: message }], isError: true });

const postSummary = (post) => ({
    id: post.id,
    title: post.title,
    status: post.status,
    category: post.category,
    tags: parsePostTags(post.tags),
    words: post.word_count,
    published_at: post.published_at,
    recycle_at: post.unpublish_at,
    live_on: parsePostTags(post.sync_platforms),
    scheduled_at: post.scheduled_at ?? null,
    updated_at: post.updated_at,
});

/** A title of at least three characters, the same rule the API applies. */
const requireTitle = (input) => {
    const title = String(input.title ?? "").trim();
    if (title.length < 3) throw new Error("Give the post a title of at least 3 characters.");
    return title;
};

const getPost = async (userId, id) => {
    const rows = await sql`SELECT * FROM posts WHERE user_id = ${userId} AND id = ${id} LIMIT 1`;
    if (!rows.length) throw new Error("That post does not exist in this workspace.");
    return rows[0];
};

export const TOOLS = [
    {
        name: "list_posts",
        title: "List posts",
        description: "List the workspace's blog posts, newest first. Filter by status (draft, published, recycled), category, or a search term in the title and tags.",
        annotations: { readOnlyHint: true, destructiveHint: false },
        inputSchema: {
            type: "object",
            properties: {
                status: { type: "string", enum: ["all", "draft", "scheduled", "published", "recycled"], description: "Which posts to return. Defaults to all." },
                search: { type: "string", description: "Text to look for in the title, summary and tags." },
                category: { type: "string", description: "Only posts in this category." },
                limit: { type: "integer", minimum: 1, maximum: 100, description: "How many posts to return. Defaults to 20." },
            },
        },
        run: async (userId, input) => {
            // Anything overdue goes out first, so a chat never sees a stale draft.
            await runScheduledPublishes(userId);
            const rows = await sql`SELECT * FROM posts WHERE user_id = ${userId} ORDER BY updated_at DESC`;
            const needle = String(input.search ?? "").toLowerCase();
            const list = rows
                .filter((post) => !input.status || input.status === "all" || post.status === input.status)
                .filter((post) => !input.category || post.category === input.category)
                .filter(
                    (post) =>
                        !needle ||
                        post.title.toLowerCase().includes(needle) ||
                        (post.excerpt || "").toLowerCase().includes(needle) ||
                        (post.tags || "").toLowerCase().includes(needle),
                )
                .slice(0, Math.min(Number(input.limit) || 20, 100));
            if (!list.length) return ok("No posts match that.");
            return ok({ count: list.length, posts: list.map(postSummary) });
        },
    },
    {
        name: "get_post",
        title: "Read a post",
        description: "Read one post in full, including its Markdown body and where it is live.",
        annotations: { readOnlyHint: true, destructiveHint: false },
        inputSchema: {
            type: "object",
            properties: { id: { type: "string", description: "The post id, as returned by list_posts." } },
            required: ["id"],
        },
        run: async (userId, input) => {
            const post = await getPost(userId, input.id);
            const live = await sql`
                SELECT DISTINCT ON (app_id) app_name, remote_url, ok, message, unpublished_at
                FROM publish_records WHERE user_id = ${userId} AND post_id = ${post.id}
                ORDER BY app_id, created_at DESC`;
            return ok({
                ...postSummary(post),
                excerpt: post.excerpt,
                content_markdown: post.content,
                applications: live.map((row) => ({
                    application: row.app_name,
                    live: Boolean(row.ok) && !row.unpublished_at,
                    url: row.remote_url,
                    message: row.message,
                })),
            });
        },
    },
    {
        name: "create_post",
        title: "Create a draft",
        description: "Create a new blog post as a draft. Nothing is published to any application until publish_post is called.",
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        inputSchema: {
            type: "object",
            properties: {
                title: { type: "string", description: "The post title (at least 3 characters)." },
                content_markdown: { type: "string", description: "The body, as Markdown. Tables, headings, lists and code blocks are supported." },
                summary: { type: "string", description: "A short summary, shown in lists and sent to applications as the description." },
                category: { type: "string", description: "Category, e.g. Growth or Automation. Defaults to General." },
                tags: { type: "array", items: { type: "string" }, description: "Up to four tags." },
            },
            required: ["title"],
        },
        run: async (userId, input) => {
            const title = requireTitle(input);
            const content = String(input.content_markdown ?? "");
            const tags = (Array.isArray(input.tags) ? input.tags : []).map((tag) => String(tag).trim()).filter(Boolean).slice(0, 4);
            const id = newId("post");
            const now = new Date().toISOString();
            const rows = await sql`SELECT name FROM users WHERE id = ${userId} LIMIT 1`;
            await sql`
                INSERT INTO posts (id, user_id, title, slug, excerpt, content, category, tags, cover, status, author, views,
                    word_count, created_at, updated_at, published_at, unpublish_at, recycled_at, sync_platforms)
                VALUES (${id}, ${userId}, ${title}, ${slugify(title)}, ${String(input.summary ?? "").slice(0, 400)}, ${content},
                    ${String(input.category ?? "General")}, ${tags.join(",")}, ${"violet"}, ${"draft"}, ${rows[0]?.name ?? ""}, 0,
                    ${content.split(/\s+/).filter(Boolean).length}, ${now}, ${now}, ${null}, ${null}, ${null}, ${""})`;
            await logActivity(userId, "draft", `Created draft “${title}” (via MCP).`, id);
            const post = await getPost(userId, id);
            return ok({ created: true, post: { ...postSummary(post), content_markdown: post.content } });
        },
    },
    {
        name: "update_post",
        title: "Edit a post",
        description:
            "Change an existing post's title, body, summary, category or tags. Only the fields you send are changed. An edit to a post that is already published is pushed to every application holding it, so the live article is updated too.",
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
        inputSchema: {
            type: "object",
            properties: {
                id: { type: "string", description: "The post id." },
                title: { type: "string" },
                content_markdown: { type: "string" },
                summary: { type: "string" },
                category: { type: "string" },
                tags: { type: "array", items: { type: "string" } },
            },
            required: ["id"],
        },
        run: async (userId, input) => {
            const current = await getPost(userId, input.id);
            const title = input.title == null ? current.title : requireTitle(input);
            const content = input.content_markdown == null ? current.content : String(input.content_markdown);
            const tags = input.tags == null ? current.tags : (Array.isArray(input.tags) ? input.tags : []).join(",");
            await sql`
                UPDATE posts SET title = ${title}, slug = ${slugify(title)}, excerpt = ${String(input.summary ?? current.excerpt).slice(0, 400)},
                    content = ${content}, category = ${String(input.category ?? current.category)}, tags = ${tags},
                    word_count = ${content.split(/\s+/).filter(Boolean).length}, updated_at = ${new Date().toISOString()}
                WHERE id = ${current.id} AND user_id = ${userId}`;
            await logActivity(userId, "draft", `Edited “${title}” (via MCP).`, current.id);

            // The same rule the composer follows: an edit to a post that is live on
            // an application is pushed there, so a review done in chat reaches
            // dev.to / Mataroa instead of only changing the local copy.
            let liveUpdate = null;
            if (await liveCopies(userId, current.id)) {
                const edited = await getPost(userId, current.id);
                const report = await refreshLiveCopies({ userId, post: edited });
                await refreshSyncPlatforms(userId, current.id);
                liveUpdate = { updated: report.updated, failed: report.failed };
            }
            return ok({ updated: true, post: postSummary(await getPost(userId, current.id)), live_update: liveUpdate });
        },
    },
    {
        name: "publish_post",
        title: "Publish a post",
        description: "Publish a post: marks it live, stamps its recycle date, and pushes it to every linked application (dev.to / Forem) that takes posts automatically. Returns which applications accepted it and why any refused.",
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        inputSchema: {
            type: "object",
            properties: { id: { type: "string", description: "The post id." } },
            required: ["id"],
        },
        run: async (userId, input) => {
            const post = await getPost(userId, input.id);
            // One implementation, shared with the HTTP route: the scheduled sweep
            // publishes through the same function.
            const { report } = await publishScheduledPost(userId, post);
            const after = await getPost(userId, post.id);
            return ok({
                published: true,
                post: postSummary(after),
                live_on: parsePostTags(after.sync_platforms),
                synced: report.synced,
                failed: report.failed,
                recycle_at: after.unpublish_at,
            });
        },
    },
    {
        name: "schedule_post",
        title: "Schedule a post",
        description: "Schedule a post to publish itself later: it stays a draft until the given ISO 8601 date and time, then goes live and is pushed to the applications that take posts automatically. Use the person's timezone offset in the timestamp.",
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
        inputSchema: {
            type: "object",
            properties: {
                id: { type: "string", description: "The post id." },
                scheduled_at: { type: "string", description: "When to publish, as an ISO 8601 timestamp with an offset, e.g. 2026-12-01T09:00:00+05:30." },
            },
            required: ["id", "scheduled_at"],
        },
        run: async (userId, input) => {
            const post = await getPost(userId, input.id);
            if (post.status === "published") return fail("That post is already published.");
            const when = new Date(String(input.scheduled_at ?? ""));
            if (Number.isNaN(when.getTime())) return fail("Send scheduled_at as an ISO 8601 date and time.");
            if (when.getTime() < Date.now() - 60_000) return fail("That time has already passed.");
            const iso = when.toISOString();
            await sql`
                UPDATE posts SET status = 'scheduled', scheduled_at = ${iso}, updated_at = ${new Date().toISOString()}
                WHERE id = ${post.id} AND user_id = ${userId}`;
            await logActivity(userId, "scheduled", `Scheduled “${post.title}” via MCP for ${when.toISOString()}.`, post.id);
            return ok({ scheduled: true, post: postSummary(await getPost(userId, post.id)), scheduled_at: iso });
        },
    },
    {
        name: "cancel_schedule",
        title: "Cancel a schedule",
        description: "Cancel a scheduled post: it becomes a plain draft again and nothing is published.",
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
        inputSchema: {
            type: "object",
            properties: { id: { type: "string", description: "The post id." } },
            required: ["id"],
        },
        run: async (userId, input) => {
            const post = await getPost(userId, input.id);
            if (post.status !== "scheduled") return fail("That post is not scheduled.");
            await sql`
                UPDATE posts SET status = 'draft', scheduled_at = NULL, updated_at = ${new Date().toISOString()}
                WHERE id = ${post.id} AND user_id = ${userId}`;
            await logActivity(userId, "draft", `Cancelled the schedule for “${post.title}” via MCP.`, post.id);
            return ok({ cancelled: true, post: postSummary(await getPost(userId, post.id)) });
        },
    },
    {
        name: "list_applications",
        title: "List applications",
        description: "List the applications this workspace publishes to (dev.to / Forem), whether each connection is healthy, and which receive posts automatically.",
        annotations: { readOnlyHint: true, destructiveHint: false },
        inputSchema: { type: "object", properties: {} },
        run: async (userId) => {
            const apps = await sql`
                SELECT id, name, url, library_id, status, auto_publish, last_checked_at, last_status, last_message
                FROM linked_applications WHERE user_id = ${userId} ORDER BY created_at ASC`;
            if (!apps.length) return ok("No application is linked yet. Add dev.to under Linked applications in BlogFlow.");
            return ok({
                applications: apps.map((app) => ({
                    id: app.id,
                    name: app.name,
                    url: app.url,
                    connected: app.status === "connected",
                    receives_published_posts: Boolean(app.auto_publish),
                    last_check: app.last_message || null,
                })),
            });
        },
    },
    {
        name: "get_publishing_policy",
        title: "Read the recycle policy",
        description: "Read the publishing policy: after how many days a published post is recycled (taken down) from the applications, and whether that is automatic.",
        annotations: { readOnlyHint: true, destructiveHint: false },
        inputSchema: { type: "object", properties: {} },
        run: async (userId) => ok(await getPublishSettings(userId)),
    },
    {
        name: "set_publishing_policy",
        title: "Change the recycle policy",
        description: "Set how long published posts stay live before they are recycled. Live posts are re-stamped immediately.",
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
        inputSchema: {
            type: "object",
            properties: {
                recycle_period_days: { type: "integer", minimum: 1, maximum: 365, description: "Days a published post stays live." },
                auto_recycle_enabled: { type: "boolean", description: "Whether the sweep removes posts when their period ends." },
                grace_period_days: { type: "integer", minimum: 0, maximum: 30, description: "Extra days before removal, for review." },
            },
            required: ["recycle_period_days"],
        },
        run: async (userId, input) => {
            const previous = await getPublishSettings(userId);
            const settings = normalizePublishSettings({
                recycle_period_days: input.recycle_period_days,
                auto_recycle_enabled: input.auto_recycle_enabled ?? Boolean(previous.auto_recycle_enabled),
                grace_period_days: input.grace_period_days ?? previous.grace_period_days,
            });
            const saved = await savePublishSettings(userId, settings);
            await logActivity(
                userId,
                "settings",
                `Recycle period set to ${settings.recycle_period_days} days via MCP (was ${previous.recycle_period_days}).`,
            );
            return ok({ settings: saved });
        },
    },
    {
        name: "workspace_summary",
        title: "Workspace summary",
        description: "A quick overview: how many posts exist in each state, how many applications are linked, and whether any connection needs attention. Good first call.",
        annotations: { readOnlyHint: true, destructiveHint: false },
        inputSchema: { type: "object", properties: {} },
        run: async (userId) => {
            const counts = await sql`
                SELECT status, COUNT(*)::int AS total FROM posts WHERE user_id = ${userId} GROUP BY status`;
            const [words] = await sql`
                SELECT COALESCE(SUM(word_count), 0)::int AS words FROM posts WHERE user_id = ${userId}`;
            const apps = await sql`
                SELECT name, status, auto_publish FROM linked_applications WHERE user_id = ${userId}`;
            const [user] = await sql`SELECT name, email FROM users WHERE id = ${userId} LIMIT 1`;
            const settings = await getPublishSettings(userId);
            return ok({
                workspace: user ? { name: user.name, email: user.email } : null,
                posts: counts.reduce((acc, row) => ({ ...acc, [row.status]: row.total }), {}),
                words: words.words,
                applications: apps.map((app) => ({ name: app.name, connected: app.status === "connected", auto_publish: Boolean(app.auto_publish) })),
                recycle_period_days: settings.recycle_period_days,
                mcp_endpoint: `${publicBaseUrl(null)}/api/mcp`,
            });
        },
    },
];

export const toolByName = (name) => TOOLS.find((tool) => tool.name === name) ?? null;

/* ------------------------------------------------------------------ *
 *  JSON-RPC
 * ------------------------------------------------------------------ */

const rpcError = (id, code, message, data) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });
const rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });

/**
 * Handle one JSON-RPC message for a signed-in workspace. Returns null for
 * notifications (notifications/initialized and friends), which get 202 with no
 * body per the Streamable HTTP transport.
 */
export async function handleRpc(message, userId, baseUrl) {
    const { id, method, params } = message ?? {};
    switch (method) {
        case "initialize":
            return rpcResult(id, {
                // Echo the client's version when we speak it; otherwise offer ours.
                protocolVersion: MCP_PROTOCOL_VERSION,
                capabilities: { tools: { listChanged: false } },
                serverInfo: { name: SERVER_NAME, version: SERVER_VERSION, title: "BlogFlow" },
                instructions:
                    "BlogFlow publishes Markdown blog posts to dev.to and other Forem applications. " +
                    "Call workspace_summary first to see what exists, create_post to draft, and publish_post to make it live. " +
                    "Use schedule_post when the person wants it published later. " +
                    "Publishing is a real outbound action: only call it when the person asked for it.",
            });
        case "notifications/initialized":
        case "notifications/cancelled":
            return null;
        case "ping":
            return rpcResult(id, {});
        case "tools/list":
            return rpcResult(id, {
                tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
            });
        case "tools/call": {
            const name = params?.name;
            const tool = toolByName(name);
            if (!tool) return rpcError(id, -32602, `Unknown tool: ${name}`);
            try {
                const result = await tool.run(userId, params?.arguments ?? {});
                return rpcResult(id, result);
            } catch (error) {
                // A tool failure is a tool result, not a protocol error: the client
                // shows the message to the person instead of dropping the turn.
                return rpcResult(id, fail(error instanceof Error ? error.message : "The tool failed."));
            }
        }
        case "resources/list":
            return rpcResult(id, { resources: [] });
        case "prompts/list":
            return rpcResult(id, { prompts: [] });
        default:
            return rpcError(id, -32601, `Method not found: ${method}`);
    }
}

/** Write a JSON-RPC response in whichever shape the client negotiated. */
export function sendRpc(res, payload, { sse = false, status = 200, extraHeaders = {} } = {}) {
    for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
    if (payload === null) {
        res.status(202).end();
        return;
    }
    if (sse) {
        res.setHeader("content-type", "text/event-stream; charset=utf-8");
        res.setHeader("cache-control", "no-cache, no-transform");
        res.status(status).end(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
        return;
    }
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.status(status).json(payload);
}

export { publicBaseUrl as mcpBaseUrl };
