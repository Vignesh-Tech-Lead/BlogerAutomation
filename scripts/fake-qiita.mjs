#!/usr/bin/env node
/**
 * A stand-in Qiita instance for the smoke test.
 *
 *   node scripts/fake-qiita.mjs          # :4323
 *   QIITA_TEST_URL=http://127.0.0.1:4323 npm run smoke
 *
 * It follows https://qiita.com/api/v2/docs as closely as an integration needs:
 * `Authorization: Bearer <token>`, `GET /api/v2/authenticated_user` as the token
 * check, `POST /api/v2/items` to create an item, `PATCH /api/v2/items/:id` to
 * update it and `DELETE /api/v2/items/:id` to take it down. Unlike Mataroa there
 * is no draft state — an item is public the moment it exists — so the takedown is
 * a delete, and the item is really gone afterwards.
 *
 * It also enforces the tag rule the real API enforces (one to five tags, each at
 * most 32 characters), because a publish that omits tags must fail loudly here
 * rather than in production. Only one token is accepted, so the suite can prove a
 * bad token is refused before anything is stored.
 */
import express from "express";

const PORT = Number(process.env.PORT || 4323);
const VALID_TOKEN = "qiita-valid-token-123";
const USER = { id: "smoke_qiita", name: "Smoke Qiita", items_count: 0 };
const app = express();

app.use(express.json());

const authorised = (req) => req.headers.authorization === `Bearer ${VALID_TOKEN}`;
const refuse = (res) => res.status(401).json({ message: "Unauthorized", type: "unauthorized" });
const badRequest = (res, message) => res.status(400).json({ message, type: "bad_request" });

/** id → item. An item is public as soon as it is here. */
const items = new Map();
const newItemId = () => Math.random().toString(16).slice(2).padEnd(20, "0").slice(0, 20);
const urlFor = (id) => `http://127.0.0.1:${PORT}/${USER.id}/items/${id}`;

/** Qiita's own rule: 1–5 tags, each at most 32 characters. */
const validateTags = (tags) => {
    if (!Array.isArray(tags) || tags.length === 0) return "tags can't be blank";
    if (tags.length > 5) return "tags is too long (maximum is 5)";
    for (const tag of tags) {
        const name = String(tag?.name ?? "");
        if (!name) return "tags name can't be blank";
        if (name.length > 32) return `tags name is too long (maximum is 32 characters): ${name}`;
    }
    return null;
};

/** Reset hook for the suite: one run must not inherit another run's items. */
app.delete("/api/v2/items", (req, res) => {
    if (!authorised(req)) return refuse(res);
    items.clear();
    USER.items_count = 0;
    res.status(204).end();
});

app.get("/api/v2/authenticated_user", (req, res) => {
    if (!authorised(req)) return refuse(res);
    res.json({
        ...USER,
        items_count: items.size,
        description: "A stand-in Qiita account for the smoke test.",
        followees_count: 0,
        followers_count: 0,
        permanent_id: 1,
        profile_image_url: "",
        team_only: false,
    });
});

app.get("/api/v2/authenticated_user/items", (req, res) => {
    if (!authorised(req)) return refuse(res);
    res.json([...items.values()]);
});

app.post("/api/v2/items", (req, res) => {
    if (!authorised(req)) return refuse(res);
    const { title, body = "", tags } = req.body ?? {};
    if (!title) return badRequest(res, "title can't be blank");
    if (!body) return badRequest(res, "body can't be blank");
    const tagError = validateTags(tags);
    if (tagError) return badRequest(res, tagError);

    const id = newItemId();
    const now = new Date().toISOString();
    const item = {
        id,
        title,
        body,
        rendered_body: `<h1>${title}</h1>`,
        tags,
        private: req.body?.private === true,
        url: urlFor(id),
        created_at: now,
        updated_at: now,
        user: { id: USER.id, name: USER.name },
        likes_count: 0,
        comments_count: 0,
        stocks_count: 0,
    };
    items.set(id, item);
    res.status(201).json(item);
});

app.get("/api/v2/items/:id", (req, res) => {
    if (!authorised(req)) return refuse(res);
    const item = items.get(req.params.id);
    if (!item) return res.status(404).json({ message: "Not found", type: "not_found" });
    res.json(item);
});

app.patch("/api/v2/items/:id", (req, res) => {
    if (!authorised(req)) return refuse(res);
    const item = items.get(req.params.id);
    if (!item) return res.status(404).json({ message: "Not found", type: "not_found" });
    const { title, body, tags } = req.body ?? {};
    if (title === undefined) return badRequest(res, "title can't be blank");
    if (tags !== undefined) {
        const tagError = validateTags(tags);
        if (tagError) return badRequest(res, tagError);
        item.tags = tags;
    }
    if (body !== undefined) item.body = body;
    item.title = title;
    item.updated_at = new Date().toISOString();
    res.json(item);
});

app.delete("/api/v2/items/:id", (req, res) => {
    if (!authorised(req)) return refuse(res);
    const item = items.get(req.params.id);
    if (!item) return res.status(404).json({ message: "Not found", type: "not_found" });
    items.delete(req.params.id);
    res.json(item);
});

app.listen(PORT, "0.0.0.0", () => console.log(`fake qiita listening on http://127.0.0.1:${PORT}`));
