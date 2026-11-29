#!/usr/bin/env node
/**
 * A stand-in Outrank for the smoke test.
 *
 *   node scripts/fake-outrank.mjs          # :4324
 *   OUTRANK_TEST_URL=http://127.0.0.1:4324 npm run smoke
 *
 * It follows https://www.outrank.so/docs/api as closely as an integration needs:
 * everything lives under `/api/agent/v1`, `Authorization: Bearer outr_live_…`,
 * `GET /auth/whoami` as the key check, `POST /articles` to create an article,
 * `POST /articles/:id/sync` to push an edit to the "CMS", and
 * `DELETE /articles/:id` to take it down. Answers are wrapped in `{ ok, data }`,
 * as the real API does.
 *
 * Two rules are enforced because the integration depends on them: an article is
 * only created for a known product (`product_id` is required), and `publish: true`
 * is what sends it live — so a publish that forgets the flag must fail here.
 */
import express from "express";

const PORT = Number(process.env.PORT || 4324);
const VALID_KEY = "outr_live_smoke_key_123";
const BASE = "/api/agent/v1";
const PRODUCT_ID = "8f1c2f7e-1c34-4e63-9a3d-2b7f6d4a9e10";
const app = express();

app.use(express.json());

const authorised = (req) => req.headers.authorization === `Bearer ${VALID_KEY}`;
const refuse = (res) => res.status(401).json({ error: { type: "unauthorized", message: "Invalid API key" } });

/** id → article. An article is live once it has been created with publish: true. */
const articles = new Map();
const newId = () => Math.random().toString(16).slice(2).padEnd(12, "0").slice(0, 12);
const urlFor = (id) => `http://127.0.0.1:${PORT}/blog/${id}`;

/** Reset hooks for the suite: one run must not inherit another run's articles. */
app.delete(`${BASE}/articles`, (req, res) => {
    if (!authorised(req)) return refuse(res);
    articles.clear();
    res.json({ ok: true, data: { deleted: true } });
});

app.get(`${BASE}/auth/whoami`, (req, res) => {
    if (!authorised(req)) return refuse(res);
    res.json({
        ok: true,
        data: {
            user: { email: "smoke@outrank.test", role: "admin" },
            organization: {
                id: "org_smoke_0001",
                onboarded: true,
                subscribed: true,
                article_credits_used: articles.size,
                article_credits_limit: 30,
                article_credits_remaining: 30 - articles.size,
                product_count: 1,
            },
            api_key: { name: "smoke" },
            entitlements: { toolsets: { core: "full", articles: "full" }, unverified_toolsets: {}, flows: { articles: true } },
        },
    });
});

app.get(`${BASE}/products`, (req, res) => {
    if (!authorised(req)) return refuse(res);
    res.json({ ok: true, data: [{ id: PRODUCT_ID, name: "Smoke site", url: "https://smoke.example.com" }] });
});

app.get(`${BASE}/articles`, (req, res) => {
    if (!authorised(req)) return refuse(res);
    res.json({ ok: true, data: [...articles.values()] });
});

app.post(`${BASE}/articles`, (req, res) => {
    if (!authorised(req)) return refuse(res);
    const { product_id, title, content_html, meta_description, publish } = req.body ?? {};
    if (!product_id) return res.status(400).json({ error: { type: "invalid_request", message: "product_id is required" } });
    if (product_id !== PRODUCT_ID) return res.status(404).json({ error: { type: "not_found", message: "Product not found" } });
    if (!title) return res.status(400).json({ error: { type: "invalid_request", message: "title is required" } });
    if (!content_html) return res.status(400).json({ error: { type: "invalid_request", message: "content_html is required" } });

    const id = newId();
    const article = {
        id,
        product_id,
        title,
        content_html,
        meta_description: meta_description ?? "",
        // `publish: true` is what pushes it to the CMS; without it the article
        // stays in Outrank and is not live anywhere.
        published: publish === true,
        url: publish === true ? urlFor(id) : "",
        synced_at: null,
    };
    articles.set(id, article);
    res.status(201).json({ ok: true, data: article });
});

app.get(`${BASE}/articles/:id`, (req, res) => {
    if (!authorised(req)) return refuse(res);
    const article = articles.get(req.params.id);
    if (!article) return res.status(404).json({ error: { type: "not_found", message: "Article not found" } });
    res.json({ ok: true, data: article });
});

/** An edit is pushed to the connected CMS; the article id is the same one. */
app.post(`${BASE}/articles/:id/sync`, (req, res) => {
    if (!authorised(req)) return refuse(res);
    const article = articles.get(req.params.id);
    if (!article) return res.status(404).json({ error: { type: "not_found", message: "Article not found" } });
    const { title, content_html, meta_description } = req.body ?? {};
    if (title) article.title = title;
    if (content_html) article.content_html = content_html;
    if (meta_description !== undefined) article.meta_description = meta_description;
    article.synced_at = new Date().toISOString();
    res.json({ ok: true, data: article });
});

app.delete(`${BASE}/articles/:id`, (req, res) => {
    if (!authorised(req)) return refuse(res);
    const article = articles.get(req.params.id);
    if (!article) return res.status(404).json({ error: { type: "not_found", message: "Article not found" } });
    articles.delete(req.params.id);
    res.json({ ok: true, data: article });
});

app.listen(PORT, "0.0.0.0", () => console.log(`fake outrank listening on http://127.0.0.1:${PORT}`));
