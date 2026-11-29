/**
 * Images in post bodies.
 *
 * A post body is Markdown, so an image is a Markdown image — `![alt](url)` —
 * which every application BlogFlow publishes to already understands. What this
 * module adds is a place for the *file* to live: on Vercel there is no writable
 * disk, so an upload goes to Supabase Storage and the Markdown points at the
 * public object URL. When Storage is not configured the upload still succeeds as
 * a data URL (the same bytes, inlined), so the composer works on a laptop with
 * no network at all — big files are only refused when there is nowhere to put
 * them.
 *
 * The rules, which the API enforces and the composer mirrors:
 *
 *   accept   image/png, image/jpeg, image/gif, image/webp (by magic bytes, not
 *            the declared type — a renamed file is not an image)
 *   limit    2 MB inlined (data URL), 10 MB uploaded
 *   naming   `<userId>/<yyyy-mm>/<uuid>.<ext>`, no client-chosen names
 */
import { newId } from "./security.js";

export const IMAGE_BUCKET = "post-images";
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_INLINE_BYTES = 2 * 1024 * 1024;

const TYPES = {
    png: { mime: "image/png", ext: "png" },
    jpg: { mime: "image/jpeg", ext: "jpg" },
    gif: { mime: "image/gif", ext: "gif" },
    webp: { mime: "image/webp", ext: "webp" },
};

/** Supabase project URL, or null when the deployment has no Storage configured. */
export const storageProjectUrl = () => {
    const raw = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
    if (!raw) return null;
    try {
        return new URL(raw).toString().replace(/\/+$/, "");
    } catch {
        return null;
    }
};

const storageKey = () => {
    const key =
        process.env.SUPABASE_SECRET_KEY ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_SERVICE_KEY ||
        "";
    return String(key).trim();
};

export const storageConfigured = () => Boolean(storageProjectUrl() && storageKey());

/** The first bytes of a buffer decide what it is; the file extension does not. */
export const sniffImage = (buffer) => {
    if (!buffer || buffer.length < 12) return null;
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return TYPES.png;
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return TYPES.jpg;
    if (buffer.subarray(0, 6).toString("ascii") === "GIF87a" || buffer.subarray(0, 6).toString("ascii") === "GIF89a") return TYPES.gif;
    if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return TYPES.webp;
    return null;
};

export const imageDataUrl = (buffer, type) => `data:${type.mime};base64,${buffer.toString("base64")}`;

/** https(s) address, or an uploaded image inlined as a data URL. */
export const isImageReference = (value) =>
    /^https?:\/\/[^\s]+$/i.test(value) || /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(String(value || ""));

const readSize = (buffer) => {
    // PNG and GIF carry their size in a fixed header; JPEG and WebP are walked.
    try {
        if (buffer.subarray(0, 4).toString("ascii") === "RIFF") {
            return { width: buffer.readUInt16LE(26), height: buffer.readUInt16LE(28) };
        }
        if (buffer[1] === 0x50) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
        if (buffer.subarray(0, 3).toString("ascii") === "GIF") {
            return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
        }
        if (buffer[0] === 0xff && buffer[1] === 0xd8) {
            let offset = 2;
            while (offset < buffer.length - 9) {
                if (buffer[offset] !== 0xff) break;
                const marker = buffer[offset + 1];
                const length = buffer.readUInt16BE(offset + 2);
                if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
                    return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
                }
                offset += 2 + length;
            }
        }
    } catch {
        // A truncated header is not fatal: a size is nice to have, not required.
    }
    return null;
};

/**
 * Put the bytes in Supabase Storage and return a URL a blog can load.
 *
 * The bucket is created on first use and made public: an image in a published
 * post has to load for readers who are not signed in to BlogFlow.
 */
