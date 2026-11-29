# BlogFlow — Blog Post Automation

A complete blog post automation application: a split-screen Supabase sign-in, an analytics dashboard in one classic ink palette, a post pipeline written on a full-page rich-text editor, linked applications, and a settings area where you invite people and plan your **MCP servers** and the **API recycle period**. Accounts live in **Supabase Auth** — invite-only, one role, no sign-up form.

Built with **React 19 + Vite + TypeScript + Tailwind CSS v4**, with all controls rendered by **[MUI (Material UI)](https://github.com/mui/material-ui)**. The backend is an **Express** API on **Supabase Postgres**, with identity delegated to **Supabase Auth**, deployed as a Vercel serverless function.

---

## The recycle period (the core rule)

> “What is the recycle period? We enter the number of days, and the day a published blog reaches that period it is removed from my platform.”

That is exactly how it works:

1. You set a **recycle period in days** (1 – 365) in **Settings → API recycle period**.
2. When a post is published, the server stamps it with
   `unpublish_at = published_at + recycle period`.
3. A scheduler runs **on every dashboard load** and from a **scheduled `/api/cron/recycle` job** (every 60s in local dev, hourly via Vercel Cron in production). Any published post whose `unpublish_at` has passed is moved to **recycled**, and the article is taken down from every linked application that received it automatically (Forem: `PUT /api/articles/:id` with `published: false`).
4. Recycled posts are never deleted. They stay in **My Blogs → Recycled**, where you can **restore** them to drafts and republish (which starts a brand new period).
5. Changing the period **re-stamps every live post** immediately, so the new window applies to content that is already published. The settings screen previews the exact removal date for each live post before you save.
6. API keys keep their **own** rotation window, chosen per key: every week, every month, every 3 months, every 6 months, every year, or **never**. The recycle period never moves a key's expiry (see *API key rotation* below).

---

## API key rotation

Rotation is asked for when a key is created — it is a property of the key, not a
global 30-day timer:

| Choice | Window |
| --- | --- |
| Every week | 7 days |
| Every month | one calendar month (the default) |
| Every 3 months | one calendar quarter |
| Every 6 months | half a year |
| Every year | 12 months |
| Never | no expiry; the key stays active until it is revoked |

- `POST /settings/api-keys` and `POST /settings/api-keys/:id/rotate` take
  `{"rotation": "1w" | "1m" | "3m" | "6m" | "1y" | "never"}`. Leaving it out uses
  the workspace default; rotating without a choice restarts the **same** window
  the key was issued with.
- `PUT /settings/api-keys/rotation` sets the default for **new** keys. It never
  moves a key that already exists, and it is logged to the settings audit trail.
- A key that is due within the last fifth of its own window is flagged
  `rotating`; `never` keys are always `active`.
- The expiry is a real `expires_at` (`NULL` for never); `x-api-key` requests with
  an expired or revoked secret are rejected.
- `supabase/migrations/20261129235500_api_key_rotation.sql` adds
  `api_settings.key_rotation` and `api_keys.rotation` and makes `expires_at`
  nullable.

---

## What is included

| Area | Details |
| --- | --- |
| **Login** | Split-screen design: gradient brand panel with a live mini-chart on the left, sign-in form on the right. Credentials are checked by **Supabase Auth**; the API issues its own httpOnly session cookie so the browser never holds a Supabase token. Show/hide password, rate limiting (6 attempts / 10 min), and a clear setup notice if the deployment has no Supabase keys yet. There is **no demo account and no sign-up form**. |
| **Identity** | Accounts are created **only by invitation** — from Settings → Account (*Send invite*, via the Supabase service key) or from the Supabase dashboard. One role for everyone. Passwords, email confirmation and password resets are Supabase's job; this app stores no password hash. |
| **Dashboard** | Greeting hero with recycle-pipeline summary, four colourful KPI cards, publishing-vs-recycling area chart (Recharts), library-mix donut, recycle countdown list, automation activity feed, recent posts table, workspace configuration snapshot. |
| **Blogs** | Card grid of every post (published / scheduled / draft / recycled), featured post, filter tabs, debounced search, cover gradients, recycle countdowns. |
| **My Blogs** | Personal library with per-status counts, inline actions (publish, recycle now, restore, edit, details, delete), detail drawer with full metadata and an edit modal. |
| **Library** | **Add from library** opens a picker with every application in the catalogue — dev.to / Forem, Mataroa, Qiita and Outrank — with its logo, name, one-line description and protocol, instead of jumping straight to dev.to. Choosing one opens its key form (with a *Choose another* link back); an entry that is already linked is marked. Logos come from each application's own CDN, with a letter tile as the fallback if an image cannot load. |
| **Linked Application** | Added from the library by its API key alone, or configured by hand with **name**, **URL** and **API key** (encrypted, shown only as a masked hint). Per-application icon actions: pause/resume auto-publish, test, edit, remove (with confirmation). |
| **Settings → Account** | Editable display name, member-since / last sign-in, a pointer to Supabase for password resets, and an invite form listing pending invites. |
| **Settings → API recycle period** | Day slider + presets + numeric input, auto-recycle switch, grace period, **live schedule preview table** (removal date + days left for each live post), and instant re-stamping of live posts on save. |
| **Editing** | **Every post opens in the editor**, whatever its state: a draft, one Claude wrote over MCP, a scheduled one, a recycled one (editing it brings it back to drafts) and a post that is already live. The title in either list is a link into `/blogs/:id/edit`, so review is one click from wherever you are. Saving a post that is live on an application **updates that article too** (Forem `PUT /api/articles/:id`, Mataroa `PATCH /api/posts/<slug>/`), so what you review is what readers get; the composer names the applications it updated, or which one refused and why. |
| **Settings → MCP servers** | The workspace's own MCP endpoint with a copy-ready URL and the exact ChatGPT steps, the list of apps currently authorised (disconnect any), plus registration of other HTTP/SSE/stdio servers. |
| **Settings → API keys** | Create with scopes **and a rotation period** (week / month / 3 months / 6 months / year / never), one-time secret reveal, rotate (restarts the key's own window), revoke. Each key shows its window, created date and either its next rotation with days left or “never expires”. A workspace default decides what a new key gets. API keys authenticate real requests (`x-api-key`). |
| **Scheduling** | **Publish later** in the composer and on any draft: a calendar day + time (with one-click presets), a cancel that returns the post to a plain draft, and **publish now** to override a future date. Scheduled posts show when they go out; the sweep that publishes them runs on every read plus the nightly cron, so a missed minute is harmless. |
| **Create blog** | A dedicated page (not a dialog) at `/blogs/new`: title, Plate rich-text editor with a two-row document toolbar (block style, font family and size, bold/italic/underline/strike/inline code/highlight; alignment, lists, quote, link, divider, code block, table, images), **cover image**, summary, category, tags, plus *Save draft* / *Publish*. The editor stores Markdown, so published content stays plain text. Every font family in the toolbar loads from Google Fonts on demand (`web/src/lib/fonts.ts`), so the chosen face is the face shown; tables render as real `<table>/<tbody>/<tr>/<th>/<td>` with hairline borders and a header row, and a row/column menu follows the caret.
| **Images** | Three ways in: **Insert image** in the toolbar (upload a file or paste an image URL, with a preview and alt text), **drop** a file onto the writing surface, or **paste** one from the clipboard. A picture renders in the document as a picture and is saved as `![alt](url)`, which dev.to and Mataroa both render. Files go to **Supabase Storage** (bucket `post-images`, created on first use, public read, long cache) and the post carries only the URL; with no Storage configured the image is inlined as a data URL instead of failing, so the composer works offline. A **cover image** is uploaded or linked the same way, and the list views show it in place of the tint. |
| **Extras** | Toasts (Sonner), skeleton loaders, empty states, responsive down to mobile, settings audit trail + activity log. |

MUI components used: AppBar/Toolbar, Container, Paper/Card, Table family, Dialog, TextField (incl. `select` and multiline), Button/IconButton, Checkbox, Switch, Slider, Chip, Menu, Alert, Avatar, Tooltip, and `@mui/icons-material`. The theme lives in `web/src/theme/mui.ts` (flat surfaces, no elevation) and is applied by `web/src/theme/MuiProvider.tsx`.

---

## Run it

### 1. Database (Supabase Postgres)

Create a Supabase project and copy **Project Settings → Database → Connection string → Transaction pooler**:

```bash
export DATABASE_URL="postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres"
```

Any Postgres works for local development, for example
`docker run --rm -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16` with
`DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres`.

The schema is created automatically on the first API request (idempotent
`CREATE TABLE IF NOT EXISTS` bootstrap). You can also do it explicitly:

```bash
npm run db:migrate    # create the 10 tables + enable RLS (inserts no data)
npm run db:reset      # destructive: drop everything (needs CONFIRM_RESET=yes)
```

The database starts **completely empty** — no demo workspace, no sample posts,
no shared credentials. Accounts are **not** created here: they live in Supabase
Auth and arrive by invitation (see [DEPLOYMENT.md](./DEPLOYMENT.md#3-accounts-invited-from-supabase-there-is-no-sign-up-form)).
Invite the first person from Supabase → Authentication → Users → *Invite user*,
then sign in at `/login`; their workspace is created on first sign-in.

### 2. App

```bash
npm install
npm run dev          # API on :4000 + Vite on :5173
```

Open <http://localhost:5173>.

Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` first, then sign in at `/login` with an
account you invited from Supabase. Invite the rest of the team from
**Settings → Account** (that also needs `SUPABASE_SECRET_KEY`).

Working offline? `npm run auth:stub` starts a local Supabase-Auth-compatible stub
with two test accounts (`smoke@blogflow.test` / `Strong#Pass2026`); point
`SUPABASE_URL` at it to exercise the whole flow without network access.

### Other scripts

```bash
npm run dev:server   # API only (node --watch)
npm run dev:web      # frontend only
npm run build        # production build of the SPA
npm run smoke        # 184-check API suite (needs a running API + Supabase auth)
npm run fake:forem   # stand-in Forem on :4321 — FOREM_TEST_URL for the smoke test
npm run fake:mataroa # stand-in Mataroa on :4322 — MATAROA_TEST_URL for the smoke test
npm run fake:qiita   # stand-in Qiita on :4323 — QIITA_TEST_URL for the smoke test
npm run fake:outrank # stand-in Outrank on :4324 — OUTRANK_TEST_URL for the smoke test
```

With those stand-ins running, the suite also proves that dev.to, Mataroa, Qiita and Outrank
actually accept a publish, take an edit, and take the article back down:

```bash
FOREM_TEST_URL=http://127.0.0.1:4321 MATAROA_TEST_URL=http://127.0.0.1:4322 \
QIITA_TEST_URL=http://127.0.0.1:4323 OUTRANK_TEST_URL=http://127.0.0.1:4324 npm run smoke
```

### Deploy to Vercel

See [DEPLOYMENT.md](./DEPLOYMENT.md). In short: import the repo, set the
Supabase database settings (`SUPABASE_DB_USER` / `SUPABASE_DB_PASSWORD` /
`SUPABASE_DB_HOST`, or one `DATABASE_URL`), the Supabase Auth keys
(`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`), optionally
`CRON_SECRET`, and deploy.
`vercel.json` routes `/api/(.*)` to the Express app in `api/index.js`, serves
`web/dist`, and registers the hourly recycle cron.

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | – | Full Supabase/Postgres connection string |
| `SUPABASE_DB_USER` | – | Pooler user, e.g. `blogflow_app.<ref>` |
| `SUPABASE_DB_PASSWORD` | – | Password for that role (sensitive) |
| `SUPABASE_DB_HOST` | `aws-1-ap-south-1.pooler.supabase.com` | Pooler host |
| `SUPABASE_DB_PORT` | `6543` | Transaction pooler port |
| `SUPABASE_URL` | – | `https://<ref>.supabase.co` — used for all auth calls |
| `SUPABASE_PUBLISHABLE_KEY` | – | Public `sb_publishable_…` key — sign-in + browser reset |
| `SUPABASE_SECRET_KEY` | – | Secret `sb_secret_…` — lets the API send invites |
| `APP_URL` | request origin | Base URL for invite redirects |
| `PORT` | `4000` | API port for local dev |
| `CRON_SECRET` | – | Protects `/api/cron/recycle` |
| `PG_POOL_MAX` | `4` | Pool size per serverless instance |

## Project layout

```
api/
  index.js             Vercel serverless entry → Express app (all /api routes)
  cron/recycle.js      Scheduled recycle sweep invoked by Vercel Cron
server/
  src/app.js           Express app: JSON, cookie auth, schema bootstrap, routes
  src/index.js         Local dev server + 60s in-process recycle scheduler
  src/db.js            Supabase Postgres pool (ISO timestamp parsing)
  src/schema.js        Idempotent DDL for 10 tables + row level security
  src/security.js      session tokens, API key generation
  src/supabase-auth.js Supabase Auth client (sign in, invites, revoke)
  src/policy.js        recycle engine + API key lifecycle
  src/provision.js     links a Supabase user to a workspace profile
  src/routes-auth.js   login / logout / me / profile / invites
  src/routes-api.js    posts, linked apps, settings, keys, MCP
  src/slug.js          post slugs
scripts/               migrate / reset / backdate / smoke-test / mock-auth (dev)
web/
  src/App.tsx          routes + guards
  src/lib/api.ts       typed API client
  src/components/base  Untitled UI React components (vendored)
  src/components/app   app shell, cards, widgets, modal
  src/pages/auth/LoginPage.tsx
  src/pages/app/{Dashboard,Blogs,MyBlogs,LinkedApplications,Settings}.tsx
vercel.json            build, rewrites (API + SPA fallback), cron, security headers
```

## API surface (all under `/api`)

```
POST /auth/login · POST /auth/logout · GET /auth/me · PATCH /auth/profile
GET  /auth/status · GET /auth/health
GET/POST /auth/invites
GET  /overview
GET/POST /posts · GET/PUT/DELETE /posts/:id                    (PUT edits any post; a live copy is updated too)
POST /posts/:id/publish · /recycle · /restore
POST /posts/:id/publish/:appId                                (send this post to one application now)
DELETE /posts/:id/publish/:appId                              (take it down from one application)
GET  /images/status                                          (storage or inline, and the limits)
POST /images                                                 (raw body: an image file; x-file-name seeds the alt text)
POST /images/base64                                          (same, as {data_url})
POST /images/link                                            (validate {url} without storing anything)
GET  /library                                              (application catalogue: Forem, Mataroa, Qiita)
GET/POST /linked-apps · PATCH/DELETE /linked-apps/:id
POST /linked-apps/test                                     (prove a key before saving)
POST /linked-apps/from-library                             (add by API key alone)
POST /linked-apps/:id/test                                 (reprove a stored key)
GET/PUT  /settings/publish · GET /settings/publish/preview?days=N   (publishing policy)
GET  /settings/endpoint                                            (hosting + MCP URL)
GET/POST /settings/api-keys · POST /settings/api-keys/:id/rotate · DELETE /settings/api-keys/:id
PUT  /settings/api-keys/rotation                 (window for new keys: 1w · 1m · 3m · 6m · 1y · never)
POST /posts/:id/schedule · DELETE /posts/:id/schedule · POST /posts/:id/publish-now   (publish later)
GET/POST /settings/mcp · PATCH/DELETE /settings/mcp/:id · POST /settings/mcp/:id/ping
GET/POST /settings/mcp/oauth-clients · DELETE /settings/mcp/oauth-clients/:clientId   (hand-made OAuth clients)
DELETE /settings/mcp/clients/:id                                 (disconnect an OAuth-connected app)
GET  /activity
```

Authenticate machine-to-machine calls with `x-api-key: bf_live_…` (keys are stored hashed, rotate on the window you chose when creating them, and can be revoked).

The recycle period is a **publishing rule**: it decides how long a post stays live on the application it was published to, so it lives under Publishing (`publish_settings`) and never with the API keys. MCP clients connect to the hosted workspace at `GET /settings/endpoint` → `https://blogflow-automation.vercel.app/api/mcp`.

Linked applications come from the **library** (`server/src/library.js`), configured by
their API key alone. A key is tested against the application before it is stored, and the
stored key is encrypted (AES-256-GCM, `APP_SECRET`-derived) because publishing has to
replay it; only the masked hint is returned. Each entry names a **protocol**, and the
outbound clients in `server/src/forem.js` dispatch on it:

Every entry carries a `logo` (its brand mark, used by the picker and the linked list)
alongside the name, URL, API docs and description, so adding an application asks for the
API key and nothing else.

Each linked application ends in a row of icon actions — pause/resume auto-publish, test,
edit, remove — and **remove** asks for confirmation first, since unlinking cannot be undone
(posts already published stay on the application, they just stop receiving new ones).

| Protocol | Applications | Auth | Verify | Publish | Take down |
| --- | --- | --- | --- | --- | --- |
| `forem` | dev.to, self-hosted Forem | `api-key: <key>`, `accept: application/vnd.forem.api-v1+json` | `GET /api/users/me` | `POST /api/articles` | `PUT /api/articles/:id` with `published: false` |
| `mataroa` | Mataroa | `Authorization: Bearer <key>` | `GET /api/posts/` (reads `post_list`) | `POST /api/posts/` | `PATCH /api/posts/<slug>/` with `published_at: ""` |
| `qiita` | Qiita | `Authorization: Bearer <token>` | `GET /api/v2/authenticated_user` | `POST /api/v2/items` | `DELETE /api/v2/items/:id` |
| `outrank` | Outrank | `Authorization: Bearer <key>` | `GET /auth/whoami` | `POST /articles` (+ then `/blog/posts`) | `DELETE /articles/:id` |

Forem follows <https://developers.forem.com/api>; Mataroa follows
<https://mataroa.blog/api/docs/> and differs in three ways worth knowing: **every path
ends in a slash**, there is no `article` wrapper (`{title, body, published_at}` goes
straight into the body), and a created post is identified by its **slug**, which is stored
as the post's remote id. A post is public only when `published_at` is set, so unpublishing
is the same `PATCH` with an empty `published_at` — which is also how a recycle removes it.
Blog URLs look like `https://<username>.mataroa.blog/blog/<slug>/`.

Qiita follows <https://qiita.com/api/v2/docs>: a Bearer access token (create one at
Settings → Applications with the `write_qiita` scope), no `article` wrapper, and an article
called an **item**. The differences that matter are that an item has **no draft state** — it
is public the moment it is created, so an edit is `PATCH` on the same id and taking it down
deletes it (`DELETE`, idempotent for our purposes because a 404 counts as already gone) — and
that **tags are required**: one to five of them, each at most 32 characters. A post whose
tags are empty is filed under its category, and failing that under its title, so a Qiita
publish is never rejected for a missing tag. Items are served from
`https://qiita.com/<user>/items/<id>`.

Two details worth knowing when adding protocols: `api` carries its own `protocol` field
(Qiita and Mataroa are both Bearer, so the auth scheme alone cannot tell them apart), and a
hand-configured application is routed by URL — `qiita.com` means Qiita, anything else is
assumed to be a Forem instance.

**Outrank** follows <https://www.outrank.so/docs/api>. Its key (`outr_live_…`) is Bearer and
acts on one organization, but *articles belong to a product* — the website they are published
to — so the entry declares one extra setting, **Product ID**, asked for on the same screen as
the key and editable later. Without it a publish cannot even be attempted, so the API refuses
to store an Outrank application that has no product id, and the linked row says so if one is
missing. Writes live under `/api/agent/v1`; an article is created with `POST /articles`
(`publish: true` sends it to the product's CMS immediately) and an edit is pushed with
`POST /articles/:id/sync`, which updates the existing post instead of adding a second one.
Outrank takes **HTML**, so a post's Markdown is converted conservatively on the way out
(headings, paragraphs, lists, bold/italic/code, links, images); a body that is already HTML is
passed through untouched. There is no unpublish call, so a takedown deletes the article.

An entry may declare `api.settings` — the non-secret fields it needs beyond the key. They are
stored as JSON in `linked_applications.settings` (never the key), validated against the entry
that declares them, and merged rather than replaced when an application is edited.

### Reviewing what Claude wrote, and images

Posts created over MCP are ordinary posts: they appear in **My Blogs** and **Blogs**, and
their title opens the same composer a hand-written draft uses. Editing one is not a
local-only change — if the post is live on an application, **Save changes** also updates
the article there, so review in the UI and the published copy never drift. The same holds
for `update_post` over MCP.

Images are stored by the API and referenced by URL, which keeps a post body as Markdown that
every application understands:

| Route | What it does |
| --- | --- |
| `GET /images/status` | Whether this deployment writes to Supabase Storage or inlines, plus the size limits. |
| `POST /images` | The image as the raw request body (`content-type: image/png`), name in `x-file-name`. |
| `POST /images/base64` | The same upload as `{ data_url }`, for clients that cannot send a body. |
| `POST /images/link` | Validate an existing image URL; nothing is fetched or copied. |

The type is decided by the file's **magic bytes**, not its extension; PNG, JPEG, GIF and WebP
are accepted, up to 10 MB when uploading to Storage and 2 MB when inlining. Objects land at
`<userId>/<yyyy-mm>/<uuid>.<ext>` in the `post-images` bucket, which is created public on
first use — an image in a published post has to load for readers who are not signed in.
`SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) are what enable
Storage; without them the composer still works, inlining the image as a data URL.

## Connecting ChatGPT to the MCP endpoint

`POST /api/mcp` is a **Streamable HTTP** MCP server (protocol `2025-06-18`) that acts as the
signed-in user: `list_posts`, `get_post`, `create_post`, `update_post`, `publish_post`,
`list_applications`, `get_publishing_policy`, `set_publishing_policy`, `workspace_summary`.
Read tools are marked `readOnlyHint`; ChatGPT still asks for confirmation before any tool
that writes.

In ChatGPT (Plus/Pro/Business/Edu, web):

1. **Plugins → + → Add custom MCP server**.
2. Name `BlogFlow`, Server URL `https://blogflow-automation.vercel.app/api/mcp`.
3. Authentication: **OAuth**. Create the plugin.
4. Sign in to BlogFlow when it opens, then **Approve** the connection.
5. In a chat, type `@BlogFlow` and ask it to draft or publish a post.

The same panel is in **Settings → MCP servers**, including a **Disconnect** button for any
app you have authorised.

That flow exists because ChatGPT's connector form has no field for a static API key or a
custom header, so OAuth is the only way for it to hold a credential.

**If ChatGPT shows "Dynamic Client Registration (DCR) — Unavailable"** and offers only
*User-Defined OAuth Client*, create the client here instead: **Settings → MCP servers →
Use your own OAuth client → Create client**, copy the **Client ID** into ChatGPT's form,
leave the secret empty, choose Token endpoint auth method **none**, and keep the discovered
Auth/Token URLs. A hand-made client accepts any `https://chatgpt.com/aip/…` or
`https://chatgpt.com/connector/…` callback (ChatGPT adds a per-connector id) and refuses
every other address. Creating one *with* a secret switches the client to
`client_secret_basic` / `client_secret_post`.

The endpoint implements just enough of an OAuth 2.1 authorization server to satisfy it:

| Endpoint | Purpose |
| --- | --- |
| `GET /.well-known/oauth-protected-resource` | RFC 9728 metadata naming the resource (also returned in `WWW-Authenticate` on a 401) |
| `GET /.well-known/oauth-authorization-server` | issuer, `/authorize`, `/token`, DCR, and **S256** PKCE |
| `POST /api/oauth/register` | dynamic client registration (public unless `token_endpoint_auth_method` asks for a secret) |
| `GET/POST /api/oauth/authorize` | consent page (sends you to `/login?next=…` if signed out) |
| `POST /api/oauth/token` | authorization code + PKCE, and refresh-token rotation |
| `POST /api/oauth/revoke` | revoke an access or refresh token |

The MCP server exposes the same scheduling (`schedule_post`, `cancel_schedule`), and
`publish_post` and the scheduled sweep share one implementation (`publishScheduledPost`),
so a post published from a chat, from the composer or by its own date behaves identically.

Access tokens (`bf_mcp_…`) last an hour, refresh tokens (`bf_ref_…`) 90 days and are rotated
on every use; authorization codes (`bf_code_…`) last 10 minutes and are single-use. Only
SHA-256 hashes and a client name are stored (`mcp_clients`, `mcp_codes`, `mcp_tokens`), and
every grant belongs to one user, so a connector can never read another workspace.

Scripts and other MCP clients (Codex, Cursor, your own code) can skip OAuth and send
`x-api-key` from **Settings → API keys**, or `authorization: Bearer <session>`, on
`POST /api/mcp`.

`supabase/migrations/20261129235900_mcp_oauth.sql` creates the three MCP tables.

### Publishing actually publishes

`POST /posts/:id/publish` does not just flip `status`: it pushes the post to every linked
application with **auto-publish** on, using the same Markdown body, and answers with a
`publish` report — `synced` (applications that took it) and `failed` (the application and
the reason). Each attempt is written to `publish_records` with the remote article id and
URL, which is what the post detail (`GET /posts/:id` → `publish`) shows and what a later
takedown uses. An application that refuses the post is reported, never silently counted as
a success; `sync_platforms` is derived from the records, so it lists only live articles.
Pushes made from **Send** in a post's details are recorded as `manual` and are left alone
by the recycle sweep — a person asked for those.

`supabase/migrations/20261129234500_publish_records.sql` creates `publish_records`.

`supabase/migrations/20261129230000_publish_settings.sql` creates `publish_settings`, copies any existing policy from the legacy `api_settings` columns, then drops those columns from `api_settings`. It is idempotent; the API also applies it on boot when it owns the tables.

## Security notes

- Supabase Auth verifies every password. This app stores **no password hashes** and never sees a password outside the sign-in request.
- Sessions use random 32-byte tokens stored **hashed** in Postgres, delivered as `HttpOnly`, `SameSite=Lax` cookies. The browser never receives a Supabase token; the server keeps it only to revoke the Supabase session on sign-out.
- The service-role key is server-only and used solely to send invites. No Supabase key is ever sent to the browser.
- All ten Supabase tables have **row level security enabled** with no policies, so the public anon key cannot read or write anything; the browser only ever talks to the API.
- Login rate limiting per IP + email, on top of Supabase's own limits.
- Invite-only: there is no route that creates an account, and no role that grants more than another.
- API keys are shown once, stored as SHA-256 hashes.
