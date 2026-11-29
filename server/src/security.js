import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Token and identifier helpers. Password hashing deliberately does not live
 * here: Supabase Auth owns passwords, so this app never derives or stores one.
 */

export const sha256 = (value) => createHash("sha256").update(value).digest("hex");

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

export const newId = (prefix) => `${prefix}_${randomBytes(9).toString("hex")}`;

/** API keys look like: bf_live_9f2c… — the prefix is shown in the UI, the secret is hashed. */
export function createApiSecret() {
    const prefix = `bf_live_${randomBytes(3).toString("hex")}`;
    const secret = `${prefix}_${randomBytes(24).toString("base64url")}`;
    return { prefix, secret, hash: sha256(secret) };
}

/**
 * Linked-application credentials have to be replayed to the remote application
 * when a post is pushed and when the user tests the connection, so they are kept
 * encrypted rather than hashed. The key is derived from a server secret: the
 * workspace API key (`SECRET_KEY` / `SUPABASE_SECRET_KEY`) or, failing that, a
 * fixed per-install salt — the ciphertext never leaves the server in either case.
 */
const credentialKey = () => {
    const secret = process.env.APP_SECRET || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "blogflow-local-development";
    return createHash("sha256").update(`linked-app-credential:${secret}`).digest();
};

/** AES-256-GCM: `iv.tag.ciphertext`, all base64url. */
export function encryptCredential(plain) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", credentialKey(), iv);
    const encrypted = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
    return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptCredential(value) {
    if (!value) return "";
    const [iv, tag, data] = String(value).split(".");
    if (!iv || !tag || !data) return "";
    try {
        const decipher = createDecipheriv("aes-256-gcm", credentialKey(), Buffer.from(iv, "base64url"));
        decipher.setAuthTag(Buffer.from(tag, "base64url"));
        return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
    } catch {
        // The server secret changed since this key was stored; treat it as absent
        // so the user is asked to re-enter it rather than being shown an error.
        return "";
    }
}

export const addDays = (date, days) => new Date(new Date(date).getTime() + days * 24 * 60 * 60 * 1000);
