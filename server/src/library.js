/**
 * The application library.
 *
 * A library entry is a known application plus everything needed to reach it: the
 * base URL, its logo, how the key travels, and the calls that verify, publish and
 * remove an article. Adding an application from the library only asks for the API
 * key; everything else comes from the entry.
 *
 * Two protocols are understood:
 *
 *   forem    dev.to and any self-hosted Forem instance.
 *            https://developers.forem.com/api — version 1 needs
 *            `accept: application/vnd.forem.api-v1+json` and an `api-key` header.
 *
 *   mataroa  Mataroa, a small personal-blogging host.
 *            https://mataroa.blog/api/docs/ — `Authorization: Bearer <key>`,
 *            JSON bodies, every endpoint ends in a slash, and a post is
 *            published by setting `published_at`.
 *
 *   outrank  Outrank (outrank.so), an AI SEO service that publishes to the
 *            connected CMS or its own hosted blog.
 *            https://www.outrank.so/docs/api — `Authorization: Bearer`,
 *            JSON bodies, and every write is scoped to a **product**, so this
 *            entry also asks for the product id.
 *
 *   qiita    Qiita, the Japanese developer community.
 *            https://qiita.com/api/v2/docs — `Authorization: Bearer <token>`,
 *            JSON bodies, no trailing slash, and an article ("item")
 *            that always exists once created: there is no draft flag, so taking
 *            one down is DELETE /api/v2/items/:id.
 */
export const FOREM_ACCEPT = "application/vnd.forem.api-v1+json";

const forem = ({ id, name, url, logo, docs = "https://developers.forem.com/api", description }) => ({
    id,
    name,
    /** Where the API lives — the user may point it at a self-hosted instance. */
    url,
    /** Brand mark, shown wherever the entry is listed. Optional by design. */
    logo: logo ?? null,
    docs,
    description,
    /** Everything the integration needs to talk to the instance. */
    protocol: "forem",
    api: {
        /** Copied into `api` too, so a stored application identifies itself. */
        protocol: "forem",
        accept: FOREM_ACCEPT,
        key_header: "api-key",
        /** Authenticated call that proves the key belongs to an account. */
        verify: { method: "GET", path: "/api/users/me" },
        /** Create an article, the call a publish makes. */
        publish: { method: "POST", path: "/api/articles" },
    },
});

/**
 * Mataroa: one post per article, no draft state of its own — a post with an empty
 * `published_at` is unpublished, so publishing and unpublishing are both a PATCH.
 */
const mataroa = ({ id, name, url, logo, description }) => ({
    id,
    name,
    url,
    logo: logo ?? null,
    docs: "https://mataroa.blog/api/docs/",
    description,
    protocol: "mataroa",
    api: {
        protocol: "mataroa",
        auth: "bearer",
        /** Authenticated call that proves the key: the author's own post list. */
        verify: { method: "GET", path: "/api/posts/" },
        publish: { method: "POST", path: "/api/posts/" },
        update: { method: "PATCH", path: "/api/posts/:id/" },
        unpublish: { method: "PATCH", path: "/api/posts/:id/" },
        /** Reads `post_list` out of the verify answer, for the "connected as" line. */
        verify_list: "post_list",
        /** The field that makes a post public. */
        published_field: "published_at",
    },
});

/**
 * Qiita: access tokens come from https://qiita.com/settings/applications and are
 * sent as a Bearer token. An item is created with POST /api/v2/items and is public
 * the moment it exists, so an update is a PATCH and a takedown is a DELETE — the
 * item lives at /items/<id> on the user's own profile.
 */
const qiita = ({ id, name, url, logo, description }) => ({
    id,
    name,
    url,
    logo: logo ?? null,
    docs: "https://qiita.com/api/v2/docs",
    description,
    protocol: "qiita",
    api: {
        /** Qiita is also a bearer protocol, so the protocol must travel with it. */
        protocol: "qiita",
        auth: "bearer",
        /** Authenticated call that proves the token: the account behind it. */
        verify: { method: "GET", path: "/api/v2/authenticated_user" },
        publish: { method: "POST", path: "/api/v2/items" },
        update: { method: "PATCH", path: "/api/v2/items/:id" },
        unpublish: { method: "DELETE", path: "/api/v2/items/:id" },
        /** Qiita's rule, not ours: at least one tag, at most five, ≤ 32 chars. */
        min_tags: 1,
        max_tags: 5,
        max_tag_length: 32,
    },
});

