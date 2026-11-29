export type User = {
    id: number;
    name: string;
    email: string;
    createdAt: string;
    lastLoginAt: string | null;
};

export type Invite = {
    id: string;
    email: string;
    status: string;
    invited_at: string;
};

/** Publishing policy: how long a post stays live on the application it went to. */
export type PublishSettings = {
    user_id?: number;
    recycle_period_days: number;
    auto_recycle_enabled: number;
    grace_period_days: number;
    updated_at?: string;
};

/** A rotation window an API key can be given. `days: null` means never. */
export type RotationChoice = {
    id: "1w" | "1m" | "3m" | "6m" | "1y" | "never";
    label: string;
    days: number | null;
    months?: number;
};

/** API-side settings. Deliberately has no recycle period. */
export type ApiSettings = {
    user_id?: number;
    /** The window new keys are created with. */
    rotation: string;
    /** Days in that window; null for "never". */
    rotation_days: number | null;
    choices: RotationChoice[];
    updated_at?: string;
};

/** The workspace's public base URL (its Vercel deployment). */
export type ApiEndpoint = {
    baseUrl: string;
    mcpUrl: string;
    source: "configured" | "request";
};

export type PostStatus = "draft" | "scheduled" | "published" | "recycled";

export type Post = {
    id: string;
    title: string;
    slug: string;
    excerpt: string;
    content: string;
    category: string;
    tags: string[];
    cover: string;
    status: PostStatus;
    author: string;
    views: number;
    word_count: number;
    created_at: string;
    updated_at: string;
    published_at: string | null;
    unpublish_at: string | null;
    recycled_at: string | null;
    sync_platforms: string[];
    days_left: number | null;
    scheduled_at: string | null;
    /** Milliseconds until a scheduled post goes out (negative once due). */
    scheduled_in_ms: number | null;
};

/** One attempt to put a post on a linked application. */
export type PublishAttempt = {
    app_id: string;
    app: string;
    ok: boolean;
    message: string;
    url?: string;
    remote_id?: string;
};

/** The answer to a publish: which applications took the post, and which refused. */
export type PublishReport = {
    results: PublishAttempt[];
    synced: string[];
    failed: { app: string; message: string }[];
};

/** Where a post currently lives, per application. */
export type PublishRecord = {
    app_id: string;
    app_name: string;
    remote_id: string | null;
    remote_url: string | null;
    sync_mode: "auto" | "manual";
    ok: number;
    message: string;
    created_at: string;
    unpublished_at: string | null;
};

/**
/** What the server did with an uploaded image. */
export type StoredImage = {
    url: string;
    alt: string;
    /** `storage` = Supabase Storage, `inline` = data URL, `link` = an existing URL. */
    stored: "storage" | "inline" | "link";
    bytes: number | null;
    width?: number | null;
    height?: number | null;
    markdown: string;
};

export type ImageStatus = {
    storage: "supabase" | "inline";
    bucket: string;
    max_upload_bytes: number;
    max_inline_bytes: number;
    types: string[];
    note: string;
};

/** The applications whose live copy an edit refreshed. */
export type LiveUpdate = {
    updated: string[];
    failed: { app: string; message: string }[];
};

/**
 * How to talk to a linked application. Forem sends a versioned `accept` and an
 * `api-key` header; Mataroa sends `Authorization: Bearer <key>` and addresses one
 * post by its slug. Only the fields a protocol uses are present.
 */
export type AppProtocol = {
    /** Forem only: the versioned media type the instance expects. */
    accept?: string;
    /** Header that carries the key on a Forem instance (`api-key`). */
    key_header?: string;
    /** Set to `"bearer"` when the key travels as `Authorization: Bearer <key>`. */
    auth?: "bearer";
    verify: { method: string; path: string };
    publish: { method: string; path: string };
    update?: { method: string; path: string };
    unpublish?: { method: string; path: string };
    /** Response key that holds the list read by the verify call (Mataroa: `post_list`). */
    verify_list?: string;
    /** Field that makes a post public (Mataroa: `published_at`). */
    published_field?: string;
    /** Tag rules the application enforces (Qiita: 1–5 tags, 32 characters each). */
    min_tags?: number;
    max_tags?: number;
    max_tag_length?: number;
    /**
     * Extra non-secret settings an entry needs before it can publish — Outrank
     * needs the product id the articles belong to.
     */
    settings?: AppSettingField[];
};

/** One extra field a library entry asks for alongside the API key. */
export type AppSettingField = {
    key: string;
    label: string;
    placeholder?: string;
    helper?: string;
    required?: boolean;
};

/** An application in the library — configured by its API key alone. */
export type LibraryApplication = {
    id: string;
    name: string;
    url: string;
    /** Brand mark URL; absent when an entry has none (the UI shows its initial). */
    logo?: string | null;
    docs: string;
    description: string;
    protocol: string;
    api: AppProtocol;
};

