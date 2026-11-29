/**
 * Supabase Auth client.
 *
 * Supabase is the identity provider: accounts are created **only** by an invite
 * sent from Supabase, passwords live in Supabase, and this app never stores or
 * hashes a password. The API's job is to trade an email + password for a
 * Supabase session, then keep its own httpOnly session cookie so the browser
 * never has to hold a Supabase token.
 *
 * Configuration (see .env.example):
 *   SUPABASE_URL                 https://<project-ref>.supabase.co
 *   SUPABASE_ANON_KEY            public anon / publishable key (sign-in)
 *   SUPABASE_SERVICE_ROLE_KEY    server-only key (sending invites)
 */

const DEFAULT_TIMEOUT_MS = 12_000;

export const authError = (status, message, extra = {}) => {
    const error = new Error(message);
    error.status = status;
    error.extra = extra;
    return error;
};

/** Normalises the many env names people use for the same two keys. */
export function supabaseConfig(env = process.env) {
    const url = (env.SUPABASE_URL || (env.SUPABASE_PROJECT_REF ? `https://${env.SUPABASE_PROJECT_REF}.supabase.co` : "")).trim();
    const anonKey = (env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || "").trim();
    const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "").trim();
    return {
        url: url.replace(/\/+$/, ""),
        anonKey,
        serviceKey,
        configured: Boolean(url && anonKey),
        canInvite: Boolean(url && (serviceKey || anonKey)),
    };
}

export function assertConfigured() {
    const config = supabaseConfig();
    if (!config.configured) {
        throw authError(
            503,
            "Sign-in is not configured.",
            {
                hint: "Set SUPABASE_URL and SUPABASE_ANON_KEY (Project Settings → API) in your environment, then redeploy.",
            },
        );
    }
    return config;
}

async function callAuth(path, { method = "GET", key, bearer, body, query } = {}) {
    const config = assertConfigured();
    const url = `${config.url}/auth/v1${path}${query ? `?${new URLSearchParams(query)}` : ""}`;
    const headers = {
        apikey: key || config.anonKey,
        "Content-Type": "application/json",
    };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    let response;
    try {
        response = await fetch(url, {
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal,
        });
    } catch (error) {
        const reason = error?.name === "AbortError" ? "timed out" : error?.message || "network error";
        throw authError(503, "We could not reach the authentication service.", { detail: reason });
    } finally {
        clearTimeout(timer);
    }

    const text = await response.text();
    let payload = null;
    if (text) {
        try {
            payload = JSON.parse(text);
        } catch {
            payload = { raw: text };
        }
    }
    return { ok: response.ok, status: response.status, payload: payload ?? {} };
}

const supabaseMessage = (payload) =>
    payload?.msg || payload?.message || payload?.error_description || payload?.error || "Authentication failed.";

/**
 * Email + password sign-in. Returns the Supabase user plus tokens; the caller
 * only needs the user, the tokens are intentionally not persisted.
 */
export async function signInWithPassword(email, password) {
    const { ok, status, payload } = await callAuth("/token", {
        method: "POST",
        query: { grant_type: "password" },
        body: { email, password },
    });

    if (!ok) {
        if (status === 400 || status === 401) {
            const message = /invalid/i.test(supabaseMessage(payload))
                ? "That email and password combination does not match our records."
                : supabaseMessage(payload);
            throw authError(401, message);
        }
        if (status === 429) throw authError(429, "Too many sign-in attempts. Try again in a few minutes.");
        throw authError(502, "The authentication service rejected the request.", { detail: supabaseMessage(payload) });
    }

    if (!payload?.user?.id) throw authError(502, "The authentication service returned an unexpected response.");

    return {
        user: payload.user,
        accessToken: payload.access_token,
        expiresAt: payload.expires_at,
    };
}

/** Sends a Supabase invite email. Requires the service-role key. */
export async function inviteUser(email, { redirectTo, data } = {}) {
    const config = assertConfigured();
    if (!config.canInvite) {
        throw authError(503, "Invites are not configured.", {
            hint: "Set SUPABASE_SERVICE_ROLE_KEY so the API can send invites.",
        });
    }

    const { ok, status, payload } = await callAuth("/invite", {
        method: "POST",
        key: config.serviceKey || config.anonKey,
        bearer: config.serviceKey || config.anonKey,
        body: { email, ...(redirectTo ? { redirect_to: redirectTo } : {}), ...(data ? { data } : {}) },
    });

    if (!ok) {
        const message = supabaseMessage(payload);
        if (status === 422 || /already/i.test(message)) {
            throw authError(409, "That email already has an account. They can sign in or reset their password.");
        }
        if (status === 429) throw authError(429, "Too many invites sent. Try again later.");
        throw authError(502, "The invite could not be sent.", { detail: message });
    }

    return { id: payload?.id ?? null, email: payload?.email ?? email };
}

/** Best-effort server-side sign out (revokes the Supabase refresh token). */
export async function revokeSession(accessToken) {
    if (!accessToken) return;
    try {
        await callAuth("/logout", { method: "POST", bearer: accessToken });
    } catch {
        /* signing out locally must never fail because Supabase is unreachable */
    }
}

/** Health probe used by /api/health. */
export async function authHealth() {
    const config = supabaseConfig();
    if (!config.configured) return { configured: false, reachable: false };
    try {
        const { ok } = await callAuth("/health");
        return { configured: true, reachable: ok, inviteEnabled: config.canInvite };
    } catch {
        return { configured: true, reachable: false, inviteEnabled: config.canInvite };
    }
}

/** The app URL used for invite redirects (falls back to the request origin). */
export const appUrl = (req) => {
    const configured = (process.env.APP_URL || process.env.PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
    if (configured) return configured;
    if (req) {
        const proto = req.get("x-forwarded-proto") || req.protocol || "https";
        const host = req.get("x-forwarded-host") || req.get("host");
        if (host) return `${proto}://${host}`;
    }
    return "";
};
