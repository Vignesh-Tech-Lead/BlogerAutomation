import { decryptCredential } from "./security.js";

/**
 * Calls a linked application.
 *
 * Three protocols are understood: Forem (dev.to and self-hosted instances, with
 * an `api-key` header and a versioned accept header — https://developers.forem.com/api),
 * Mataroa (Bearer token, `published_at` decides visibility) and Qiita (Bearer
 * token, `/api/v2/items`, no draft state — https://qiita.com/api/v2/docs).
 * Each protocol keeps its own small client at the foot of this file; the exported
 * functions dispatch on the application's `api` object.
 */

const REQUEST_TIMEOUT_MS = 8000;

export const normaliseBaseUrl = (input) => {
    const url = new URL(String(input).trim());
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/+$/, "");
};

/** Resolve a documented path (`/api/users/me`) against the application base URL. */
const resolve = (baseUrl, path) => `${baseUrl.replace(/\/+$/, "")}${path}`;

const describe = (status, body) => {
    if (!status) return body;
    const detail = body ? ` — ${body}` : "";
    switch (status) {
        case 401:
        case 403:
            return `The application rejected the API key (${status})${detail}`;
        case 404:
            return `The API endpoint was not found (${status})${detail}`;
        case 422:
            return `The application rejected the payload (422)${detail}`;
        case 429:
            return `Rate limited by the application (429)${detail}`;
        default:
            return `The application answered ${status}${detail}`;
    }
};

