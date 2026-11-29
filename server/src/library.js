/**
 * The application library.
 *
 * BlogFlow publishes to applications that speak the Forem API (dev.to, a
 * self-hosted Forem, or any instance of it). A library entry is a known
 * application plus everything needed to reach it: the base URL, the header name
 * the instance reads the key from, and the versioned accept header. Adding an
 * application from the library only asks for the API key.
 *
 * Reference: https://developers.forem.com/api — version 1 requires
 * `accept: application/vnd.forem.api-v1+json` and an `api-key` header.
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
];

export const libraryEntry = (id) => APPLICATION_LIBRARY.find((entry) => entry.id === id);
