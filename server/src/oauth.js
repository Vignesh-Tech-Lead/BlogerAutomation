/**
 * OAuth 2.1 for the MCP endpoint.
 *
 * ChatGPT's "Add custom MCP server" form offers OAuth or no authentication —
 * there is no field for a static key header — so a workspace authorises the
 * connector once and ChatGPT keeps a refresh token. This is the smallest correct
 * implementation of what an MCP client expects:
 *
 *   GET  /.well-known/oauth-protected-resource   RFC 9728 metadata
 *   GET  /.well-known/oauth-authorization-server RFC 8414 metadata (PKCE only)
 *   POST /api/oauth/register                     RFC 7591 dynamic registration
 *   GET  /api/oauth/authorize                    the consent page (sign in first)
 *   POST /api/oauth/authorize                    consent granted
 *   POST /api/oauth/token                        authorization_code + refresh_token
 *
 * Authorization codes and access tokens are stored hashed; a refresh token is
 * rotated on every use. Every token belongs to one workspace, so a connector
 * can only ever act as the person who approved it.
 *
 * The consent page is deliberately public (no session required to render it) —
 * it contains no workspace data, and a person who is not signed in is sent to
 * the normal sign-in page first.
 */

import { createHash } from "node:crypto";
import express from "express";
import { sql, nowIso } from "./db.js";
import { logActivity } from "./policy.js";
import { newId, randomToken, sha256 } from "./security.js";
import { asyncRoute } from "./routes-auth.js";
import { publicBaseUrl } from "./mcp.js";

const CODE_TTL_MS = 10 * 60 * 1000;
const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** The one scope this server understands today. */
export const SCOPE = "blogflow";

const cors = (res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type, authorization, mcp-protocol-version");
};

/**
 * RFC 7636 S256: BASE64URL(SHA256(verifier)). `sha256` elsewhere in this app is a
 * hex digest for hashing secrets; PKCE needs the base64url form or no client can
 * ever match its own challenge.
 */
const s256 = (verifier) => createHash("sha256").update(String(verifier)).digest("base64url");

const escapeHtml = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

/* ------------------------------------------------------------------ *
 *  Discovery metadata
 * ------------------------------------------------------------------ */

export const protectedResourceMetadata = (baseUrl) => ({
    resource: `${baseUrl}/api/mcp`,
    authorization_servers: [baseUrl],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_documentation: `${baseUrl}/settings`,
});

