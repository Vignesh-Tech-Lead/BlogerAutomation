import { app, ensureBootstrapped } from "../server/src/app.js";

/**
 * Vercel serverless entry point. Every /api/* request is rewritten here
 * (see vercel.json), so the Express app handles routing, auth and the recycle
 * engine exactly as it does locally.
 *
 * The first request warms the function: schema bootstrap + optional operator
 * admin provisioning. There is no seeding — a production database stays empty
 * until real people sign up.
 */
export default async function handler(req, res) {
    try {
        await ensureBootstrapped();
    } catch (error) {
        // Never take the whole API down because bootstrap failed: the route
        // handlers will surface a precise 503 (see app.js error handler).
        console.error("[bootstrap]", error.message);
    }
    return app(req, res);
}
