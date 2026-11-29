#!/usr/bin/env node
/**
 * Local stand-in for Supabase Auth (GoTrue) — **development only**.
 *
 * It implements just the endpoints this app calls, so you can exercise the
 * sign-in, session and invite flows without network access:
 *
 *   /auth/v1/token?grant_type=password   email + password → user
 *   /auth/v1/invite                      create a pending user, "send" the invite
 *   /auth/v1/recover                     email a password-reset link
 *   /auth/v1/logout                      revoke
 *   /auth/v1/health                      probe
 *
 * Usage:
 *   node scripts/mock-auth.mjs                 # listens on :54321
 *   # then start the API with:
 *   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_PUBLISHABLE_KEY=local-anon \
 *   SUPABASE_SECRET_KEY=local-service node server/src/index.js
 *
 * Seeded accounts: smoke@blogflow.test / Strong#Pass2026 (and anyone you invite,
 * whose password becomes the literal string "invited-password").
 */
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.MOCK_AUTH_PORT || 54321);

/** email → { id, email, password, confirmed } */
const users = new Map();
const invites = [];

const remember = (email, password) => {
    const user = { id: randomUUID(), email, password, created_at: new Date().toISOString() };
    users.set(email.toLowerCase(), user);
    return user;
};

remember("smoke@blogflow.test", "Strong#Pass2026");
remember("owner@blogflow.test", "OwnerPass#2026");

const publicUser = (user) => ({
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: new Date().toISOString(),
    created_at: user.created_at,
    user_metadata: {},
    app_metadata: { provider: "email" },
});

const session = (user) => ({
    access_token: `mock-access-${randomUUID()}`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: `mock-refresh-${randomUUID()}`,
    user: publicUser(user),
});

const json = (res, status, body) => {
    const payload = JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) });
    res.end(payload);
};

const readBody = (req) =>
    new Promise((resolve) => {
        let raw = "";
        req.on("data", (chunk) => (raw += chunk));
        req.on("end", () => {
            try {
                resolve(raw ? JSON.parse(raw) : {});
            } catch {
                resolve({});
            }
        });
    });

const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const path = url.pathname;

    // The stub is a dev tool: allow the browser (Vite on :5173) to call it.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "apikey, content-type, authorization");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
    }

    if (!req.headers.apikey) return json(res, 401, { message: "No API key found in request" });

    // Mirror the real gateway: an opaque key is not a JWT and cannot travel as
    // Authorization: Bearer (only a user's JWT may).
    const auth = req.headers.authorization || "";
    if (auth.startsWith("Bearer ") && /^sb_(publishable|secret)_/.test(auth.slice(7))) {
        return json(res, 401, { message: "invalid JWT: an opaque API key must be sent on the apikey header only" });
    }

    if (path === "/auth/v1/health") return json(res, 200, { name: "mock-gotrue", version: "0.0.1" });

    if (path === "/auth/v1/token" && req.method === "POST") {
        const body = await readBody(req);
        const user = users.get(String(body.email || "").toLowerCase());
        if (!user || user.password !== body.password) {
            return json(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials" });
        }
        return json(res, 200, session(user));
    }

    if (path === "/auth/v1/invite" && req.method === "POST") {
        // Privileged: the key on `apikey` must be the secret one.
        if (!String(req.headers.apikey).includes("secret") && req.headers.apikey !== "local-service") {
            return json(res, 401, { message: "This endpoint requires a service role key" });
        }
        const body = await readBody(req);
        const email = String(body.email || "").toLowerCase();
        if (!email.includes("@")) return json(res, 422, { message: "Unable to validate email address: invalid format" });
        if (users.has(email)) return json(res, 422, { message: "A user with this email address has already been registered" });
        const user = remember(email, "invited-password");
        invites.push({ email, id: user.id });
        console.log(`[mock-auth] invite email would be sent to ${email}`);
        return json(res, 200, publicUser(user));
    }

    if (path === "/auth/v1/recover" && req.method === "POST") {
        const body = await readBody(req);
        const email = String(body.email || "").toLowerCase();
        if (!email.includes("@")) return json(res, 422, { message: "Unable to validate email address: invalid format" });
        // GoTrue answers 200 even for unknown addresses on purpose.
        console.log(`[mock-auth] reset link would be emailed to ${email}`);
        return json(res, 200, {});
    }

    if (path === "/auth/v1/logout" && req.method === "POST") return json(res, 204, {});

    return json(res, 404, { message: `mock auth has no route ${req.method} ${path}` });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log(`mock Supabase Auth listening on http://0.0.0.0:${PORT}`);
    console.log(`  export SUPABASE_URL=http://127.0.0.1:${PORT}`);
    console.log(`  export SUPABASE_ANON_KEY=local-anon`);
    console.log(`  export SUPABASE_SERVICE_ROLE_KEY=local-service`);
});
