export type User = {
    id: number;
    name: string;
    email: string;
    role: "admin" | "user";
    isAdmin: boolean;
    createdAt: string;
    lastLoginAt: string | null;
    passwordExpiresInDays: number | null;
};

export type Member = {
    id: number;
    name: string;
    email: string;
    role: "admin" | "user";
    created_at: string;
    last_login_at: string | null;
    disabled_at: string | null;
};

export type Policy = {
    user_id?: number;
    min_length: number;
    require_upper: number;
    require_lower: number;
    require_number: number;
    require_symbol: number;
    expiry_days: number;
    password_changed_at?: string;
    summary?: string;
};

export type ApiSettings = {
    user_id?: number;
    recycle_period_days: number;
    auto_recycle_enabled: number;
    grace_period_days: number;
    updated_at?: string;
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
};

export type LinkedApp = {
    id: string;
    platform: string;
    account: string;
    status: "connected" | "attention" | "disconnected";
    auto_publish: number;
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

export type ApiKey = {
    id: string;
    name: string;
    prefix: string;
    scopes: string;
    created_at: string;
    expires_at: string;
    revoked_at: string | null;
    days_left: number;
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
    settings: ApiSettings;
    policy: Policy;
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
    constructor(message: string, status: number, failures?: string[]) {
        super(message);
        this.status = status;
        this.failures = failures;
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
        // Server-side setup problems (for example an unset DATABASE_URL) carry a
        // hint; showing it beats a generic failure while the env is unfinished.
        const message = payload?.hint ? `${base} ${payload.hint}` : base;
        throw new ApiError(message, response.status, payload?.failures);
    }
    return payload as T;
}

export const api = {
    login: (email: string, password: string, remember = true) =>
        request<{ user: User; token: string }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password, remember }) }),
    register: (name: string, email: string, password: string) =>
        request<{ user: User; token: string }>("/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) }),
    logout: () => request<{ ok: true }>("/auth/logout", { method: "POST" }),
    me: () => request<{ user: User }>("/auth/me"),
    changePassword: (currentPassword: string, newPassword: string) =>
        request<{ ok: true }>("/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) }),

    overview: () => request<Overview>("/overview"),

    posts: (params: { status?: string; search?: string; category?: string } = {}) => {
        const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value) as string[][]).toString();
        return request<{ posts: Post[] }>(`/posts${query ? `?${query}` : ""}`);
    },
    createPost: (body: Partial<Post>) => request<{ post: Post }>("/posts", { method: "POST", body: JSON.stringify(body) }),
    updatePost: (id: string, body: Partial<Post>) => request<{ post: Post }>(`/posts/${id}`, { method: "PUT", body: JSON.stringify(body) }),
    publishPost: (id: string) => request<{ post: Post }>(`/posts/${id}/publish`, { method: "POST" }),
    recyclePost: (id: string) => request<{ post: Post }>(`/posts/${id}/recycle`, { method: "POST" }),
    restorePost: (id: string) => request<{ post: Post }>(`/posts/${id}/restore`, { method: "POST" }),
    deletePost: (id: string) => request<{ ok: true }>(`/posts/${id}`, { method: "DELETE" }),

    linkedApps: () => request<{ apps: LinkedApp[] }>("/linked-apps"),
    updateLinkedApp: (id: string, body: Partial<LinkedApp>) =>
        request<{ app: LinkedApp }>(`/linked-apps/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    addLinkedApp: (platform: string, account: string) =>
        request<{ app: LinkedApp }>("/linked-apps", { method: "POST", body: JSON.stringify({ platform, account }) }),
    removeLinkedApp: (id: string) => request<{ ok: true }>(`/linked-apps/${id}`, { method: "DELETE" }),

    updateProfile: (name: string) => request<{ user: User }>("/auth/profile", { method: "PATCH", body: JSON.stringify({ name }) }),

    policy: () => request<{ policy: Policy }>("/auth/password-policy"),
    savePolicy: (body: Partial<Policy>) => request<{ policy: Policy }>("/auth/password-policy", { method: "PUT", body: JSON.stringify(body) }),
    previewPolicy: (password: string) =>
        request<{ valid: boolean; checks: { key: string; label: string; met: boolean; enabled: boolean }[]; failures: string[] }>(
            "/auth/password-policy/preview",
            { method: "POST", body: JSON.stringify({ password }) },
        ),

    // Public (unauthenticated) — the login page shows the real signup rules.
    signupPolicy: () =>
        request<{
            policy: Policy;
            checks: { key: string; label: string; met: boolean; enabled: boolean }[];
            registration: { open: boolean; firstAccountIsAdmin: boolean };
        }>("/auth/policy"),
    previewSignup: (password: string) =>
        request<{ valid: boolean; checks: { key: string; label: string; met: boolean; enabled: boolean }[]; failures: string[] }>(
            "/auth/policy",
            { method: "POST", body: JSON.stringify({ password }) },
        ),

    // Administration (admin role only)
    adminPolicy: () => request<{ policy: Policy; members: number }>("/admin/policy"),
    saveAdminPolicy: (body: Partial<Policy>) => request<{ policy: Policy }>("/admin/policy", { method: "PUT", body: JSON.stringify(body) }),
    members: () => request<{ users: Member[]; total: number }>("/admin/users"),
    addMember: (body: { name: string; email: string; password: string; role: string }) =>
        request<{ user: Member }>("/admin/users", { method: "POST", body: JSON.stringify(body) }),
    updateMember: (id: number, body: { role?: string; disabled?: boolean }) =>
        request<{ user: Member }>(`/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    resetMemberPassword: (id: number, password: string) =>
        request<{ ok: true }>(`/admin/users/${id}/password`, { method: "POST", body: JSON.stringify({ password }) }),

    apiSettings: () => request<{ settings: ApiSettings; keys: ApiKey[] }>("/settings/api"),
    saveApiSettings: (body: Partial<ApiSettings>) =>
        request<{ settings: ApiSettings; keys: ApiKey[]; restamped: number; sweep: { recycled: { id: string; title: string }[] }; previousPeriod: number }>(
            "/settings/api",
            { method: "PUT", body: JSON.stringify(body) },
        ),
    previewSchedule: (days: number) =>
        request<{ days: number; posts: { id: string; title: string; published_at: string; unpublish_at: string; days_left: number; overdue: boolean }[] }>(
            `/settings/api/preview?days=${days}`,
        ),

    apiKeys: () => request<{ keys: ApiKey[]; settings: ApiSettings }>("/settings/api-keys"),
    createKey: (name: string, scopes: string[]) =>
        request<{ key: ApiKey; secret: string }>("/settings/api-keys", { method: "POST", body: JSON.stringify({ name, scopes }) }),
    rotateKey: (id: string) => request<{ key: ApiKey; secret: string }>(`/settings/api-keys/${id}/rotate`, { method: "POST" }),
    revokeKey: (id: string) => request<{ ok: true }>(`/settings/api-keys/${id}`, { method: "DELETE" }),

    mcpServers: () => request<{ servers: McpServer[] }>("/settings/mcp"),
    addMcpServer: (body: { name: string; endpoint: string; transport: string; tools?: string }) =>
        request<{ server: McpServer }>("/settings/mcp", { method: "POST", body: JSON.stringify(body) }),
    updateMcpServer: (id: string, body: Partial<McpServer>) =>
        request<{ server: McpServer }>(`/settings/mcp/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    pingMcpServer: (id: string) => request<{ server: McpServer }>(`/settings/mcp/${id}/ping`, { method: "POST" }),
    removeMcpServer: (id: string) => request<{ ok: true }>(`/settings/mcp/${id}`, { method: "DELETE" }),

    activity: () => request<{ activity: ActivityItem[]; audit: { id: number; section: string; summary: string; created_at: string }[] }>("/activity"),
};
