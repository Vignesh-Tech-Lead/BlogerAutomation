import express from "express";
import { sql, nowIso } from "./db.js";
import { randomToken, sha256 } from "./security.js";
import { logActivity } from "./policy.js";
import { linkWorkspace, normalizeEmail, touchUser } from "./provision.js";
import {
    appUrl,
    assertConfigured,
    authHealth,
    inviteUser,
    revokeSession,
    signInWithPassword,
    supabaseConfig,
} from "./supabase-auth.js";

export const SESSION_COOKIE = "bf_session";
const SESSION_DAYS = 7;

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Login rate limiting. Kept in module memory: on Vercel this means "per warm
 * instance", which still blunts scripted guessing. Supabase applies its own
 * limits as well.
 */
const attempts = new Map();
const MAX_ATTEMPTS = 6;
const WINDOW_MS = 10 * 60 * 1000;

function tooManyAttempts(key) {
    const record = attempts.get(key);
    if (!record) return false;
    if (Date.now() - record.first > WINDOW_MS) {
        attempts.delete(key);
        return false;
    }
    return record.count >= MAX_ATTEMPTS;
}

function recordFailure(key) {
    const record = attempts.get(key);
    if (!record || Date.now() - record.first > WINDOW_MS) {
        attempts.set(key, { count: 1, first: Date.now() });
        return;
    }
    record.count += 1;
}

/**
 * The shape the UI consumes. Accounts, roles and passwords belong to Supabase,
 * so a person is simply a member of the workspace.
 */
export const publicUser = (row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
});

export async function createSession(userId, { supabaseToken = null, days = SESSION_DAYS } = {}) {
    const token = randomToken(32);
    const expires = new Date(Date.now() + days * 86400000);
    await sql`
        INSERT INTO sessions (token_hash, user_id, supabase_token, created_at, expires_at)
        VALUES (${sha256(token)}, ${userId}, ${supabaseToken}, ${nowIso()}, ${expires.toISOString()})`;
    return { token, expires };
}

const sessionCookie = (res, token, expires) =>
    res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production" || process.env.VERCEL === "1",
        expires,
    });

export async function attachUser(req, _res, next) {
    try {
        req.user = null;
        const bearer = req.get("authorization");
        const token = bearer?.startsWith("Bearer ") ? bearer.slice(7) : req.cookies?.[SESSION_COOKIE];
        if (token) {
            const rows = await sql`
                SELECT u.* FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ${sha256(token)} AND s.expires_at > ${nowIso()}
                LIMIT 1`;
            if (rows.length) req.user = rows[0];
        }

        // Machine-to-machine access via an API key (MCP clients, sync workers)
        const apiKey = req.get("x-api-key");
        if (!req.user && apiKey) {
            const keys = await sql`SELECT * FROM api_keys WHERE secret_hash = ${sha256(apiKey)} LIMIT 1`;
            const key = keys[0];
            // A key created with "Never" has no expiry (NULL) and stays usable
            // until it is revoked.
            const keyLive = key && !key.revoked_at && (key.expires_at === null || new Date(key.expires_at).getTime() > Date.now());
            if (keyLive) {
                const users = await sql`SELECT * FROM users WHERE id = ${key.user_id} LIMIT 1`;
                req.user = users[0] ?? null;
                req.apiKeyId = key.id;
            }
        }
        next();
    } catch (error) {
        next(error);
    }
}

export const requireAuth = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Sign in to continue." });
    next();
};

/** Wraps an async route so rejected promises reach the express error handler. */
export const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

export const authRouter = express.Router();

/**
 * Public: does this deployment have Supabase wired up? The login page uses it to
 * show a clear setup message instead of a generic failure.
 */
authRouter.get(
    "/status",
    asyncRoute(async (_req, res) => {
        const config = supabaseConfig();
        res.json({
            provider: "supabase",
            configured: config.configured,
            invites: config.canInvite,
            registration: false,
        });
    }),
);

