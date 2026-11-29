import express from "express";
import cookieParser from "cookie-parser";
import { db, nowIso } from "./db.js";
import { hashPassword, newId, randomToken, sha256, verifyPassword } from "./security.js";
import { getPasswordPolicy, validatePassword, logActivity } from "./policy.js";
import { seed } from "./seed.js";

export const SESSION_COOKIE = "bf_session";
const SESSION_DAYS = 7;

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

function publicUser(row) {
    const policy = getPasswordPolicy(row.id);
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

export function createSession(userId, days = SESSION_DAYS) {
    const token = randomToken(32);
    const expires = new Date(Date.now() + days * 86400000);
    db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
        sha256(token),
        userId,
        nowIso(),
        expires.toISOString(),
    );
    return { token, expires };
}

export function attachUser(req, _res, next) {
    req.user = null;
    const bearer = req.get("authorization");
    const token = bearer?.startsWith("Bearer ") ? bearer.slice(7) : req.cookies?.[SESSION_COOKIE];
    if (token) {
        const row = db
            .prepare(
                `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                 WHERE s.token_hash = ? AND s.expires_at > ?`,
            )
            .get(sha256(token), nowIso());
        if (row) req.user = row;
    }

    // Machine to machine access via an API key (used by MCP clients + the sync worker)
    const apiKey = req.get("x-api-key");
    if (!req.user && apiKey) {
        const key = db.prepare("SELECT * FROM api_keys WHERE secret_hash = ?").get(sha256(apiKey));
        if (key && !key.revoked_at && new Date(key.expires_at).getTime() > Date.now()) {
            req.user = db.prepare("SELECT * FROM users WHERE id = ?").get(key.user_id);
            req.apiKeyId = key.id;
        }
    }
    next();
}

export const requireAuth = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Sign in to continue." });
    next();
};

export const authRouter = express.Router();

authRouter.post("/register", (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (name.length < 2) return res.status(400).json({ error: "Please enter your full name." });
    if (!emailRe.test(email)) return res.status(400).json({ error: "Please enter a valid email address." });

    const policy = getPasswordPolicy(0);
    const { valid, failures } = validatePassword(password, policy);
    if (!valid) return res.status(400).json({ error: `Password does not meet the policy: ${failures.join(", ")}.`, failures });

    if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
        return res.status(409).json({ error: "An account with this email already exists." });
    }

    const now = nowIso();
    const info = db
        .prepare("INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
        .run(name, email, hashPassword(password), now);
    const userId = Number(info.lastInsertRowid);

    db.prepare(
        `INSERT INTO password_policy (user_id, min_length, require_upper, require_lower, require_number, require_symbol, expiry_days, password_changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
        userId,
        policy.min_length,
        policy.require_upper,
        policy.require_lower,
        policy.require_number,
        policy.require_symbol,
        policy.expiry_days ?? 90,
        now,
    );
    db.prepare("INSERT INTO api_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at) VALUES (?, 30, 1, 3, ?)").run(
        userId,
        now,
    );
    logActivity(userId, "account", "Workspace created. Default 30-day recycle period applied.");

    const { token, expires } = createSession(userId);
    res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", expires, path: "/" });
    const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    res.status(201).json({ user: publicUser(row), token });
});

authRouter.post("/login", (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const key = `${req.ip}:${email}`;

    if (!email || !password) return res.status(400).json({ error: "Email and password are required." });
    if (tooManyAttempts(key)) {
        return res.status(429).json({ error: "Too many attempts. Try again in a few minutes." });
    }

    const row = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    if (!row || !verifyPassword(password, row.password_hash)) {
        recordFailure(key);
        return res.status(401).json({ error: "That email and password combination does not match our records." });
    }

    attempts.delete(key);
    const now = nowIso();
    db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now, row.id);
    const remember = req.body?.remember !== false;
    const { token, expires } = createSession(row.id, remember ? SESSION_DAYS : 1);
    const cookieOptions = { httpOnly: true, sameSite: "lax", path: "/", ...(remember ? { expires } : {}) };
    res.cookie(SESSION_COOKIE, token, cookieOptions);
    logActivity(row.id, "login", "Signed in to the workspace.");
    res.json({ user: publicUser(db.prepare("SELECT * FROM users WHERE id = ?").get(row.id)), token });
});

authRouter.post("/logout", (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.json({ ok: true });
});

authRouter.get("/me", (req, res) => {
    if (!req.user) return res.status(401).json({ error: "Not signed in." });
    res.json({ user: publicUser(req.user) });
});

authRouter.post("/change-password", requireAuth, (req, res) => {
    const current = String(req.body?.currentPassword || "");
    const next = String(req.body?.newPassword || "");
    if (!verifyPassword(current, req.user.password_hash)) {
        return res.status(400).json({ error: "Your current password is incorrect." });
    }
    const policy = getPasswordPolicy(req.user.id);
    const { valid, failures } = validatePassword(next, policy);
    if (!valid) return res.status(400).json({ error: `Password does not meet the policy: ${failures.join(", ")}.`, failures });
    if (verifyPassword(next, req.user.password_hash)) {
        return res.status(400).json({ error: "Choose a password you have not used before." });
    }
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(next), req.user.id);
    db.prepare("UPDATE password_policy SET password_changed_at = ? WHERE user_id = ?").run(nowIso(), req.user.id);
    logActivity(req.user.id, "security", "Password updated.");
    res.json({ ok: true });
});

export { publicUser, seed };
