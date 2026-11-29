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

app.post("/api/articles", (req, res) => {
    if (!authorised(req)) return res.status(401).json({ error: "unauthorized" });
    res.status(201).json({ id: 1, title: req.body?.article?.title ?? "", url: "http://127.0.0.1/article/1" });
});

app.listen(PORT, "0.0.0.0", () => console.log(`fake forem listening on http://127.0.0.1:${PORT}`));
