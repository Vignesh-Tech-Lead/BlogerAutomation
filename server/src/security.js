import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/**
 * Password hashing with scrypt + per-user random salt.
 * Format: scrypt$N$r$p$saltHex$hashHex
 */
export function hashPassword(password) {
    const salt = randomBytes(16);
    const derived = scryptSync(password, salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS);
    return ["scrypt", SCRYPT_OPTIONS.N, SCRYPT_OPTIONS.r, SCRYPT_OPTIONS.p, salt.toString("hex"), derived.toString("hex")].join("$");
}

export function verifyPassword(password, stored) {
    try {
        const [scheme, N, r, p, saltHex, hashHex] = String(stored).split("$");
        if (scheme !== "scrypt") return false;
        const expected = Buffer.from(hashHex, "hex");
        const derived = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length, {
            N: Number(N),
            r: Number(r),
            p: Number(p),
            maxmem: 64 * 1024 * 1024,
        });
        return expected.length === derived.length && timingSafeEqual(expected, derived);
    } catch {
        return false;
    }
}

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
