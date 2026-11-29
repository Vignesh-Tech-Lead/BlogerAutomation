import express from "express";
import { sql, nowIso } from "./db.js";
import { hashPassword, randomToken, sha256, verifyPassword } from "./security.js";
import { getPasswordPolicy, logActivity, validatePassword } from "./policy.js";

export const SESSION_COOKIE = "bf_session";
const SESSION_DAYS = 7;

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Login rate limiting. Kept in module memory: on Vercel this means "per warm
 * instance", which still blunts scripted guessing. Swap in Upstash/Redis for a
 * strictly global limit.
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

export async function publicUser(row) {
    const policy = await getPasswordPolicy(row.id);
    const changed = new Date(policy.password_changed_at).getTime();
    const expiryDays = policy.expiry_days;
    const daysUntilExpiry = expiryDays > 0 ? Math.ceil((changed + expiryDays * 86400000 - Date.now()) / 86400000) : null;
    return {
        id: row.id,
        name: row.name,
        email: row.email,
        createdAt: row.created_at,
        lastLoginAt: row.last_login_at,
        passwordExpiresInDays: daysUntilExpiry,
    };
}

export async function createSession(userId, days = SESSION_DAYS) {
    const token = randomToken(32);
    const expires = new Date(Date.now() + days * 86400000);
    await sql`
        INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
        VALUES (${sha256(token)}, ${userId}, ${nowIso()}, ${expires.toISOString()})`;
    return { token, expires };
}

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
            if (key && !key.revoked_at && new Date(key.expires_at).getTime() > Date.now()) {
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

authRouter.post(
    "/register",
    asyncRoute(async (req, res) => {
        const name = String(req.body?.name || "").trim();
        const email = String(req.body?.email || "").trim().toLowerCase();
        const password = String(req.body?.password || "");

        if (name.length < 2) return res.status(400).json({ error: "Please enter your full name." });
        if (!emailRe.test(email)) return res.status(400).json({ error: "Please enter a valid email address." });

        const policy = await getPasswordPolicy(0);
        const { valid, failures } = validatePassword(password, policy);
        if (!valid) {
            return res.status(400).json({ error: `Password does not meet the policy: ${failures.join(", ")}.`, failures });
        }

        const existing = await sql`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
        if (existing.length) {
            return res.status(409).json({ error: "An account with this email already exists." });
        }

        const now = nowIso();
        const [user] = await sql`
            INSERT INTO users (name, email, password_hash, created_at)
            VALUES (${name}, ${email}, ${hashPassword(password)}, ${now})
            RETURNING *`;
        const userId = user.id;

        await sql`
            INSERT INTO password_policy (user_id, min_length, require_upper, require_lower, require_number, require_symbol, expiry_days, password_changed_at)
            VALUES (${userId}, ${policy.min_length}, ${policy.require_upper}, ${policy.require_lower}, ${policy.require_number}, ${policy.require_symbol}, ${policy.expiry_days ?? 90}, ${now})`;
        await sql`
            INSERT INTO api_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at)
            VALUES (${userId}, 30, 1, 3, ${now})`;
        await logActivity(userId, "account", "Workspace created. Default 30-day recycle period applied.");

        const { token, expires } = await createSession(userId);
        res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", expires, path: "/", secure: process.env.NODE_ENV === "production" });
        res.status(201).json({ user: await publicUser(user), token });
    }),
);

authRouter.post(
    "/login",
    asyncRoute(async (req, res) => {
        const email = String(req.body?.email || "").trim().toLowerCase();
        const password = String(req.body?.password || "");
        const key = `${req.ip}:${email}`;

        if (!email || !password) return res.status(400).json({ error: "Email and password are required." });
        if (tooManyAttempts(key)) {
            return res.status(429).json({ error: "Too many attempts. Try again in a few minutes." });
        }

        const rows = await sql`SELECT * FROM users WHERE email = ${email} LIMIT 1`;
        const row = rows[0];
        if (!row || !verifyPassword(password, row.password_hash)) {
            recordFailure(key);
            return res.status(401).json({ error: "That email and password combination does not match our records." });
        }

        attempts.delete(key);
        const now = nowIso();
        await sql`UPDATE users SET last_login_at = ${now} WHERE id = ${row.id}`;

        const remember = req.body?.remember !== false;
        const { token, expires } = await createSession(row.id, remember ? SESSION_DAYS : 1);
        res.cookie(SESSION_COOKIE, token, {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            secure: process.env.NODE_ENV === "production",
            ...(remember ? { expires } : {}),
        });
        await logActivity(row.id, "login", "Signed in to the workspace.");
        const [fresh] = await sql`SELECT * FROM users WHERE id = ${row.id}`;
        res.json({ user: await publicUser(fresh), token });
    }),
);

authRouter.post(
    "/logout",
    asyncRoute(async (req, res) => {
        const token = req.cookies?.[SESSION_COOKIE];
        if (token) await sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
        res.clearCookie(SESSION_COOKIE, { path: "/" });
        res.json({ ok: true });
    }),
);

authRouter.get(
    "/me",
    asyncRoute(async (req, res) => {
        if (!req.user) return res.status(401).json({ error: "Not signed in." });
        res.json({ user: await publicUser(req.user) });
    }),
);

authRouter.post(
    "/change-password",
    requireAuth,
    asyncRoute(async (req, res) => {
        const current = String(req.body?.currentPassword || "");
        const next = String(req.body?.newPassword || "");
        if (!verifyPassword(current, req.user.password_hash)) {
            return res.status(400).json({ error: "Your current password is incorrect." });
        }
        const policy = await getPasswordPolicy(req.user.id);
        const { valid, failures } = validatePassword(next, policy);
        if (!valid) return res.status(400).json({ error: `Password does not meet the policy: ${failures.join(", ")}.`, failures });
        if (verifyPassword(next, req.user.password_hash)) {
            return res.status(400).json({ error: "Choose a password you have not used before." });
        }
        await sql`UPDATE users SET password_hash = ${hashPassword(next)} WHERE id = ${req.user.id}`;
        await sql`UPDATE password_policy SET password_changed_at = ${nowIso()} WHERE user_id = ${req.user.id}`;
        await logActivity(req.user.id, "security", "Password updated.");
        res.json({ ok: true });
    }),
);