const request = async ({ url, method, apiKey, keyHeader, accept, body }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            method,
            headers: {
                accept,
                [keyHeader]: apiKey,
                ...(body ? { "content-type": "application/json" } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal,
            redirect: "follow",
        });
        const text = await response.text();
        let payload = null;
        try {
            payload = text ? JSON.parse(text) : null;
        } catch {
            payload = null;
        }
        return { ok: response.ok, status: response.status, payload, text };
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Prove that a key can actually use the application: `GET /api/users/me` with
 * the key. Returns a small, user-facing result — never the key itself.
 */
export async function testApplication({ url, apiKey, api, settings }) {
    const mcp = api ?? {};
    if (isMataroa(mcp)) {
        try {
            return await testMataroa({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp });
        } catch {
            return { ok: false, status: 0, message: "The application URL is not a valid address." };
        }
    }
    if (isQiita(mcp)) {
        try {
            return await testQiita({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp });
        } catch {
            return { ok: false, status: 0, message: "The application URL is not a valid address." };
        }
    }
    if (isOutrank(mcp)) {
        try {
            return await testOutrank({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp, settings });
        } catch {
            return { ok: false, status: 0, message: "The application URL is not a valid address." };
        }
    }
    const accept = mcp.accept ?? "application/vnd.forem.api-v1+json";
    const keyHeader = mcp.key_header ?? "api-key";
    const verify = mcp.verify ?? { method: "GET", path: "/api/users/me" };

    if (!apiKey) {
        return { ok: false, status: 0, message: "No API key stored for this application. Add one and test again." };
    }

    let endpoint;
    try {
        endpoint = resolve(normaliseBaseUrl(url), verify.path);
    } catch {
        return { ok: false, status: 0, message: "The application URL is not a valid address." };
    }

    try {
        const result = await request({ url: endpoint, method: verify.method, apiKey, keyHeader, accept });
        if (!result.ok) {
            return { ok: false, status: result.status, message: describe(result.status, result.text?.slice(0, 160)) };
        }
        const user = result.payload ?? {};
        const who = user.username ? `@${user.username}` : user.name || "the account";
        return {
            ok: true,
            status: result.status,
            message: `Connected as ${who}.`,
            username: user.username ?? null,
            name: user.name ?? null,
            checked_at: new Date().toISOString(),
            endpoint,
        };
    } catch (error) {
        const reason =
            error?.name === "AbortError"
                ? `No answer from ${url} within ${REQUEST_TIMEOUT_MS / 1000}s`
                : "The application could not be reached from this server";
        return { ok: false, status: 0, message: reason, endpoint };
    }
}

/**
 * Publish an article to a linked application.
 *
 * Forem takes `POST /api/articles` with an `article` object and answers with the
 * created article (`id`, `url`, `published`). A draft (`published: false`) is
 * still created remotely, which is why the caller stores the remote id either way.
 */
export async function publishArticle({ url, apiKey, api, settings, article }) {
    const mcp = api ?? {};
    if (isOutrank(mcp)) {
        return publishOutrank({
            baseUrl: normaliseBaseUrl(url),
            apiKey,
            api: mcp,
            settings,
            article,
            published: article.published !== false,
        });
    }
    if (isQiita(mcp)) {
        return publishQiita({
            baseUrl: normaliseBaseUrl(url),
            apiKey,
            api: mcp,
            article,
            published: article.published !== false,
        });
    }
    if (isMataroa(mcp)) {
        // Mataroa takes the post's fields directly, not an `article` wrapper.
        return publishMataroa({
            baseUrl: normaliseBaseUrl(url),
            apiKey,
            api: mcp,
            post: { title: article.title, content: article.body_markdown, excerpt: article.description },
            published: article.published !== false,
        });
    }
    const publish = mcp.publish ?? { method: "POST", path: "/api/articles" };
    const endpoint = resolve(normaliseBaseUrl(url), publish.path);
    const result = await request({
        url: endpoint,
        method: publish.method,
        apiKey,
        keyHeader: mcp.key_header ?? "api-key",
        accept: mcp.accept ?? "application/vnd.forem.api-v1+json",
        body: { article },
    });
    if (!result.ok) throw new Error(describe(result.status, result.text?.slice(0, 160)));
    const created = result.payload ?? {};
    return {
        ...created,
        remote_id: created.id == null ? "" : String(created.id),
        remote_url: created.url || created.canonical_url || "",
    };
}

/**
 * Update an article that is already on the application.
 *
 * This is what an edit to a published post goes through: the copy is reviewed in
 * the composer, and the live article is brought in line with it. Forem wants
 * `PUT /api/articles/:id` with the full `article` object (this is not the same
 * call as unpublishing); Mataroa takes a `PATCH` on the post slug. A 404 means
 * the article is gone from the application, which is worth saying rather than
 * silently republishing a duplicate.
 */
export async function updateArticle({ url, apiKey, api, settings, remoteId, article }) {
    const mcp = api ?? {};
    if (!remoteId) throw new Error("The application has no record of this article, so it cannot be updated.");
    if (isOutrank(mcp)) {
        return updateOutrank({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp, settings, remoteId, article });
    }
    if (isQiita(mcp)) {
        return updateQiita({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp, remoteId, article });
    }
    if (isMataroa(mcp)) {
        return updateMataroa({
            baseUrl: normaliseBaseUrl(url),
            apiKey,
            api: mcp,
            remoteId,
            post: { title: article.title, content: article.body_markdown, excerpt: article.description },
        });
    }
    const path = mcp.update?.path ?? mcp.publish?.path ?? "/api/articles";
    const endpoint = `${resolve(normaliseBaseUrl(url), path)}/${encodeURIComponent(remoteId)}`;
    const result = await request({
        url: endpoint,
        method: mcp.update?.method ?? "PUT",
        apiKey,
        keyHeader: mcp.key_header ?? "api-key",
        accept: mcp.accept ?? "application/vnd.forem.api-v1+json",
        body: { article },
    });
    if (!result.ok) {
        if (result.status === 404) throw new Error("The article no longer exists on the application — remove it here and publish again.");
        throw new Error(describe(result.status, result.text?.slice(0, 160)));
    }
    const updated = result.payload ?? {};
    return {
        ...updated,
        remote_id: updated.id == null ? String(remoteId) : String(updated.id),
        remote_url: updated.url || updated.canonical_url || "",
    };
}

/**
 * Take a published article down again — used when a post is recycled or an
 * article is removed from an application. Forem treats this as "unpublish" and
 * accepts an empty body, which is why no article payload is sent.
 */
export async function unpublishArticle({ url, apiKey, api, settings, remoteId }) {
    const mcp = api ?? {};
    if (isOutrank(mcp)) {
        return unpublishOutrank({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp, settings, remoteId });
    }
    if (isQiita(mcp)) {
        return unpublishQiita({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp, remoteId });
    }
    if (isMataroa(mcp)) {
        return unpublishMataroa({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp, remoteId });
    }
    const path = mcp.publish?.path ?? "/api/articles";
    const endpoint = `${resolve(normaliseBaseUrl(url), path)}/${encodeURIComponent(remoteId)}`;
    const result = await request({
        url: endpoint,
        method: "PUT",
        apiKey,
        keyHeader: mcp.key_header ?? "api-key",
        accept: mcp.accept ?? "application/vnd.forem.api-v1+json",
        body: { article: { published: false } },
    });
    // A 404 means the article is already gone, which is the outcome we wanted.
    if (!result.ok && result.status !== 404) {
        throw new Error(describe(result.status, result.text?.slice(0, 160)));
    }
    return result.payload;
}

export const appApiForKey = (app) => {
    const api = typeof app.api === "string" ? safeParse(app.api) : app.api;
    const key = decryptCredential(app.api_key_encrypted) || "";
    // Non-secret per-application settings (Outrank's product id), stored as JSON.
    const settings = typeof app.settings === "string" ? safeParse(app.settings) : app.settings;
    return { api: api ?? {}, apiKey: key, settings: settings ?? {} };
};

const safeParse = (value) => {
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
};

/* ------------------------------------------------------------------ *
 *  Mataroa
 * ------------------------------------------------------------------ *
 *  https://mataroa.blog/api/docs/ — Bearer auth, JSON bodies, and a trailing
 *  slash on every endpoint. A post is created with POST /api/posts/ and answered
 *  with its slug and public URL; publishing is the presence of `published_at`,
 *  so taking an article down is a PATCH with an empty `published_at`.
 * ------------------------------------------------------------------ */

/**
 * Mataroa is matched by protocol, not by `auth: "bearer"` alone — Qiita also uses
 * a bearer token, and anything else that does would otherwise be sent down the
 * wrong client. The auth check is kept only for hand-configured applications that
 * name no protocol at all.
 */
const isMataroa = (api) => api?.protocol === "mataroa" || (api?.auth === "bearer" && !api?.protocol);

/** Mataroa paths carry the post slug, which the caller learns after publishing. */
const mataroaPath = (api, kind, fallback, remoteId) =>
    String(api?.[kind]?.path ?? fallback).replace(":id", encodeURIComponent(remoteId ?? ""));

const mataroaRequest = async ({ url, method, apiKey, body }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            method,
            headers: {
                accept: "application/json",
                authorization: `Bearer ${apiKey}`,
                ...(body ? { "content-type": "application/json" } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal,
            redirect: "follow",
        });
        const text = await response.text();
        let payload = null;
        try {
            payload = text ? JSON.parse(text) : null;
        } catch {
            payload = null;
        }
        return { ok: response.ok, status: response.status, payload, text };
    } finally {
        clearTimeout(timer);
    }
};

