#!/usr/bin/env node
/**
 * A stand-in Forem instance for the smoke test.
 *
 *   node scripts/fake-forem.mjs            # :4321
 *   FOREM_TEST_URL=http://127.0.0.1:4321 npm run smoke
 *
 * It implements the two calls BlogFlow makes — `GET /api/users/me` (the key check)
 * and `POST /api/articles` (publishing) — and only accepts one key, so the suite
 * can prove that an invalid key is rejected before anything is stored.
 */
import express from "express";

const PORT = Number(process.env.PORT || 4321);
const VALID_KEY = "forem-valid-key-123";
const app = express();

app.use(express.json());

const authorised = (req) => req.headers["api-key"] === VALID_KEY;

app.get("/api/users/me", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ error: "unauthorized" });
    res.json({ id: 1, username: "vignesh", name: "Vignesh" });
});

// Articles are kept so publishing and taking one down again can both be proven.
const articles = new Map();
let nextId = 1;

app.post("/api/articles", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ error: "unauthorized" });
    const id = nextId++;
    const article = {
        id,
        title: req.body?.article?.title ?? "",
        url: `http://127.0.0.1:${PORT}/article/${id}`,
        published: req.body?.article?.published !== false,
    };
    articles.set(id, article);
    res.status(201).json(article);
});

// Forem's unpublish: PUT /api/articles/:id with `published: false`.
app.put("/api/articles/:id", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ error: "unauthorized" });
    const article = articles.get(Number(req.params.id));
    if (!article) return res.status(404).json({ error: "not found" });
    article.published = req.body?.article?.published ?? false;
    res.json(article);
});

app.get("/api/articles", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ error: "unauthorized" });
    res.json([...articles.values()]);
});

app.listen(PORT, "0.0.0.0", () => console.log(`fake forem listening on http://127.0.0.1:${PORT}`));
