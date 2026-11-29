import { db, nowIso } from "./db.js";
import { createApiSecret, addDays, newId, hashPassword, sha256 } from "./security.js";
import { DEFAULT_POLICY } from "./policy.js";

const DAY = 24 * 60 * 60 * 1000;
const ago = (days, hours = 0) => new Date(Date.now() - days * DAY - hours * 60 * 60 * 1000).toISOString();
const ahead = (days) => new Date(Date.now() + days * DAY).toISOString();
const slugify = (value) =>
    value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");

export const DEMO_EMAIL = "demo@blogflow.app";
export const DEMO_PASSWORD = "BlogFlow@2026";

const body = (title, paragraphs) =>
    `# ${title}\n\n${paragraphs.map((p) => `${p}\n`).join("\n")}\n## What worked\n\n- Write the outline before the prose\n- Publish in small, compounding batches\n- Let the metrics pick the next topic\n\n> Automation is not about writing less. It is about making sure the writing you already did keeps working.\n`;

const POSTS = [
    {
        title: "The 30-Day Content Recycling Playbook",
        category: "Growth",
        tags: "content ops,recycling,strategy",
        status: "published",
        cover: "violet",
        publishedDaysAgo: 28,
        views: 4820,
        excerpt: "Why the best blogs are not written once — they are scheduled, recycled and refreshed on a clock.",
        content: body("The 30-Day Content Recycling Playbook", [
            "Every blog post has a shelf life. After four to six weeks, search impressions flatten, social picks the next shiny object, and your best ideas quietly expire in the archive.",
            "Recycling is not reposting. It is a deliberate loop: publish, measure, retire, refresh, republish. When the loop runs on a timer, your archive becomes an engine instead of a graveyard.",
        ]),
    },
    {
        title: "Designing a Password Policy People Actually Keep",
        category: "Engineering",
        tags: "security,ux,settings",
        status: "published",
        cover: "blue",
        publishedDaysAgo: 26,
        views: 3115,
        excerpt: "Length beats complexity every time — but the real win is showing users the rules as they type.",
        content: body("Designing a Password Policy People Actually Keep", [
            "Security rules fail when they are invisible. A user who only discovers the requirement after hitting submit will pick the first password that satisfies the regex, then forget it.",
            "Show the checklist live. Let the user see which rule is unmet before they submit. Enforce the same policy on the server, and never trust the client.",
        ]),
    },
    {
        title: "Publishing to Five Platforms Without Losing Your Mind",
        category: "Automation",
        tags: "syndication,workflow",
        status: "published",
        cover: "purple",
        publishedDaysAgo: 19,
        views: 2760,
        excerpt: "A practical guide to linking WordPress, Medium, LinkedIn and Dev.to into a single publish action.",
        content: body("Publishing to Five Platforms Without Losing Your Mind", [
            "Cross-posting is a solved problem in theory and a mess in practice. Every platform has its own canonical URL rules, its own image pipeline and its own idea of what markdown means.",
            "Centralise the post, then fan out. One source of truth, one scheduled event, one retry queue per platform.",
        ]),
    },
    {
        title: "What 12 Months of Blog Data Taught Us About Timing",
        category: "Analytics",
        tags: "data,timing,research",
        status: "published",
        cover: "teal",
        publishedDaysAgo: 12,
        views: 1980,
        excerpt: "The day you publish matters less than the week you recycle. Here is the data behind it.",
        content: body("What 12 Months of Blog Data Taught Us About Timing", [
            "We looked at just over 1,400 posts across 60 blogs. Publishing day explained almost none of the variance. Time-to-recycle explained a surprising amount.",
            "Posts that were refreshed within 45 days of going quiet recovered 61 percent of their peak traffic. Posts left alone for six months recovered almost nothing.",
        ]),
    },
    {
        title: "Inside the MCP Toolchain We Use Every Day",
        category: "Engineering",
        tags: "mcp,agents,tooling",
        status: "published",
        cover: "indigo",
        publishedDaysAgo: 9,
        views: 3420,
        excerpt: "Model Context Protocol servers turned our drafting pipeline into something closer to a newsroom.",
        content: body("Inside the MCP Toolchain We Use Every Day", [
            "MCP gave us a standard shape for tools. Instead of glue code per integration, we register a server, list its tools, and the workflow can call them like any other function.",
            "The discipline that matters is scoping. Every server is bound to a workspace, every call is logged, and nothing gets write access by accident.",
        ]),
    },
    {
        title: "The Quiet Power of a Retired Post",
        category: "Strategy",
        tags: "archive,seo",
        status: "published",
        cover: "orange",
        publishedDaysAgo: 6,
        views: 890,
        excerpt: "Removing your own content on purpose is one of the most underrated SEO moves.",
        content: body("The Quiet Power of a Retired Post", [
            "Retiring a post is not deleting it. It is taking it off the actively promoted surface, keeping the canonical record, and giving the topic room to be rewritten later.",
            "A blog with 40 sharp posts outperforms a blog with 400 thin ones. A recycle period is how you keep the ratio honest.",
        ]),
    },
    {
        title: "Small Automations, Compounding Results",
        category: "Automation",
        tags: "workflow,productivity",
        status: "published",
        cover: "pink",
        publishedDaysAgo: 2,
        views: 420,
        excerpt: "Three tiny automations that gave us a full extra publishing day every week.",
        content: body("Small Automations, Compounding Results", [
            "The best automation is the one you stop noticing. It does not need a dashboard. It needs to run.",
            "Start with the boring part: image resizing, canonical tags, social snippets. Then automate the interesting part last.",
        ]),
    },
    {
        title: "Draft: Heuristics for a Better Headline",
        category: "Growth",
        tags: "copywriting,headlines",
        status: "draft",
        cover: "slate",
        publishedDaysAgo: null,
        views: 0,
        excerpt: "Working notes on headline testing — numbers, tension, specificity.",
        content: body("Heuristics for a Better Headline", [
            "A headline is a promise with a deadline. If the first paragraph does not pay it back, the promise was a lie.",
        ]),
    },
    {
        title: "Draft: Our Stack in 2027",
        category: "Engineering",
        tags: "stack,roadmap",
        status: "draft",
        cover: "blue",
        publishedDaysAgo: null,
        views: 0,
        excerpt: "Early notes on where we are taking the publishing stack next year.",
        content: body("Our Stack in 2027", ["A living document. Everything here is negotiable until we ship it."]),
    },
    {
        title: "How We Think About Editorial Calendars",
        category: "Strategy",
        tags: "calendar,planning",
        status: "scheduled",
        cover: "violet",
        publishedDaysAgo: null,
        scheduledInDays: 3,
        views: 0,
        excerpt: "A calendar is a promise to your future self. Treat it with the same respect as a deadline.",
        content: body("How We Think About Editorial Calendars", [
            "The calendar is the contract between the writer and the reader. Break it often enough and the reader stops checking.",
        ]),
    },
    {
        title: "The Case for Writing in Public",
        category: "Growth",
        tags: "writing,community",
        status: "scheduled",
        cover: "orange",
        publishedDaysAgo: null,
        scheduledInDays: 6,
        views: 0,
        excerpt: "Notes from a year of publishing drafts and half-formed ideas to a small audience.",
        content: body("The Case for Writing in Public", [
            "Publishing early is a commitment device. It also makes the feedback loop measurable instead of theoretical.",
        ]),
    },
    {
        title: "A Teardown of 20 Landing Pages",
        category: "Analytics",
        tags: "landing pages,teardown",
        status: "recycled",
        cover: "teal",
        publishedDaysAgo: 58,
        views: 5240,
        excerpt: "What the highest-converting pages had in common — and what the rest were missing.",
        content: body("A Teardown of 20 Landing Pages", [
            "Twenty pages, four patterns, one conclusion: the strongest pages answered three questions above the fold.",
        ]),
    },
    {
        title: "Why Your Blog Needs a Retire Button",
        category: "Strategy",
        tags: "archive,workflow",
        status: "recycled",
        cover: "slate",
        publishedDaysAgo: 74,
        views: 1860,
        excerpt: "Content debt is real. Here is how to schedule the paydown.",
        content: body("Why Your Blog Needs a Retire Button", [
            "Every post you keep live is a maintenance contract you signed with your future self.",
        ]),
    },
    {
        title: "Syndication Without Duplicate Content",
        category: "Automation",
        tags: "syndication,seo",
        status: "published",
        cover: "indigo",
        publishedDaysAgo: 21,
        views: 2400,
        excerpt: "Canonical tags, delay windows and the 48-hour rule we use for every cross-post.",
        content: body("Syndication Without Duplicate Content", [
            "Always let the canonical post index first. Wait, then syndicate. Never the other way around.",
        ]),
    },
];

