import { app, ensureSeed } from "../server/src/app.js";
import { ensureSchemaOnce } from "../server/src/schema.js";

/**
 * Vercel serverless entry point. Every /api/* request is rewritten here
 * (see vercel.json), so the Express app handles routing, auth and the recycle
 * engine exactly as it does locally.
 */
export default async function handler(req, res) {
    await ensureSchemaOnce();
    await ensureSeed();
    return app(req, res);
}