/** `GET /api/posts/` proves the key and says which blog it belongs to. */
async function testMataroa({ baseUrl, apiKey, api }) {
    const endpoint = resolve(baseUrl, mataroaPath(api, "verify", "/api/posts/"));
    try {
        const result = await mataroaRequest({ url: endpoint, method: api?.verify?.method ?? "GET", apiKey });
        if (!result.ok) {
            return { ok: false, status: result.status, message: describe(result.status, result.text?.slice(0, 160)) };
        }
        const list = result.payload?.[api?.verify_list ?? "post_list"] ?? [];
        return {
            ok: true,
            status: result.status,
            message: `Connected — ${Array.isArray(list) ? list.length : 0} post(s) on this blog.`,
            username: null,
            name: baseUrl.replace(/^https?:\/\//, ""),
            checked_at: new Date().toISOString(),
            endpoint,
        };
    } catch (error) {
        const reason =
            error?.name === "AbortError"
                ? `No answer from ${baseUrl} within ${REQUEST_TIMEOUT_MS / 1000}s`
                : "The application could not be reached from this server";
        return { ok: false, status: 0, message: reason, endpoint };
    }
}

/**
 * Create the post. Mataroa has no separate draft, so a publish sets
 * `published_at` (today, per its own example) and an unpublished push omits it.
 */
async function publishMataroa({ baseUrl, apiKey, api, post, published = true }) {
    const endpoint = resolve(baseUrl, mataroaPath(api, "publish", "/api/posts/"));
    const body = {
        title: post.title,
        body: post.content || post.excerpt || post.title,
        ...(published ? { published_at: new Date().toISOString().slice(0, 10) } : {}),
    };
    const result = await mataroaRequest({ url: endpoint, method: api?.publish?.method ?? "POST", apiKey, body });
    if (!result.ok) throw new Error(describe(result.status, result.text?.slice(0, 160)));
    const created = result.payload ?? {};
    return {
        ...created,
        // Mataroa identifies a post by its slug; that is what an update needs.
        remote_id: created.slug ? String(created.slug) : "",
        remote_url: created.url || "",
    };
}

async function unpublishMataroa({ baseUrl, apiKey, api, remoteId }) {
    const endpoint = resolve(baseUrl, mataroaPath(api, "unpublish", "/api/posts/:id/", remoteId));
    const result = await mataroaRequest({
        url: endpoint,
        method: api?.unpublish?.method ?? "PATCH",
        apiKey,
        // An empty published_at is how Mataroa unpublishes a post.
        body: { published_at: "" },
    });
    if (!result.ok && result.status !== 404) throw new Error(describe(result.status, result.text?.slice(0, 160)));
    return result.payload;
}

/**
 * Bring a live Mataroa post in line with an edit. Only the fields that change are
 * sent, so `published_at` (and therefore the post staying public) is untouched.
 */
async function updateMataroa({ baseUrl, apiKey, api, remoteId, post }) {
    const endpoint = resolve(baseUrl, mataroaPath(api, "update", "/api/posts/:id/", remoteId));
    const body = { title: post.title, body: post.content || post.excerpt || post.title };
    const result = await mataroaRequest({ url: endpoint, method: api?.update?.method ?? "PATCH", apiKey, body });
    if (!result.ok) {
        if (result.status === 404) throw new Error("The post no longer exists on Mataroa — remove it here and publish again.");
        throw new Error(describe(result.status, result.text?.slice(0, 160)));
    }
    const updated = result.payload ?? {};
    return {
        ...updated,
        remote_id: updated.slug ? String(updated.slug) : String(remoteId),
        remote_url: updated.url || "",
    };
}

/* ------------------------------------------------------------------ *
 *  Qiita
 * ------------------------------------------------------------------ *
 *  https://qiita.com/api/v2/docs — Bearer auth and JSON bodies. An item is
 *  public as soon as it is created; there is no draft state and no
 *  `published` flag, so taking an article down means deleting the item and an
 *  edit is a PATCH on the same id. Qiita is also strict about tags: an item has
 *  one to five of them, each at most 32 characters.
 * ------------------------------------------------------------------ */

const isQiita = (api) => api?.protocol === "qiita";

/** Paths carry the item id, which the caller learns after the first publish. */
const qiitaPath = (api, kind, fallback, remoteId) =>
    String(api?.[kind]?.path ?? fallback).replace(":id", encodeURIComponent(remoteId ?? ""));

/**
 * Turn a post's tags (and, failing that, its category) into Qiita tag objects.
 * Qiita refuses an item without a tag, so this never returns an empty list when
 * the post has anything at all to name it — and it trims to the documented limit.
 */
export const qiitaTags = (article, api = {}) => {
    const max = Number(api.max_tags) || 5;
    const maxLength = Number(api.max_tag_length) || 32;
    const raw = Array.isArray(article?.tags)
        ? article.tags
        : String(article?.tags ?? "")
              .split(",")
              .map((tag) => tag.trim());
    let names = raw.map((tag) => String(tag).trim()).filter(Boolean);
    if (!names.length && article?.series) names = [String(article.series).trim()];
    if (!names.length && article?.title) names = [String(article.title).slice(0, maxLength)];
    return names.slice(0, max).map((name) => ({ name: name.slice(0, maxLength), versions: [] }));
};

/** The item body Qiita takes — Markdown, a title, and its required tags. */
const qiitaItem = (article, api) => {
    const body = article?.body_markdown || article?.body || article?.description || article?.title || "";
    return {
        title: article?.title || "Untitled",
        body: String(body),
        tags: qiitaTags(article, api),
        // A private item is Qiita's own idea of a draft; it is only ever set by
        // the caller, never inferred from BlogFlow's status.
        ...(article?.private === true ? { private: true } : {}),
    };
};

const qiitaRequest = async ({ url, method, apiKey, body }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            method,
            headers: {
                accept: "application/json",
                authorization: `Bearer ${apiKey}`,
                ...(body ? { "content-type": "application/json" } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal,
            redirect: "follow",
        });
        const text = await response.text();
        let payload = null;
        try {
            payload = text ? JSON.parse(text) : null;
        } catch {
            payload = null;
        }
        return { ok: response.ok, status: response.status, payload, text };
    } finally {
        clearTimeout(timer);
    }
};