/**
 * Outrank: a Bearer key (outr_live_…) acts on one organization, but publishing is
 * aimed at a product — the website the article belongs to — so the entry declares
 * one extra setting. An article is created with POST /articles and created already
 * published with `publish: true`; an edit is pushed to the CMS with POST
 * /articles/:id/sync, which updates the existing post instead of adding another.
 * There is no unpublish call, so taking an article down deletes it.
 */
const outrank = ({ id, name, url, logo, description }) => ({
    id,
    name,
    url,
    logo: logo ?? null,
    docs: "https://www.outrank.so/docs/api",
    description,
    protocol: "outrank",
    api: {
        protocol: "outrank",
        auth: "bearer",
        /** Everything lives under this prefix on the Outrank host. */
        base_path: "/api/agent/v1",
        /** Authenticated call that proves the key and names the organization. */
        verify: { method: "GET", path: "/auth/whoami" },
        publish: { method: "POST", path: "/articles" },
        update: { method: "POST", path: "/articles/:id/sync" },
        unpublish: { method: "DELETE", path: "/articles/:id" },
        /** Publishing into a hosted/connected CMS needs a product, not just a key. */
        settings: [
            {
                key: "product_id",
                label: "Product ID",
                placeholder: "8f1c2f7e-1c34-4e63-9a3d-2b7f6d4a9e10",
                helper: "The website the articles are published to. Find it in Outrank, or call GET /products with your key.",
                required: true,
            },
        ],
        verify_detail: "products",
    },
});

export const APPLICATION_LIBRARY = [
    forem({
        id: "devto",
        name: "DEV Community",
        url: "https://dev.to",
        logo: "https://media2.dev.to/dynamic/image/quality=100/https://dev-to-uploads.s3.amazonaws.com/uploads/logos/resized_logo_UQww2soKuUsjaOGNB38o.png",
        description: "The largest Forem instance. API keys are created in Settings → Extensions → DEV API Keys.",
    }),
    forem({
        id: "forem",
        name: "Forem (self-hosted)",
        url: "https://forem.com",
        logo: "https://avatars.githubusercontent.com/u/65030610?s=280&v=4",
        description: "Any community running Forem. Point the URL at your instance and paste a key from its settings.",
    }),
    mataroa({
        id: "mataroa",
        name: "Mataroa",
        url: "https://mataroa.blog",
        logo: "https://avatars.githubusercontent.com/u/103937340?s=280&v=4",
        description:
            "A minimal personal blog. The API key is in your blog's settings; it publishes with a Bearer token, and each post gets its own URL on <username>.mataroa.blog.",
    }),
    outrank({
        id: "outrank",
        name: "Outrank",
        url: "https://www.outrank.so",
        logo: "https://www.google.com/s2/favicons?domain=outrank.so&sz=128",
        description:
            "AI SEO publishing. Create a key under API Keys as an organization admin, then name the product that articles belong to — Outrank pushes the post to that product's CMS or hosted blog.",
    }),
    qiita({
        id: "qiita",
        name: "Qiita",
        url: "https://qiita.com",
        logo: "https://qiita-organization-images.imgix.net/https%3A%2F%2Fs3-ap-northeast-1.amazonaws.com%2Fqiita-organization-image%2F8a300238df784c9fc4e0683bc2141b3c8c5b7b58%2Foriginal.jpg%3F1638286473?ixlib=rb-4.1.1&auto=compress%2Cformat&s=76a2b7fbba50e6e9e82bcdbcdd99eced",
        description:
            "The Japanese developer community. Create a token at Settings → Applications with the write_qiita scope; every item needs at least one tag, so a post without tags is filed under its category.",
    }),
];

export const libraryEntry = (id) => APPLICATION_LIBRARY.find((entry) => entry.id === id);