const LINKED_APPS = [
    { platform: "WordPress", account: "blogflow.wordpress.com", status: "connected", auto_publish: 1 },
    { platform: "Medium", account: "@blogflow", status: "connected", auto_publish: 1 },
    { platform: "Dev.to", account: "blogflow-dev", status: "connected", auto_publish: 1 },
    { platform: "LinkedIn", account: "BlogFlow Inc.", status: "connected", auto_publish: 0 },
    { platform: "Ghost", account: "team.blogflow.app", status: "attention", auto_publish: 1 },
    { platform: "Hashnode", account: "vignesh.hashnode.dev", status: "disconnected", auto_publish: 0 },
];

const MCP_SERVERS = [
    {
        name: "Filesystem",
        transport: "stdio",
        endpoint: "npx @modelcontextprotocol/server-filesystem ~/posts",
        tools: "read_file,write_file,list_directory",
        enabled: 1,
        last_ping_at: ago(0, 1),
    },
    {
        name: "Post Insights",
        transport: "http",
        endpoint: "https://mcp.blogflow.app/insights",
        tools: "get_post_metrics,suggest_topic",
        enabled: 1,
        last_ping_at: ago(0, 3),
    },
    {
        name: "Web Research",
        transport: "sse",
        endpoint: "https://mcp.research.tools/sse",
        tools: "search_web,fetch_page,summarise",
        enabled: 0,
        last_ping_at: ago(6),
    },
];