/** `GET /api/v2/authenticated_user` proves the token and names the account. */
async function testQiita({ baseUrl, apiKey, api }) {
    const endpoint = resolve(baseUrl, qiitaPath(api, "verify", "/api/v2/authenticated_user"));
    try {
        const result = await qiitaRequest({ url: endpoint, method: api?.verify?.method ?? "GET", apiKey });
        if (!result.ok) {
            return { ok: false, status: result.status, message: describe(result.status, result.text?.slice(0, 160)) };
        }
        const user = result.payload ?? {};
        const who = user.id ? `@${user.id}` : user.name || "the account";
        const items = Number.isFinite(user.items_count) ? ` — ${user.items_count} item(s) published.` : "";
        return {
            ok: true,
            status: result.status,
            message: `Connected as ${who}${items}`,
            username: user.id ?? null,
            name: user.name ?? null,
            checked_at: new Date().toISOString(),
            endpoint,
        };
    } catch (error) {
        const reason =
            error?.name === "AbortError"
                ? `No answer from ${baseUrl} within ${REQUEST_TIMEOUT_MS / 1000}s`
                : "The application could not be reached from this server";
        return { ok: false, status: 0, message: reason, endpoint };
    }
}

/** Create the item; it is public immediately, and answers with its id and URL. */
async function publishQiita({ baseUrl, apiKey, api, article, published = true }) {
    const endpoint = resolve(baseUrl, qiitaPath(api, "publish", "/api/v2/items"));
    const item = qiitaItem(article, api);
    // Qiita has no draft state: an article that must not go live yet is created
    // private, which is the closest thing it offers.
    if (!published) item.private = true;
    const result = await qiitaRequest({ url: endpoint, method: api?.publish?.method ?? "POST", apiKey, body: item });
    if (!result.ok) throw new Error(describe(result.status, result.text?.slice(0, 160)));
    const created = result.payload ?? {};
    return {
        ...created,
        remote_id: created.id == null ? "" : String(created.id),
        remote_url: created.url || "",
    };
}

