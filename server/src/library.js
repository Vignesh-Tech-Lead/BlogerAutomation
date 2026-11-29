/**
 * The application library.
 *
 * A library entry is a known application plus everything needed to reach it: the
 * base URL, how the key travels, and the calls that verify, publish and remove an
 * article. Adding an application from the library only asks for the API key.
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
 */
export const FOREM_ACCEPT = "application/vnd.forem.api-v1+json";

const forem = ({ id, name, url, docs = "https://developers.forem.com/api", description }) => ({
    id,
    name,
    /** Where the API lives — the user may point it at a self-hosted instance. */
    url,
    docs,
    description,
    /** Everything the integration needs to talk to the instance. */
    protocol: "forem",
    api: {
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
const mataroa = ({ id, name, url, description }) => ({
    id,
    name,
    url,
    docs: "https://mataroa.blog/api/docs/",
    description,
    protocol: "mataroa",
    api: {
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

export const APPLICATION_LIBRARY = [
    forem({
        id: "devto",
        name: "DEV Community",
        url: "https://dev.to",
        description: "The largest Forem instance. API keys are created in Settings → Extensions → DEV API Keys.",
    }),
    forem({
        id: "forem",
        name: "Forem (self-hosted)",
        url: "https://forem.com",
        description: "Any community running Forem. Point the URL at your instance and paste a key from its settings.",
    }),
    mataroa({
        id: "mataroa",
        name: "Mataroa",
        url: "https://mataroa.blog",
        description:
            "A minimal personal blog. The API key is in your blog's settings; it publishes with a Bearer token, and each post gets its own URL on <username>.mataroa.blog.",
    }),
];

export const libraryEntry = (id) => APPLICATION_LIBRARY.find((entry) => entry.id === id);