authRouter.post(
    "/login",
    asyncRoute(async (req, res) => {
        const email = normalizeEmail(req.body?.email);
        const password = String(req.body?.password || "");
        const key = `${req.ip}:${email}`;

        if (!emailRe.test(email) || !password) {
            return res.status(400).json({ error: "Enter your email address and password." });
        }
        if (tooManyAttempts(key)) {
            return res.status(429).json({ error: "Too many attempts. Try again in a few minutes." });
        }
        assertConfigured();

        let result;
        try {
            result = await signInWithPassword(email, password);
        } catch (error) {
            if (error.status === 401) recordFailure(key);
            throw error;
        }
        attempts.delete(key);

        // Supabase confirmed the credentials — now ensure the workspace exists.
        const user = await linkWorkspace(result.user);
        await touchUser(user.id);
        const { token, expires } = await createSession(user.id, { supabaseToken: result.accessToken });
        sessionCookie(res, token, expires);
        await logActivity(user.id, "login", "Signed in.");

        const [fresh] = await sql`SELECT * FROM users WHERE id = ${user.id}`;
        res.json({ user: publicUser(fresh), token });
    }),
);

authRouter.post(
    "/logout",
    asyncRoute(async (req, res) => {
        const token = req.cookies?.[SESSION_COOKIE];
        if (token) {
            const rows = await sql`SELECT supabase_token FROM sessions WHERE token_hash = ${sha256(token)} LIMIT 1`;
            await sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
            await revokeSession(rows[0]?.supabase_token);
        }
        res.clearCookie(SESSION_COOKIE, { path: "/" });
        res.json({ ok: true });
    }),
);

authRouter.get(
    "/me",
    asyncRoute(async (req, res) => {
        if (!req.user) return res.status(401).json({ error: "Not signed in." });
        res.json({ user: publicUser(req.user) });
    }),
);

/** Members can refine their display name; email and password stay in Supabase. */
authRouter.patch(
    "/profile",
    requireAuth,
    asyncRoute(async (req, res) => {
        const name = String(req.body?.name || "").trim();
        if (name.length < 2) return res.status(400).json({ error: "Please enter your full name." });
        await sql`UPDATE users SET name = ${name} WHERE id = ${req.user.id}`;
        const [fresh] = await sql`SELECT * FROM users WHERE id = ${req.user.id}`;
        res.json({ user: publicUser(fresh) });
    }),
);

/* ------------------------------------------------------------------ *
 *  Invites — the only way an account is created
 * ------------------------------------------------------------------ */

authRouter.get(
    "/invites",
    requireAuth,
    asyncRoute(async (_req, res) => {
        const rows = await sql`
            SELECT id, email, status, invited_at FROM invites ORDER BY invited_at DESC LIMIT 50`;
        res.json({ invites: rows, enabled: supabaseConfig().canInvite });
    }),
);

authRouter.post(
    "/invites",
    requireAuth,
    asyncRoute(async (req, res) => {
        const email = normalizeEmail(req.body?.email);
        if (!emailRe.test(email)) return res.status(400).json({ error: "Enter a valid email address." });

        const base = appUrl(req);
        const result = await inviteUser(email, {
            redirectTo: base ? `${base}/login` : undefined,
            data: { invited_by: req.user.email },
        });

        await sql`
            INSERT INTO invites (id, email, supabase_user_id, status, invited_by)
            VALUES (${`inv_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`}, ${email}, ${result.id},
                    ${"pending"}, ${req.user.id})
            ON CONFLICT (email) DO UPDATE SET status = 'pending', invited_at = now(), invited_by = ${req.user.id}`;
        await logActivity(req.user.id, "account", `Sent a workspace invite to ${email}.`);

        res.status(201).json({ invite: { email, id: result.id, status: "pending" } });
    }),
);

/** Setup diagnostics for the login screen (never returns key values). */
authRouter.get(
    "/health",
    asyncRoute(async (_req, res) => {
        res.json(await authHealth());
    }),
);

// Must stay last: /health was shadowed by this when it came before it.
authRouter.use((req, res) => res.status(404).json({ error: `No route for ${req.method} /api/auth${req.path}` }));