/** Bring a live item in line with an edit — title, body and tags, in place. */
async function updateQiita({ baseUrl, apiKey, api, remoteId, article }) {
    const endpoint = resolve(baseUrl, qiitaPath(api, "update", "/api/v2/items/:id", remoteId));
    const result = await qiitaRequest({
        url: endpoint,
        method: api?.update?.method ?? "PATCH",
        apiKey,
        body: qiitaItem(article, api),
    });
    if (!result.ok) {
        if (result.status === 404) throw new Error("The item no longer exists on Qiita — remove it here and publish again.");
        throw new Error(describe(result.status, result.text?.slice(0, 160)));
    }
    const updated = result.payload ?? {};
    return {
        ...updated,
        remote_id: updated.id == null ? String(remoteId) : String(updated.id),
        remote_url: updated.url || "",
    };
}

/**
 * Take an item down. Qiita has no unpublished-but-present state, so this deletes
 * the item; a 404 means it is already gone, which is the outcome we wanted.
 */
async function unpublishQiita({ baseUrl, apiKey, api, remoteId }) {
    if (!remoteId) return null;
    const endpoint = resolve(baseUrl, qiitaPath(api, "unpublish", "/api/v2/items/:id", remoteId));
    const result = await qiitaRequest({ url: endpoint, method: api?.unpublish?.method ?? "DELETE", apiKey });
    if (!result.ok && result.status !== 404) throw new Error(describe(result.status, result.text?.slice(0, 160)));
    return result.payload;
}