export const authorizationServerMetadata = (baseUrl) => ({
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/api/oauth/authorize`,
    token_endpoint: `${baseUrl}/api/oauth/token`,
    registration_endpoint: `${baseUrl}/api/oauth/register`,
    scopes_supported: [SCOPE],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    service_documentation: `${baseUrl}/settings`,
});

/* ------------------------------------------------------------------ *
 *  Token helpers
 * ------------------------------------------------------------------ */

/**
 * Confirm an access token and return its workspace. Used by the MCP endpoint for
 * every request; returns null for anything expired, revoked or unknown.
 */
export async function userForAccessToken(token) {
    if (!token) return null;
    const rows = await sql`
        SELECT u.*, t.scope, t.client_id FROM mcp_tokens t
        JOIN users u ON u.id = t.user_id
        WHERE t.access_hash = ${sha256(token)} AND t.revoked_at IS NULL AND t.access_expires_at > ${nowIso()}
        LIMIT 1`;
    if (!rows.length) return null;
    if (rows[0].revoked_at) return null;
    return rows[0];
}

/** Rotate a refresh token into a new access/refresh pair, or null if invalid. */
async function exchangeRefreshToken(refreshToken, clientId) {
    if (!refreshToken) return null;
    const rows = await sql`
        SELECT * FROM mcp_tokens
        WHERE refresh_hash = ${sha256(refreshToken)} AND revoked_at IS NULL
        LIMIT 1`;
    const grant = rows[0];
    if (!grant) return null;
    if (new Date(grant.refresh_expires_at).getTime() < Date.now()) return null;
    if (clientId && grant.client_id && grant.client_id !== clientId) return null;
    await sql`UPDATE mcp_tokens SET revoked_at = ${nowIso()} WHERE id = ${grant.id}`;
    // Rotate: the old refresh token is dead, so a replay cannot mint a second pair.
    return issueTokens({ userId: grant.user_id, clientId: grant.client_id, scope: grant.scope, clientName: grant.client_name });
}

async function issueTokens({ userId, clientId, scope, clientName }) {
    const access = `bf_mcp_${randomToken(32)}`;
    const refresh = `bf_ref_${randomToken(32)}`;
    const now = Date.now();
    await sql`
        INSERT INTO mcp_tokens (id, user_id, client_id, client_name, access_hash, refresh_hash, scope,
            access_expires_at, refresh_expires_at, created_at)
        VALUES (${newId("mcp")}, ${userId}, ${clientId ?? ""}, ${clientName ?? ""}, ${sha256(access)}, ${sha256(refresh)},
            ${scope ?? SCOPE}, ${new Date(now + ACCESS_TTL_S * 1000).toISOString()},
            ${new Date(now + REFRESH_TTL_MS).toISOString()}, ${nowIso()})`;
    return { access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: ACCESS_TTL_S, scope: scope ?? SCOPE };
}

/* ------------------------------------------------------------------ *
 *  Routes
 * ------------------------------------------------------------------ */

export const oauthRouter = express.Router();

/** Public metadata: attached at the root and duplicated under /api for proxies. */
export const wellKnown = (req, res) => {
    const baseUrl = publicBaseUrl(req);
    cors(res);
    res.setHeader("cache-control", "public, max-age=300");
    res.json(protectedResourceMetadata(baseUrl));
};

export const wellKnownAuthServer = (req, res) => {
    const baseUrl = publicBaseUrl(req);
    cors(res);
    res.setHeader("cache-control", "public, max-age=300");
    res.json(authorizationServerMetadata(baseUrl));
};

oauthRouter.options("/{*rest}", (_req, res) => {
    cors(res);
    res.status(204).end();
});

/**
 * Dynamic client registration (RFC 7591). A public client: no secret, PKCE only.
 * Registration is open because the grant still requires a signed-in person to
 * approve it, and the approval screen names the client.
 */
oauthRouter.post(
    "/register",
    asyncRoute(async (req, res) => {
        cors(res);
        const body = req.body ?? {};
        const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter(Boolean) : [];
        // Only https (or loopback for a desktop client) may receive a code.
        const bad = redirectUris.find((uri) => {
            try {
                const parsed = new URL(uri);
                const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname);
                return parsed.protocol !== "https:" && !loopback;
            } catch {
                return true;
            }
        });
        if (!redirectUris.length || bad) {
            return res.status(400).json({ error: "invalid_redirect_uri", error_description: "Provide https redirect URIs (or an http loopback URI)." });
        }
        const clientId = `bf_client_${randomToken(12)}`;
        await sql`
            INSERT INTO mcp_clients (client_id, client_name, redirect_uris, created_at)
            VALUES (${clientId}, ${String(body.client_name ?? "MCP client").slice(0, 120)}, ${redirectUris.join(" ")}, ${nowIso()})`;
        res.status(201).json({
            client_id: clientId,
            client_name: body.client_name ?? "MCP client",
            redirect_uris: redirectUris,
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
            scope: SCOPE,
        });
    }),
);

const consentPage = ({ action, params, user, clientName, error }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect an MCP client · BlogFlow</title>
<style>
  :root { color-scheme: light; }
  body { margin:0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
         background:#fff; color:#1f2933; display:flex; min-height:100vh; align-items:center; justify-content:center; }
  main { width:100%; max-width:520px; padding:40px 32px; border:1px solid #e4e7ec; }
  h1 { font-size:20px; margin:0 0 8px; font-weight:600; }
  p { color:#475467; font-size:14px; line-height:1.6; margin:0 0 16px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; background:#f2f4f7; padding:2px 6px; }
  ul { margin:0 0 20px; padding-left:18px; color:#475467; font-size:14px; line-height:1.7; }
  .row { display:flex; gap:8px; margin-top:24px; }
  button { font:inherit; font-size:14px; padding:9px 16px; cursor:pointer; border:1px solid #1f2933; background:#1f2933; color:#fff; border-radius:0; }
  button.secondary { background:#fff; color:#1f2933; }
  .note { font-size:12px; color:#667085; border-top:1px solid #e4e7ec; padding-top:16px; margin-top:24px; }
  .error { border:1px solid #b42318; color:#b42318; padding:10px 12px; font-size:13px; margin-bottom:16px; }
  a { color:#1f2933; }
</style></head>
<body><main>
  <h1>Connect ${escapeHtml(clientName || "an MCP client")} to BlogFlow</h1>
  ${
      user
          ? `<p>Signed in as <strong>${escapeHtml(user.email)}</strong>. Approving lets this client read your posts and publish them to your linked applications, acting as you.</p>
             <ul>
               <li>Read your posts, applications and publishing policy</li>
               <li>Create and edit drafts</li>
               <li>Publish posts to dev.to / Forem — this is a real outbound action</li>
             </ul>`
          : `<p>Sign in to BlogFlow first, then return to this page to approve the connection.</p>`
  }
  ${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
  <form method="post" action="${escapeHtml(action)}">
    ${Object.entries(params)
        .map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`)
        .join("\n    ")}
    <div class="row">
      ${user ? `<button type="submit" name="decision" value="approve">Approve</button>` : ""}
      <button type="submit" name="decision" value="deny" class="secondary">${user ? "Cancel" : "Close"}</button>
    </div>
  </form>
  <p class="note">If this is not something you started, cancel. Nothing is shared until you approve.</p>