export async function uploadToStorage({ userId, buffer, type }) {
    const project = storageProjectUrl();
    const key = storageKey();
    if (!project || !key) throw new Error("no-storage");
    const objectPath = `${userId}/${new Date().toISOString().slice(0, 7)}/${newId("img")}.${type.ext}`;
    const endpoint = `${project}/storage/v1/object/${IMAGE_BUCKET}/${objectPath}`;

    const put = async () =>
        fetch(endpoint, {
            method: "POST",
            headers: {
                authorization: `Bearer ${key}`,
                apikey: key,
                "content-type": type.mime,
                "x-upsert": "true",
                "cache-control": "public, max-age=31536000",
            },
            body: buffer,
        });

    let response = await put();
    if (!response.ok) {
        const text = await response.text();
        // A first upload into a project that has never had a bucket fails here.
        if (/bucket/i.test(text) && /not found|does not exist/i.test(text)) {
            await createBucket(project, key);
            response = await put();
        } else {
            throw new Error(`Supabase Storage refused the upload (${response.status})${text ? ` — ${text.slice(0, 160)}` : ""}`);
        }
    }
    if (!response.ok) {
        const text = await response.text();
        throw new Error(`Supabase Storage refused the upload (${response.status})${text ? ` — ${text.slice(0, 160)}` : ""}`);
    }
    return `${project}/storage/v1/object/public/${IMAGE_BUCKET}/${objectPath}`;
}

async function createBucket(project, key) {
    const response = await fetch(`${project}/storage/v1/bucket`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, apikey: key, "content-type": "application/json" },
        body: JSON.stringify({
            id: IMAGE_BUCKET,
            name: IMAGE_BUCKET,
            public: true,
            file_size_limit: MAX_UPLOAD_BYTES,
            allowed_mime_types: Object.values(TYPES).map((entry) => entry.mime),
        }),
    });
    // "already exists" is a success for our purposes.
    if (!response.ok && response.status !== 409) {
        const text = await response.text();
        if (!/already exists|duplicate/i.test(text)) {
            throw new Error(`The image bucket could not be created (${response.status})${text ? ` — ${text.slice(0, 160)}` : ""}`);
        }
    }
}

/**
 * Validate one upload and store it. Returns what the composer needs to insert a
 * Markdown image: a URL, the alt text it was given, and the stored size.
 */
export async function storeImage({ userId, buffer, name }) {
    const type = sniffImage(buffer);
    if (!type) {
        throw Object.assign(new Error("That file is not a PNG, JPEG, GIF or WebP image."), { status: 400 });
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
        throw Object.assign(new Error(`Keep the image under ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`), { status: 413 });
    }

    // Storage when the deployment has it. When it does not — a local machine, or a
    // project without a secret key — the bytes are inlined instead of failing the
    // upload; only a file too big to inline in that case is refused.
    let url;
    let stored = "inline";
    let reason = null;
    if (storageConfigured()) {
        try {
            url = await uploadToStorage({ userId, buffer, type });
            stored = "storage";
        } catch (error) {
            reason = error instanceof Error ? error.message : "Storage refused the upload.";
        }
    }
    if (stored === "inline") {
        if (buffer.length > MAX_INLINE_BYTES) {
            const megabytes = Math.round(MAX_INLINE_BYTES / (1024 * 1024));
            throw Object.assign(
                new Error(
                    reason
                        ? `Supabase Storage is not reachable (${reason.slice(0, 120)}), and images that are inlined here have to stay under ${megabytes} MB.`
                        : `This deployment stores images inline, so keep them under ${megabytes} MB.`,
                ),
                { status: 413 },
            );
        }
        url = imageDataUrl(buffer, type);
    }

    const size = readSize(buffer);
    const alt = String(name || "")
        .replace(/\.[a-z0-9]+$/i, "")
        .replace(/[-_]+/g, " ")
        .trim()
        .slice(0, 160);
    return {
        url,
        alt,
        stored,
        // Why the file was inlined rather than uploaded, when that was the case.
        ...(reason && stored === "inline" ? { note: reason } : {}),
        bytes: buffer.length,
        width: size?.width ?? null,
        height: size?.height ?? null,
        markdown: `![${alt}](${url})`,
    };
}

/** `data:image/png;base64,…` → bytes, for callers that paste instead of upload. */
export const decodeDataUrl = (value) => {
    const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/=\s]+)$/i.exec(String(value || "").trim());
    if (!match) return null;
    return { type: match[1], buffer: Buffer.from(match[2], "base64") };
};