/* ------------------------------------------------------------------ *
 *  Outrank
 * ------------------------------------------------------------------ *
 *  https://www.outrank.so/docs/api — everything lives under
 *  /api/agent/v1 on the Outrank host, Bearer `outr_live_…` keys, and writes are
 *  scoped to a **product**. A post is created with POST /articles (and goes to the
 *  product's CMS immediately with `publish: true`); an edited article is pushed to
 *  the CMS with POST /articles/:id/sync, which updates the existing post instead
 *  of adding a second one. There is no unpublish call, so a takedown deletes the
 *  article — which also removes it from the connected CMS.
 * ------------------------------------------------------------------ */

const isOutrank = (api) => api?.protocol === "outrank";

/** Outrank paths carry the article id, and all of them sit under the base path. */
const outrankPath = (api, kind, fallback, remoteId) =>
    `${api?.base_path ?? "/api/agent/v1"}${String(api?.[kind]?.path ?? fallback).replace(":id", encodeURIComponent(remoteId ?? ""))}`;

/** Every Outrank write needs the product; say so plainly instead of sending nothing. */
const outrankProduct = (settings) => {
    const productId = String(settings?.product_id ?? "").trim();
    if (!productId) {
        throw new Error("This Outrank application has no product id — add one in Edit, then publish again.");
    }
    return productId;
};

