import express from "express";
import { sql, nowIso } from "./db.js";
import { randomToken, sha256, verifyPassword, hashPassword } from "./security.js";
import {
    assertUserId,
    getPasswordPolicy,
    getRegistrationPolicy,
    logActivity,
    normalizePolicyInput,
    validatePassword,
} from "./policy.js";
import { claimFirstAdmin, createUser, pickPolicy, userCount } from "./provision.js";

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
    const changed = new Date(row.password_changed_at || policy.password_changed_at).getTime();
    const expiryDays = policy.expiry_days;
    const daysUntilExpiry = expiryDays > 0 ? Math.ceil((changed + expiryDays * 86400000 - Date.now()) / 86400000) : null;
    return {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role || "user",
        isAdmin: (row.role || "user") === "admin",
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

const sessionCookie = (res, token, { remember = true, expires } = {}) =>
    res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production" || process.env.VERCEL === "1",
        ...(remember && expires ? { expires } : {}),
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
                WHERE s.token_hash = ${sha256(token)} AND s.expires_at > ${nowIso()} AND u.disabled_at IS NULL
                LIMIT 1`;
            if (rows.length) req.user = rows[0];
        }

        // Machine-to-machine access via an API key (MCP clients, sync workers)
        const apiKey = req.get("x-api-key");
        if (!req.user && apiKey) {
            const keys = await sql`SELECT * FROM api_keys WHERE secret_hash = ${sha256(apiKey)} LIMIT 1`;
            const key = keys[0];
            if (key && !key.revoked_at && new Date(key.expires_at).getTime() > Date.now()) {
                const users = await sql`SELECT * FROM users WHERE id = ${key.user_id} AND disabled_at IS NULL LIMIT 1`;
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

const policyPayload = (policy) => ({
    ...policy,
    summary: `${policy.min_length} characters`,
});

/**
 * The workspace password policy, readable without signing in. The login page
 * asks for it so a new account sees the exact rules the server will enforce.
 */
authRouter.get(
    "/policy",
    asyncRoute(async (_req, res) => {
        const policy = await getRegistrationPolicy();
        const [{ total }] = await sql`SELECT COUNT(*)::int AS total FROM users`;
        res.json({
            policy,
            checks: validatePassword("", policy).checks.filter((check) => check.enabled),
            registration: {
                // Signup is always available, but the very first account owns the workspace.
                open: true,
                firstAccountIsAdmin: total === 0,
            },
        });
    }),
);

/** Live rule check for the signup form — the browser never decides on its own. */
authRouter.post(
    "/policy",
    asyncRoute(async (req, res) => {
        const policy = await getRegistrationPolicy();
        res.json(validatePassword(String(req.body?.password || ""), policy));
    }),
);

authRouter.post(
    "/register",
    asyncRoute(async (req, res) => {
        const name = String(req.body?.name || "").trim();
        const email = String(req.body?.email || "").trim().toLowerCase();
        const password = String(req.body?.password || "");

        if (!emailRe.test(email)) return res.status(400).json({ error: "Please enter a valid email address." });
        if (password.length < 8) {
            return res.status(400).json({ error: "Password does not meet the policy.", failures: ["At least 8 characters"] });
        }

        const policy = pickPolicy(await getRegistrationPolicy());
        const user = await createUser({ name, email, password, role: "user", policy });
        await claimFirstAdmin(user.id);

        const [fresh] = await sql`SELECT * FROM users WHERE id = ${user.id}`;
        await sql`UPDATE users SET last_login_at = ${nowIso()} WHERE id = ${user.id}`;

        const { token, expires } = await createSession(user.id);
        sessionCookie(res, token, { expires });
        res.status(201).json({ user: await publicUser({ ...fresh, last_login_at: nowIso() }), token });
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
        if (row.disabled_at) {
            return res.status(403).json({ error: "This account has been disabled. Contact your workspace admin." });
        }

        attempts.delete(key);
        const now = nowIso();
        await sql`UPDATE users SET last_login_at = ${now} WHERE id = ${row.id}`;

        const remember = req.body?.remember !== false;
        const { token, expires } = await createSession(row.id, remember ? SESSION_DAYS : 1);
        sessionCookie(res, token, { remember, expires });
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

/** Profile: display name. */
authRouter.patch(
    "/profile",
    requireAuth,
    asyncRoute(async (req, res) => {
        const name = String(req.body?.name || "").trim();
        if (name.length < 2) return res.status(400).json({ error: "Please enter your full name." });
        await sql`UPDATE users SET name = ${name} WHERE id = ${req.user.id}`;
        const [fresh] = await sql`SELECT * FROM users WHERE id = ${req.user.id}`;
        res.json({ user: await publicUser(fresh) });
    }),
);

/** The signed-in user's own password policy (editable from Settings). */
authRouter.get(
    "/password-policy",
    requireAuth,
    asyncRoute(async (req, res) => {
        const policy = await getPasswordPolicy(req.user.id);
        res.json({ policy: { ...policy, ...policyPayload(policy) } });
    }),
);

authRouter.put(
    "/password-policy",
    requireAuth,
    asyncRoute(async (req, res) => {
        const policy = normalizePolicyInput(req.body || {});
        await sql`
            INSERT INTO password_policy (user_id, min_length, require_upper, require_lower, require_number, require_symbol, expiry_days, password_changed_at)
            VALUES (${req.user.id}, ${policy.min_length}, ${policy.require_upper}, ${policy.require_lower},
                    ${policy.require_number}, ${policy.require_symbol}, ${policy.expiry_days}, ${nowIso()})
            ON CONFLICT (user_id) DO UPDATE SET
                min_length = EXCLUDED.min_length,
                require_upper = EXCLUDED.require_upper,
                require_lower = EXCLUDED.require_lower,
                require_number = EXCLUDED.require_number,
                require_symbol = EXCLUDED.require_symbol,
                expiry_days = EXCLUDED.expiry_days`;
        const updated = await getPasswordPolicy(req.user.id);
        await logActivity(req.user.id, "security", `Password policy updated → ${policyPayload(updated).summary}.`);
        res.json({ policy: { ...updated, ...policyPayload(updated) } });
    }),
);

authRouter.post(
    "/password-policy/preview",
    requireAuth,
    asyncRoute(async (req, res) => {
        const policy = await getPasswordPolicy(assertUserId(req.user.id));
        res.json(validatePassword(String(req.body?.password || ""), policy));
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
        await sql`UPDATE users SET password_hash = ${hashPassword(next)}, password_changed_at = ${nowIso()} WHERE id = ${req.user.id}`;
        await sql`UPDATE password_policy SET password_changed_at = ${nowIso()} WHERE user_id = ${req.user.id}`;
        await logActivity(req.user.id, "security", "Password updated.");
        res.json({ ok: true });
    }),
);
