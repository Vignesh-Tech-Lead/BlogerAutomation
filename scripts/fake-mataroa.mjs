#!/usr/bin/env node
/**
 * A stand-in Mataroa instance for the smoke test.
 *
 *   node scripts/fake-mataroa.mjs          # :4322
 *   MATAROA_TEST_URL=http://127.0.0.1:4322 npm run smoke
 *
 * It follows https://mataroa.blog/api/docs/ as closely as an integration needs:
 * `Authorization: Bearer <key>`, JSON bodies, a trailing slash on every path,
 * `GET /api/posts/` as the key check, `POST /api/posts/` to create a post, and
 * `PATCH /api/posts/<slug>/` with an empty `published_at` to unpublish it. Only
 * one key is accepted, so the suite can prove a bad key is refused before
 * anything is stored.
 */
import express from "express";

const PORT = Number(process.env.PORT || 4322);
const VALID_KEY = "mataroa-valid-key-123";
const app = express();

// Mataroa takes the fields directly — there is no `article` wrapper.
app.use(express.json());

const authorised = (req) => req.headers.authorization === `Bearer ${VALID_KEY}`;

const slugify = (title) =>
    String(title)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "post";

/** slug → post. Kept so publishing and taking one down can both be proven. */
const posts = new Map();

// A reset hook for the suite: one run must not inherit another run's posts.
app.delete("/api/posts/", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ ok: false, error: "unauthorized" });
    posts.clear();
    res.json({ ok: true });
});

app.get("/api/posts/", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ ok: false, error: "unauthorized" });
    res.json({ ok: true, post_list: [...posts.values()] });
});

app.post("/api/posts/", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ ok: false, error: "unauthorized" });
    const { title, body = "", published_at = null } = req.body ?? {};
    if (!title) return res.status(400).json({ ok: false, error: "title is required" });
    const slug = slugify(title);
    const post = {
        title,
        slug,
        body,
        published_at: published_at || null,
        url: `http://127.0.0.1:${PORT}/blog/${slug}/`,
    };
    posts.set(slug, post);
    res.status(201).json({ ok: true, slug, url: post.url });
});

app.get("/api/posts/:slug/", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ ok: false, error: "unauthorized" });
    const post = posts.get(req.params.slug);
    if (!post) return res.status(404).json({ ok: false, error: "not found" });
    res.json({ ok: true, ...post });
});

// Mataroa unpublishes with an empty `published_at`; this accepts the full patch.
app.patch("/api/posts/:slug/", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ ok: false, error: "unauthorized" });
    const post = posts.get(req.params.slug);
    if (!post) return res.status(404).json({ ok: false, error: "not found" });
    const { title, body, published_at } = req.body ?? {};
    if (title !== undefined) post.title = title;
    if (body !== undefined) post.body = body;
    if (published_at !== undefined) post.published_at = published_at || null;
    res.json({ ok: true, slug: post.slug, url: post.url });
});

app.delete("/api/posts/:slug/", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ ok: false, error: "unauthorized" });
    posts.delete(req.params.slug);
    res.json({ ok: true });
});

app.listen(PORT, "0.0.0.0", () => console.log(`fake mataroa listening on http://127.0.0.1:${PORT}`));
