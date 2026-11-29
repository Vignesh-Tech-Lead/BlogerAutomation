import { createHash, randomBytes } from "node:crypto";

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

export const addDays = (date, days) => new Date(new Date(date).getTime() + days * 24 * 60 * 60 * 1000);
