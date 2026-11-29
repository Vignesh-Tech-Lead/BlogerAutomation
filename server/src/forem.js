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
 * Take a published article down again — used when a post is recycled or an
 * article is removed from an application. Forem treats this as "unpublish" and
 * accepts an empty body, which is why no article payload is sent.
 */
export async function unpublishArticle({ url, apiKey, api, remoteId }) {
    const mcp = api ?? {};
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
