import { decryptCredential } from "./security.js";

/**
 * Calls a linked application.
 *
 * The only protocol understood today is Forem (dev.to and self-hosted Forem
 * instances), which authenticates with an `api-key` header and, for version 1,
 * a versioned accept header — https://developers.forem.com/api.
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
export async function testApplication({ url, apiKey, api }) {
    const mcp = api ?? {};
    if (isMataroa(mcp)) {
        try {
            return await testMataroa({ baseUrl: normaliseBaseUrl(url), apiKey, api: mcp });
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
export async function publishArticle({ url, apiKey, api, article }) {
    const mcp = api ?? {};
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
export async function updateArticle({ url, apiKey, api, remoteId, article }) {
    const mcp = api ?? {};
    if (!remoteId) throw new Error("The application has no record of this article, so it cannot be updated.");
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
export async function unpublishArticle({ url, apiKey, api, remoteId }) {
    const mcp = api ?? {};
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
    return { api: api ?? {}, apiKey: key };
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

const isMataroa = (api) => api?.auth === "bearer" || api?.protocol === "mataroa";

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

export { isMataroa, publishMataroa, unpublishMataroa, testMataroa, updateMataroa };