</main></body></html>`;

/**
 * The consent screen. `client_id`, `redirect_uri`, `state`, `code_challenge` and
 * `scope` are carried through the form; the redirect URI is checked against the
 * registration so a code can never be sent to an unregistered address.
 */
oauthRouter.get(
    "/authorize",
    asyncRoute(async (req, res) => {
        const { client_id: clientId, redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: method, response_type: type } = req.query;
        const action = `${publicBaseUrl(req)}/api/oauth/authorize`;

        const rows = await sql`SELECT * FROM mcp_clients WHERE client_id = ${String(clientId ?? "")} LIMIT 1`;
        const client = rows[0];
        const registered = client ? String(client.redirect_uris).split(" ").filter(Boolean) : [];
        const reject = (message) =>
            res.status(400).send(consentPage({ action, params: {}, user: req.user, clientName: client?.client_name, error: message }));

        if (type !== "code") return reject("This server only supports response_type=code.");
        if (!client) return reject("That client is not registered. Add the connector again from ChatGPT.");
        if (!redirectUri || !registered.includes(String(redirectUri))) return reject("That redirect address is not registered for this client.");
        if (method !== "S256" || !challenge) return reject("PKCE with S256 is required.");
        if (!req.user) {
            // Hand back to sign-in without losing the request: the connector will
            // retry once the person is signed in.
            return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
        }

        // The client (ChatGPT) may show this page inside its own window, so allow
        // it to be framed by the OAuth clients we support; X-Frame-Options does
        // not permit that, CSP frame-ancestors does.
        res.setHeader("Content-Security-Policy", "frame-ancestors 'self' https://chatgpt.com https://*.openai.com https://claude.ai https://*.anthropic.com");
        res.setHeader("Cache-Control", "no-store");
        res.type("html").send(
            consentPage({
                action,
                user: req.user,
                clientName: client.client_name,
                params: {
                    client_id: String(clientId),
                    redirect_uri: String(redirectUri),
                    state: String(state ?? ""),
                    code_challenge: String(challenge),
                    scope: String(req.query.scope ?? SCOPE),
                },
            }),
        );
    }),
);

/** Consent decision: approve mints a one-time code, deny returns the error. */
oauthRouter.post(
    "/authorize",
    asyncRoute(async (req, res) => {
        const body = req.body ?? {};
        const rows = await sql`SELECT * FROM mcp_clients WHERE client_id = ${String(body.client_id ?? "")} LIMIT 1`;
        const client = rows[0];
        const redirectUri = String(body.redirect_uri ?? "");
        if (!client || !String(client.redirect_uris).split(" ").includes(redirectUri)) {
            return res.status(400).json({ error: "invalid_request", error_description: "Unknown client or redirect URI." });
        }
        const back = new URL(redirectUri);
        if (body.state) back.searchParams.set("state", String(body.state));
        if (body.decision !== "approve") {
            back.searchParams.set("error", "access_denied");
            return res.redirect(back.toString());
        }
        if (!req.user) {
            return res.status(401).json({ error: "login_required", error_description: "Sign in to BlogFlow, then approve the connection." });
        }

        const code = `bf_code_${randomToken(24)}`;
        await sql`
            INSERT INTO mcp_codes (code_hash, user_id, client_id, redirect_uri, code_challenge, scope, expires_at, created_at)
            VALUES (${sha256(code)}, ${req.user.id}, ${client.client_id}, ${redirectUri}, ${String(body.code_challenge ?? "")},
                ${String(body.scope ?? SCOPE)}, ${new Date(Date.now() + CODE_TTL_MS).toISOString()}, ${nowIso()})`;
        await logActivity(req.user.id, "mcp", `Authorised “${client.client_name}” to use the MCP endpoint.`);
        back.searchParams.set("code", code);
        res.redirect(back.toString());
    }),
);

/**
 * Token endpoint: authorization_code (with PKCE) and refresh_token. Form encoded,
 * as OAuth requires; JSON is accepted too so a hand test is easy.
 */
oauthRouter.post(
    "/token",
    asyncRoute(async (req, res) => {
        cors(res);
        const params = { ...req.query, ...(req.body ?? {}) };
        const grantType = String(params.grant_type ?? "");
        res.setHeader("cache-control", "no-store");

        if (grantType === "refresh_token") {
            const tokens = await exchangeRefreshToken(String(params.refresh_token ?? ""), params.client_id ? String(params.client_id) : null);
            if (!tokens) return res.status(400).json({ error: "invalid_grant", error_description: "The refresh token is not valid." });
            return res.json(tokens);
        }

        if (grantType !== "authorization_code") {
            return res.status(400).json({ error: "unsupported_grant_type" });
        }

        const code = String(params.code ?? "");
        if (!code) return res.status(400).json({ error: "invalid_request", error_description: "A code is required." });
        const rows = await sql`SELECT * FROM mcp_codes WHERE code_hash = ${sha256(code)} AND used_at IS NULL LIMIT 1`;
        const grant = rows[0];
        if (!grant) return res.status(400).json({ error: "invalid_grant", error_description: "The code is not valid or was already used." });
        if (new Date(grant.expires_at).getTime() < Date.now()) {
            return res.status(400).json({ error: "invalid_grant", error_description: "The code expired. Connect again from ChatGPT." });
        }
        if (params.client_id && String(params.client_id) !== grant.client_id) {
            return res.status(400).json({ error: "invalid_grant", error_description: "client_id does not match the code." });
        }
        if (String(params.redirect_uri ?? "") !== grant.redirect_uri) {
            return res.status(400).json({ error: "invalid_grant", error_description: "redirect_uri does not match the code." });
        }
        // PKCE: sha256(verifier) must be the challenge that was approved.
        if (grant.code_challenge && s256(params.code_verifier ?? "") !== grant.code_challenge) {
            return res.status(400).json({ error: "invalid_grant", error_description: "The PKCE verifier does not match." });
        }

        const [client] = await sql`SELECT client_name FROM mcp_clients WHERE client_id = ${grant.client_id} LIMIT 1`;
        await sql`UPDATE mcp_codes SET used_at = ${nowIso()} WHERE code_hash = ${grant.code_hash}`;
        const tokens = await issueTokens({
            userId: grant.user_id,
            clientId: grant.client_id,
            scope: grant.scope,
            clientName: client?.client_name ?? "",
        });
        res.json(tokens);
    }),
);

/** Revoke a token (RFC 7009). The settings screen uses this to disconnect a client. */
oauthRouter.post(
    "/revoke",
    asyncRoute(async (req, res) => {
        cors(res);
        const token = String(req.body?.token ?? "");
        if (token) {
            await sql`
                UPDATE mcp_tokens SET revoked_at = ${nowIso()}
                WHERE access_hash = ${sha256(token)} OR refresh_hash = ${sha256(token)}`;
        }
        res.status(200).end();
    }),
);
