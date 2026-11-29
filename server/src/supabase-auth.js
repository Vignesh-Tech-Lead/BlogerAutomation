/**
 * Supabase Auth client.
 *
 * Supabase is the identity provider: accounts are created **only** by an invite
 * sent from Supabase, passwords live in Supabase, and this app never stores or
 * hashes a password. The API's job is to trade an email + password for a
 * Supabase session, then keep its own httpOnly session cookie so the browser
 * never has to hold a Supabase token.
 *
 * Configuration (see .env.example). Each value has several accepted names so a
 * config copied from the Supabase dashboard — or from a Next.js project using
 * NEXT_PUBLIC_* — works without renaming anything:
 *
 *   URL        SUPABASE_URL · NEXT_PUBLIC_SUPABASE_URL
 *   public key SUPABASE_PUBLISHABLE_KEY · NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ·
 *              NEXT_PUBLIC_SUPABASE_ANON_KEY · SUPABASE_ANON_KEY
 *   secret key SUPABASE_SECRET_KEY · SUPABASE_SERVICE_ROLE_KEY ·
 *              SUPABASE_SERVICE_KEY
 *
 * Both key formats work: the new opaque keys (sb_publishable_… / sb_secret_…)
 * and the legacy JWTs (anon / service_role). The difference that matters is
 * transport — an opaque key must travel on the `apikey` header only, because it
 * is not a JWT and the gateway rejects it as `Authorization: Bearer`.
 */

const DEFAULT_TIMEOUT_MS = 12_000;

export const authError = (status, message, extra = {}) => {
    const error = new Error(message);
    error.status = status;
    error.extra = extra;
    return error;
};

/** First non-empty value among the accepted env names for one setting. */
const firstOf = (env, names) => {
    for (const name of names) {
        const value = (env[name] || "").trim();
        if (value) return { value, name };
    }
    return { value: "", name: null };
};

const URL_NAMES = ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"];
const PUBLIC_KEY_NAMES = [
    "SUPABASE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_ANON_KEY",
];
const SECRET_KEY_NAMES = ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY"];

/**
 * A publishable/secret key is an opaque token, not a JWT. Sending one as
 * `Authorization: Bearer …` makes the gateway reject the request, so every call
 * checks this before adding an Authorization header.
 */
export const isOpaqueKey = (key) => /^sb_(publishable|secret)_/.test(String(key || ""));

export function supabaseConfig(env = process.env) {
    const urlSetting = firstOf(env, URL_NAMES);
    const url = (
        urlSetting.value || (env.SUPABASE_PROJECT_REF ? `https://${env.SUPABASE_PROJECT_REF}.supabase.co` : "")
    ).trim();
    const publicKey = firstOf(env, PUBLIC_KEY_NAMES);
    const secretKey = firstOf(env, SECRET_KEY_NAMES);

    // Privileged calls (invites) need the secret key. The publishable key is
    // deliberately NOT used as a fallback: Supabase rejects it on /invite, so
    // pretending it might work would only produce a confusing error.
    const adminKey = secretKey.value;

    return {
        url: url.replace(/\/+$/, ""),
        urlSource: urlSetting.name || (env.SUPABASE_PROJECT_REF ? "SUPABASE_PROJECT_REF" : null),
        publicKey: publicKey.value,
        publicKeySource: publicKey.name,
        secretKey: secretKey.value,
        secretKeySource: secretKey.name,
        adminKey,
        adminKeySource: secretKey.name,
        configured: Boolean(url && publicKey.value),
        canInvite: Boolean(url && adminKey),
    };
}

export function assertConfigured() {
    const config = supabaseConfig();
    if (!config.configured) {
        const config2 = supabaseConfig();
        const missing = [];
        if (!config2.url) missing.push("SUPABASE_URL");
        if (!config2.publicKey) missing.push("SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY)");
        throw authError(503, "Sign-in is not configured.", {
            hint: `Set ${missing.join(" and ")} in Vercel → Settings → Environment Variables (values are on Supabase → Project Settings → API Keys), then redeploy.`,
            missing,
        });
    }
    return config;
}

async function callAuth(path, { method = "GET", key, bearer, body, query } = {}) {
    const config = assertConfigured();
    const url = `${config.url}/auth/v1${path}${query ? `?${new URLSearchParams(query)}` : ""}`;
    const apiKey = key || config.adminKey || config.publicKey;
    const headers = {
        apikey: apiKey,
        "Content-Type": "application/json",
    };
    // Only a real JWT (a user's token) may go in Authorization. An opaque key is
    // sent on `apikey` alone, which is what the gateway expects.
    if (bearer && !isOpaqueKey(bearer)) headers.Authorization = `Bearer ${bearer}`;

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

/** Sends a Supabase invite email. Requires the secret / service-role key. */
export async function inviteUser(email, { redirectTo, data } = {}) {
    const config = assertConfigured();
    if (!config.canInvite) {
        throw authError(503, "Invites are not configured.", {
            hint: "Add SUPABASE_SECRET_KEY (the sb_secret_… key from Supabase → Project Settings → API Keys) to this deployment, then redeploy. Invites need privileged credentials; the publishable key is not enough.",
            missing: ["SUPABASE_SECRET_KEY"],
        });
    }

    // Privileged call: the admin key authorises it, on the apikey header only —
    // callAuth adds no Authorization header for an opaque key.
    const { ok, status, payload } = await callAuth("/invite", {
        method: "POST",
        key: config.adminKey,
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
        return {
            configured: true,
            reachable: ok,
            inviteEnabled: config.canInvite,
            // Which variable each value came from, never the value itself.
            keys: { public: config.publicKeySource, admin: config.adminKeySource, url: config.urlSource },
        };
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