/** Result of proving a key against the application. */
export type AppTest = {
    ok: boolean;
    status: number;
    message: string;
    username?: string | null;
    name?: string | null;
    checked_at?: string;
    endpoint?: string;
};

/** An application the workspace publishes to. */
export type LinkedApp = {
    id: string;
    /** Display name, or the library name. */
    name: string;
    /** Where the application lives. */
    url: string;
    /** Library entry it came from ("" when configured by hand). */
    library_id: string;
    /** Protocol metadata used for test + publish. */
    api: AppProtocol | string | null;
    /** Masked hint of the stored API key, e.g. "••••7f2a". Never the key. */
    api_key_hint: string;
    status: "connected" | "attention" | "disconnected";
    auto_publish: number;
    last_checked_at: string | null;
    last_status: string;
    last_message: string;
    /** Non-secret per-application settings (Outrank: `{ product_id }`). */
    settings?: Record<string, string> | string;
    created_at: string;
};

export type McpServer = {
    id: string;
    name: string;
    transport: "stdio" | "http" | "sse";
    endpoint: string;
    tools: string;
    enabled: number;
    created_at: string;
    last_ping_at: string | null;
};

/** A client (ChatGPT, Claude, …) that signed in to the MCP endpoint via OAuth. */
export type McpClient = {
    id: string;
    client_id: string;
    client_name: string;
    scope: string;
    access_expires_at: string;
    refresh_expires_at: string;
    created_at: string;
};

/** An OAuth client made by hand in Settings (used when ChatGPT's DCR is unavailable). */
export type McpOAuthClient = {
    client_id: string;
    client_name: string;
    redirect_uris: string;
    user_defined: boolean;
    has_secret: boolean;
    created_at: string;
};

export type ApiKey = {
    id: string;
    name: string;
    prefix: string;
    scopes: string;
    created_at: string;
    /** null when the key was created with "Never". */
    expires_at: string | null;
    revoked_at: string | null;
    /** Whole days until the key is due; null when it never expires. */
    days_left: number | null;
    never_expires: boolean;
    /** The window this key was issued with, e.g. "1m", "3m" or "never". */
    rotation: string;
    state: "active" | "rotating" | "expired" | "revoked";
};

export type ActivityItem = {
    id: number;
    kind: string;
    message: string;
    post_id: string | null;
    created_at: string;
};

export type Overview = {
    user: User;
    settings: PublishSettings;
    stats: {
        posts: number;
        views: number;
        words: number;
        published: number;
        drafts: number;
        scheduled: number;
        recycled: number;
        linkedApps: number;
        activeKeys: number;
        mcpServers: number;
        needsAttention: number;
    };
    sweep: { recycled: { id: string; title: string }[]; upcoming: Post[] };
    trend: { date: string; label: string; published: number; recycled: number; views: number }[];
    categories: { category: string; total: number; views: number }[];
    activity: ActivityItem[];
    upcoming: Post[];
    recentPosts: Post[];
};

export class ApiError extends Error {
    status: number;
    failures?: string[];
    /**
     * Operator-facing diagnostics from the server: the underlying cause
     * (`reason`), the database it tried to reach (`connection`) and any
     * `missing` variable. Rendered on the sign-in page while setup is unfinished.
     */
    detail?: string;
    reason?: string;
    connection?: { host: string; port: string; database: string; user: string; fallbackUsed?: boolean };
    missing?: string | string[];

    constructor(message: string, status: number, failures?: string[], extra: Partial<ApiError> = {}) {
        super(message);
        this.status = status;
        this.failures = failures;
        Object.assign(this, extra);
    }
}

let unauthorizedHandler: (() => void) | null = null;
export const onUnauthorized = (handler: () => void) => {
    unauthorizedHandler = handler;
};

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`/api${path}`, {
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            ...(init.headers || {}),
        },
        ...init,
    });
    return readResponse<T>(response);
}

/** Turn one fetch response into a typed payload, or the error the UI shows. */
async function readResponse<T>(response: Response): Promise<T> {
    let payload: any = null;
    const text = await response.text();
    if (text) {
        try {
            payload = JSON.parse(text);
        } catch {
            payload = { error: text };
        }
    }

    if (!response.ok) {
        if (response.status === 401 && unauthorizedHandler) unauthorizedHandler();
        const base = payload?.error || `Request failed (${response.status})`;
        // Server-side setup problems (unset database settings, an unreachable
        // pooler) carry a hint; showing it beats a generic failure.
        const message = payload?.hint ? `${base} ${payload.hint}` : base;
        throw new ApiError(message, response.status, payload?.failures, {
            detail: payload?.detail,
            reason: payload?.reason,
            connection: payload?.connection,
            missing: payload?.missing,
        });
    }
    return payload as T;
}