export function seed() {
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(DEMO_EMAIL);
    if (existing) return { created: false, userId: existing.id };

    const now = nowIso();
    const info = db
        .prepare("INSERT INTO users (name, email, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)")
        .run("Vignesh R", DEMO_EMAIL, hashPassword(DEMO_PASSWORD), now, null);
    const userId = Number(info.lastInsertRowid);

    db.prepare(
        `INSERT INTO password_policy (user_id, min_length, require_upper, require_lower, require_number, require_symbol, expiry_days, password_changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
        userId,
        DEFAULT_POLICY.min_length,
        DEFAULT_POLICY.require_upper,
        DEFAULT_POLICY.require_lower,
        DEFAULT_POLICY.require_number,
        DEFAULT_POLICY.require_symbol,
        90,
        now,
    );

    db.prepare(
        "INSERT INTO api_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at) VALUES (?, ?, ?, ?, ?)",
    ).run(userId, 30, 1, 3, now);

    const insertPost = db.prepare(
        `INSERT INTO posts (id, user_id, title, slug, excerpt, content, category, tags, cover, status, author, views, word_count,
            created_at, updated_at, published_at, unpublish_at, recycled_at, sync_platforms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const post of POSTS) {
        const publishedAt = post.publishedDaysAgo != null ? ago(post.publishedDaysAgo) : null;
        const unpublishAt =
            post.status === "published" && publishedAt
                ? new Date(new Date(publishedAt).getTime() + 30 * DAY).toISOString()
                : null;
        const scheduledAt = post.scheduledInDays != null ? ahead(post.scheduledInDays) : null;
        insertPost.run(
            newId("post"),
            userId,
            post.title,
            slugify(post.title),
            post.excerpt,
            post.content,
            post.category,
            post.tags,
            post.cover,
            post.status,
            "Vignesh R",
            post.views,
            post.content.split(/\s+/).length,
            post.publishedDaysAgo != null ? publishedAt : ago(3),
            publishedAt || now,
            scheduledAt || publishedAt,
            unpublishAt,
            post.status === "recycled" ? ago(2) : null,
            post.status === "published" ? "WordPress,Medium,Dev.to" : "",
        );
    }

    const insertApp = db.prepare(
        "INSERT INTO linked_applications (id, user_id, platform, account, status, auto_publish, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    LINKED_APPS.forEach((app, index) => {
        insertApp.run(newId("app"), userId, app.platform, app.account, app.status, app.auto_publish, ago(40 - index * 3));
    });

    const insertMcp = db.prepare(
        "INSERT INTO mcp_servers (id, user_id, name, transport, endpoint, tools, enabled, created_at, last_ping_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    MCP_SERVERS.forEach((server, index) => {
        insertMcp.run(newId("mcp"), userId, server.name, server.transport, server.endpoint, server.tools, server.enabled, ago(30 - index), server.last_ping_at);
    });

    const insertKey = db.prepare(
        "INSERT INTO api_keys (id, user_id, name, prefix, secret_hash, scopes, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const keySpecs = [
        { name: "Production publisher", scopes: "posts:write,posts:read,media:write", created: 16, expires: 14, revoked: null },
        { name: "CI sync worker", scopes: "posts:read,settings:read", created: 25, expires: 5, revoked: null },
        { name: "Old Zapier hook", scopes: "posts:write", created: 75, expires: -15, revoked: null },
        { name: "Notebook import", scopes: "posts:write", created: 40, expires: 20, revoked: ago(12) },
    ];
    for (const spec of keySpecs) {
        const { prefix, secret } = createApiSecret();
        insertKey.run(newId("key"), userId, spec.name, prefix, sha256(secret), spec.scopes, ago(spec.created), ahead(spec.expires), spec.revoked);
    }

    const insertActivity = db.prepare(
        "INSERT INTO activity (user_id, kind, message, post_id, created_at) VALUES (?, ?, ?, ?, ?)",
    );
    insertActivity.run(userId, "published", "Published “Small Automations, Compounding Results” to 3 platforms.", null, ago(2));
    insertActivity.run(userId, "recycled", "“A Teardown of 20 Landing Pages” reached its 30-day recycle period and was archived.", null, ago(4));
    insertActivity.run(userId, "mcp", "Post Insights MCP server answered 42 tool calls.", null, ago(5));
    insertActivity.run(userId, "apikey", "API key “CI sync worker” enters rotation in 5 days.", null, ago(6));
    insertActivity.run(userId, "linked", "Ghost connection needs re-authentication.", null, ago(7));

    db.prepare(
        "INSERT INTO settings_audit (user_id, section, summary, created_at) VALUES (?, ?, ?, ?)",
    ).run(userId, "recycle", "Recycle period set to 30 days · auto-recycle on", ago(18));

    return { created: true, userId };
}

export { slugify };