/** Outrank takes HTML, so the post's Markdown is converted conservatively. */
const outrankHtml = (markdown) => {
    const source = String(markdown ?? "").trim();
    if (!source) return "";
    // Already HTML (an imported post, or a body the editor stored as HTML).
    if (/<(p|h[1-6]|ul|ol|blockquote|pre|div|img|table)[\s>]/i.test(source)) return source;
    const inline = (text) =>
        text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
            .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
            .replace(/`([^`]+)`/g, "<code>$1</code>");
    const blocks = source.split(/\n{2,}/);
    const rendered = blocks.map((block) => {
        const lines = block.split("\n");
        const heading = /^(#{1,6})\s+(.*)$/.exec(lines[0]);
        if (heading && lines.length === 1) {
            const level = heading[1].length;
            return `<h${level}>${inline(heading[2])}</h${level}>`;
        }
        if (lines.every((line) => /^\s*[-*]\s+/.test(line))) {
            const items = lines.map((line) => `<li>${inline(line.replace(/^\s*[-*]\s+/, ""))}</li>`).join("");
            return `<ul>${items}</ul>`;
        }
        if (/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.test(block.trim())) {
            const image = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.exec(block.trim());
            return `<p><img src="${image[2]}" alt="${image[1]}" /></p>`;
        }
        return `<p>${lines.map(inline).join("<br />")}</p>`;
    });
    return rendered.join("\n");
};

const outrankRequest = async ({ url, method, apiKey, body }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            method,
            headers: {
                accept: "application/json",
                authorization: `Bearer ${apiKey}`,
                ...(body ? { "content-type": "application/json" } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal,
            redirect: "follow",
        });
        const text = await response.text();
        let payload = null;
        try {
            payload = text ? JSON.parse(text) : null;
        } catch {
            payload = null;
        }
        return { ok: response.ok, status: response.status, payload, text };
    } finally {
        clearTimeout(timer);
    }
};

/** Outrank wraps answers in `{ ok, data }`; unwrap it and keep the rest. */
const outrankData = (payload) => {
    if (!payload || typeof payload !== "object") return {};
    return payload.data && typeof payload.data === "object" ? payload.data : payload;
};

/** /auth/whoami proves the key and says which organization and how much credit is left. */
async function testOutrank({ baseUrl, apiKey, api, settings }) {
    const endpoint = resolve(baseUrl, outrankPath(api, "verify", "/auth/whoami"));
    try {
        const result = await outrankRequest({ url: endpoint, method: api?.verify?.method ?? "GET", apiKey });
        if (!result.ok) {
            return { ok: false, status: result.status, message: describe(result.status, result.text?.slice(0, 160)) };
        }
        const data = outrankData(result.payload);
        const org = data.organization ?? {};
        const who = data.user?.email || (org.id ? `organization ${String(org.id).slice(0, 8)}` : "the organization");
        const credits = Number.isFinite(org.article_credits_remaining)
            ? ` — ${org.article_credits_remaining} article credit(s) left.`
            : ".";
        // The key alone is not enough to publish: say whether the product is set.
        const productId = String(settings?.product_id ?? "").trim();
        const productNote = productId ? "" : " Add a product id before publishing.";
        return {
            ok: true,
            status: result.status,
            message: `Connected to ${who}${credits}${productNote}`,
            username: data.user?.email ?? null,
            name: org.id ? String(org.id) : null,
            checked_at: new Date().toISOString(),
            endpoint,
        };
    } catch (error) {
        const reason =
            error?.name === "AbortError"
                ? `No answer from ${baseUrl} within ${REQUEST_TIMEOUT_MS / 1000}s`
                : "The application could not be reached from this server";
        return { ok: false, status: 0, message: reason, endpoint };
    }
}

/** The article body Outrank takes — title, HTML, and the SEO fields it echoes. */
const outrankArticle = (article, published) => ({
    title: article?.title || "Untitled",
    content_html: outrankHtml(article?.body_markdown),
    ...(article?.description ? { meta_description: String(article.description).slice(0, 250) } : {}),
    ...(published ? { publish: true } : {}),
});

/** Create the article (and, for a publish, send it to the CMS in the same call). */
async function publishOutrank({ baseUrl, apiKey, api, settings, article, published = true }) {
    const productId = outrankProduct(settings);
    const endpoint = resolve(baseUrl, outrankPath(api, "publish", "/articles"));
    const result = await outrankRequest({
        url: endpoint,
        method: api?.publish?.method ?? "POST",
        apiKey,
        body: { product_id: productId, ...outrankArticle(article, published) },
    });
    if (!result.ok) throw new Error(describe(result.status, result.text?.slice(0, 160)));
    const created = outrankData(result.payload);
    const id = created.id ?? result.payload?.id ?? "";
    return {
        ...created,
        remote_id: id === "" ? "" : String(id),
        remote_url: created.url || created.cms_url || created.live_url || "",
    };
}

/** Push an edit to the CMS — /sync updates the existing post, it does not add one. */
async function updateOutrank({ baseUrl, apiKey, api, settings, remoteId, article }) {
    const productId = outrankProduct(settings);
    const endpoint = resolve(baseUrl, outrankPath(api, "update", "/articles/:id/sync", remoteId));
    const result = await outrankRequest({
        url: endpoint,
        method: api?.update?.method ?? "POST",
        apiKey,
        body: { product_id: productId, article_id: remoteId, ...outrankArticle(article, false) },
    });
    if (!result.ok) {
        if (result.status === 404) throw new Error("The article no longer exists on Outrank — remove it here and publish again.");
        throw new Error(describe(result.status, result.text?.slice(0, 160)));
    }
    const updated = outrankData(result.payload);
    return {
        ...updated,
        remote_id: updated.id == null ? String(remoteId) : String(updated.id),
        remote_url: updated.url || updated.cms_url || updated.live_url || "",
    };
}

/** Outrank has no unpublish, so a takedown deletes the article. */
async function unpublishOutrank({ baseUrl, apiKey, api, settings, remoteId }) {
    if (!remoteId) return null;
    const productId = String(settings?.product_id ?? "").trim();
    const endpoint = resolve(baseUrl, outrankPath(api, "unpublish", "/articles/:id", remoteId));
    const result = await outrankRequest({
        url: `${endpoint}${productId ? `?product_id=${encodeURIComponent(productId)}` : ""}`,
        method: api?.unpublish?.method ?? "DELETE",
        apiKey,
    });
    // Already gone is the outcome we wanted.
    if (!result.ok && result.status !== 404) throw new Error(describe(result.status, result.text?.slice(0, 160)));
    return result.payload;
}

export { isMataroa, isOutrank, isQiita, publishMataroa, publishOutrank, publishQiita, unpublishMataroa, unpublishOutrank, unpublishQiita, testMataroa, testOutrank, testQiita, updateMataroa, updateOutrank, updateQiita };