export const api = {
    login: (email: string, password: string) =>
        request<{ user: User; token: string }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
    logout: () => request<{ ok: true }>("/auth/logout", { method: "POST" }),
    me: () => request<{ user: User }>("/auth/me"),
    health: () =>
        request<{
            ok: boolean;
            error?: string;
            hint?: string;
            detail?: string;
            reason?: string;
            missing?: string | string[];
            connection?: { host: string; port: string; database: string; user: string };
        }>("/health"),
    authStatus: () =>
        request<{ provider: string; configured: boolean; invites: boolean; registration: boolean }>("/auth/status"),

    overview: () => request<Overview>("/overview"),

    posts: (params: { status?: string; search?: string; category?: string } = {}) => {
        const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value) as string[][]).toString();
        return request<{ posts: Post[] }>(`/posts${query ? `?${query}` : ""}`);
    },
    createPost: (body: Partial<Post>) => request<{ post: Post }>("/posts", { method: "POST", body: JSON.stringify(body) }),
    /** Save an edit. A live copy on an application is updated there too. */
    updatePost: (id: string, body: Partial<Post>) =>
        request<{ post: Post; live_update: LiveUpdate | null }>(`/posts/${id}`, { method: "PUT", body: JSON.stringify(body) }),
    /** What this deployment does with an uploaded image (Storage, or inlined). */
    imageStatus: () => request<ImageStatus>("/images/status"),
    /**
     * Store an image from a File: the bytes go up as the request body, not as
     * base64 inside JSON, so a several-megabyte photo is one clean request.
     */
    uploadFile: async (file: File) => {
        const response = await fetch("/api/images", {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": file.type || "application/octet-stream",
                "x-file-name": encodeURIComponent(file.name),
            },
            body: file,
        });
        return readResponse<{ image: StoredImage }>(response);
    },
    /** Store an image given as a data URL (a paste, or a client that has no blob). */
    uploadImage: (body: { data_url: string; name?: string }) =>
        request<{ image: StoredImage }>("/images/base64", { method: "POST", body: JSON.stringify(body) }),
    /** Validate an image that already lives on the web. */
    linkImage: (body: { url: string; alt?: string }) =>
        request<{ image: StoredImage }>("/images/link", { method: "POST", body: JSON.stringify(body) }),
    /** Publish locally and push to every application set to receive posts. */
    publishPost: (id: string) => request<{ post: Post; publish: PublishReport }>(`/posts/${id}/publish`, { method: "POST" }),
    /** Keep the draft and publish it when the date arrives. */
    schedulePost: (id: string, scheduledAt: string) =>
        request<{ post: Post }>(`/posts/${id}/schedule`, { method: "POST", body: JSON.stringify({ scheduled_at: scheduledAt }) }),
    cancelSchedule: (id: string) => request<{ post: Post }>(`/posts/${id}/schedule`, { method: "DELETE" }),
    publishNow: (id: string) => request<{ post: Post }>(`/posts/${id}/publish-now`, { method: "POST" }),
    /** Send this post to one application now. */
    sendToApplication: (postId: string, appId: string) =>
        request<{ result: PublishAttempt; publish: PublishRecord[] }>(`/posts/${postId}/publish/${appId}`, { method: "POST" }),
    /** Take this post down from one application. */
    removeFromApplication: (postId: string, appId: string) =>
        request<{ ok: boolean; publish: PublishRecord[] }>(`/posts/${postId}/publish/${appId}`, { method: "DELETE" }),
    post: (id: string) => request<{ post: Post; publish: PublishRecord[] }>(`/posts/${id}`),
    recyclePost: (id: string) => request<{ post: Post; publish: { results: { app: string; ok: boolean; message?: string }[] } }>(
        `/posts/${id}/recycle`,
        { method: "POST" },
    ),
    restorePost: (id: string) => request<{ post: Post }>(`/posts/${id}/restore`, { method: "POST" }),
    deletePost: (id: string) => request<{ ok: true }>(`/posts/${id}`, { method: "DELETE" }),

    library: () => request<{ applications: LibraryApplication[] }>("/library"),
    linkedApps: () => request<{ apps: LinkedApp[] }>("/linked-apps"),
    updateLinkedApp: (
        id: string,
        body: Omit<Partial<LinkedApp>, "settings"> & { api_key?: string; settings?: Record<string, string> },
    ) =>
        request<{ app: LinkedApp }>(`/linked-apps/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    addLinkedApp: (body: { name: string; url: string; api_key: string }) =>
        request<{ app: LinkedApp; test: AppTest }>("/linked-apps", { method: "POST", body: JSON.stringify(body) }),
    addLinkedAppFromLibrary: (body: {
        library_id: string;
        api_key: string;
        url?: string;
        settings?: Record<string, string>;
    }) =>
        request<{ app: LinkedApp; test: AppTest }>("/linked-apps/from-library", {
            method: "POST",
            body: JSON.stringify(body),
        }),
    /** Prove a key before saving it. A rejected key is a result, not an error. */
    testLinkedAppKey: (body: {
        library_id?: string;
        url?: string;
        api_key: string;
        settings?: Record<string, string>;
    }) =>
        request<{ ok: boolean; test: AppTest }>("/linked-apps/test", { method: "POST", body: JSON.stringify(body) }),
    testLinkedApp: (id: string) =>
        request<{ ok: boolean; test: AppTest; app: LinkedApp }>(`/linked-apps/${id}/test`, { method: "POST" }),
    removeLinkedApp: (id: string) => request<{ ok: true }>(`/linked-apps/${id}`, { method: "DELETE" }),

    updateProfile: (name: string) => request<{ user: User }>("/auth/profile", { method: "PATCH", body: JSON.stringify({ name }) }),

    invites: () => request<{ invites: Invite[]; enabled: boolean }>("/auth/invites"),
    sendInvite: (email: string) => request<{ invite: Invite }>("/auth/invites", { method: "POST", body: JSON.stringify({ email }) }),

    /** Publishing policy (recycle period) — a publishing rule, not an API rule. */
    publishSettings: () => request<{ settings: PublishSettings }>("/settings/publish"),
    savePublishSettings: (body: Partial<PublishSettings>) =>
        request<{ settings: PublishSettings; restamped: number; sweep: { recycled: { id: string; title: string }[] }; previousPeriod: number }>(
            "/settings/publish",
            { method: "PUT", body: JSON.stringify(body) },
        ),
    endpoint: () => request<ApiEndpoint>("/settings/endpoint"),
    previewSchedule: (days: number) =>
        request<{ days: number; posts: { id: string; title: string; published_at: string; unpublish_at: string; days_left: number; overdue: boolean }[] }>(
            `/settings/publish/preview?days=${days}`,
        ),

    apiKeys: () => request<{ keys: ApiKey[]; settings: ApiSettings; choices: RotationChoice[] }>("/settings/api-keys"),
    /** The rotation window new keys are created with. */
    setKeyRotation: (rotation: string) =>
        request<{ settings: ApiSettings }>("/settings/api-keys/rotation", { method: "PUT", body: JSON.stringify({ rotation }) }),
    createKey: (name: string, scopes: string[], rotation?: string) =>
        request<{ key: ApiKey; secret: string }>("/settings/api-keys", {
            method: "POST",
            body: JSON.stringify({ name, scopes, rotation }),
        }),
    rotateKey: (id: string, rotation?: string) =>
        request<{ key: ApiKey; secret: string }>(`/settings/api-keys/${id}/rotate`, {
            method: "POST",
            body: JSON.stringify(rotation ? { rotation } : {}),
        }),
    revokeKey: (id: string) => request<{ ok: true }>(`/settings/api-keys/${id}`, { method: "DELETE" }),

    mcpServers: () => request<{ servers: McpServer[]; clients: McpClient[] }>("/settings/mcp"),
    mcpOauthClients: () => request<{ clients: McpOAuthClient[] }>("/settings/mcp/oauth-clients"),
    createMcpOauthClient: (body: { name?: string; with_secret?: boolean; redirect_uris?: string[] }) =>
        request<{ client: { client_id: string; client_name: string; redirect_uris: string[] }; client_secret: string | null }>(
            "/settings/mcp/oauth-clients",
            { method: "POST", body: JSON.stringify(body) },
        ),
    deleteMcpOauthClient: (clientId: string) =>
        request<{ ok: true }>(`/settings/mcp/oauth-clients/${clientId}`, { method: "DELETE" }),
    disconnectMcpClient: (id: string) => request<{ ok: true }>(`/settings/mcp/clients/${id}`, { method: "DELETE" }),
    addMcpServer: (body: { name: string; endpoint: string; transport: string; tools?: string }) =>
        request<{ server: McpServer }>("/settings/mcp", { method: "POST", body: JSON.stringify(body) }),
    updateMcpServer: (id: string, body: Partial<McpServer>) =>
        request<{ server: McpServer }>(`/settings/mcp/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    pingMcpServer: (id: string) => request<{ server: McpServer }>(`/settings/mcp/${id}/ping`, { method: "POST" }),
    removeMcpServer: (id: string) => request<{ ok: true }>(`/settings/mcp/${id}`, { method: "DELETE" }),

    activity: () => request<{ activity: ActivityItem[]; audit: { id: number; section: string; summary: string; created_at: string }[] }>("/activity"),
};
