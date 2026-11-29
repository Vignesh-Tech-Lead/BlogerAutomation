# BlogFlow — Blog Post Automation

A complete blog post automation application: a split-screen login with real backend password validation, a colourful analytics dashboard, a post pipeline, linked publishing platforms, and a settings area where you plan your **password policy**, **MCP servers** and the **API recycle period**.

Built with **React 19 + Vite + TypeScript + Tailwind CSS v4** and the **[Untitled UI React](https://github.com/untitleduico/react)** component library. The backend is an **Express** API on **Supabase Postgres**, deployed as a Vercel serverless function.

---

## The recycle period (the core rule)

> “What is the recycle period? We enter the number of days, and the day a published blog reaches that period it is removed from my platform.”

That is exactly how it works:

1. You set a **recycle period in days** (1 – 365) in **Settings → API recycle period**.
2. When a post is published, the server stamps it with
   `unpublish_at = published_at + recycle period`.
3. A scheduler runs **on every dashboard load** and from a **scheduled `/api/cron/recycle` job** (every 60s in local dev, hourly via Vercel Cron in production). Any published post whose `unpublish_at` has passed is moved to **recycled** — it is removed from your platform automatically.
4. Recycled posts are never deleted. They stay in **My Blogs → Recycled**, where you can **restore** them to drafts and republish (which starts a brand new period).
5. Changing the period **re-stamps every live post** immediately, so the new window applies to content that is already published. The settings screen previews the exact removal date for each live post before you save.
6. The same window drives the **API recycle period**: every API key expires at the end of the period and is flagged for rotation before then.

---

## What is included

| Area | Details |
| --- | --- |
| **Login** | Classic split-screen design: gradient brand panel with a live mini-chart on the left, form on the right. Sign in or create a real account, show/hide password, remember me (7-day session vs 1-day), rate limiting (6 attempts / 10 min). There is **no demo account** — the form fetches the live workspace policy and the server decides whether a password is acceptable. |
| **Backend validation** | Passwords hashed with **scrypt + per-user salt**; the client renders the policy it gets from the server (`/api/auth/policy`) instead of inventing its own rules. Weak passwords are rejected server-side on register *and* change-password. |
| **Dashboard** | Greeting hero with recycle-pipeline summary, four colourful KPI cards, publishing-vs-recycling area chart (Recharts), library-mix donut, recycle countdown list, automation activity feed, recent posts table, workspace configuration snapshot. |
| **Blogs** | Card grid of every post (published / scheduled / draft / recycled), featured post, filter tabs, debounced search, cover gradients, recycle countdowns. |
| **My Blogs** | Personal library with per-status counts, inline actions (publish, recycle now, restore, edit, details, delete), detail drawer with full metadata and an edit modal. |
| **Linked Application** | Connected platforms (WordPress, Medium, Dev.to, LinkedIn, Ghost, Hashnode…), per-platform auto-publish toggle, reconnect/disable/disconnect, “send test post”, and an explainer of what happens on publish day vs recycle day. |
| **Settings → Account** | Editable profile (name), role badge, member-since / last sign-in, and change password with the live policy checklist. |
| **Settings → Password policy** | Minimum length slider, four character rules, expiry presets, strength meter, live password tester. Saved to the server and enforced on every password change. |
| **Settings → API recycle period** | Day slider + presets + numeric input, auto-recycle switch, grace period, **live schedule preview table** (removal date + days left for each live post), and instant re-stamping of live posts on save. |
| **Settings → MCP servers** | Register HTTP/SSE/stdio servers with tools, enable/disable, ping, remove, plus a copy-ready MCP client snippet. |
| **Settings → API keys** | Create with scopes, one-time secret reveal, rotate, revoke; each key shows its rotation window and days left, driven by the recycle period. API keys authenticate real requests (`x-api-key`). |
| **Settings → Administration** | *Admins only.* Workspace password policy applied to every new signup (with a live tester), create member accounts, change roles, disable access, reset passwords. Guards prevent losing the last active admin. |
| **Extras** | Toasts (Sonner), skeleton loaders, empty states, responsive down to mobile, settings audit trail + activity log. |

Untitled UI React components used (vendored into `web/src/components`, as the library is copy-and-paste): Button, Input, TextArea, Label, HintText, Checkbox, Toggle, Avatar, Badges, Dropdown, Select/ComboBox, Tooltip, ProgressBar, FeaturedIcon, plus the official Tailwind theme (`styles/theme.css`, `typography.css`).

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
npm run db:migrate    # create the 11 tables + enable RLS (inserts no data)
npm run admin:create  # provision the first admin from ADMIN_EMAIL / ADMIN_PASSWORD
npm run db:reset      # destructive: drop everything (needs CONFIRM_RESET=yes)
```

The database starts **completely empty** — no demo workspace, no sample posts,
no shared credentials. Either set `BOOTSTRAP_ADMIN_EMAIL` /
`BOOTSTRAP_ADMIN_PASSWORD` before booting, run `npm run admin:create`, or simply
sign up: the very first account is promoted to workspace admin.

### 2. App

```bash
npm install
npm run dev          # API on :4000 + Vite on :5173
```

Open <http://localhost:5173>.

Then create an account at `/login` → *Create an account* (12+ characters with
upper, lower, number and symbol by default). The first account becomes the
workspace admin and can add everyone else from **Settings → Administration**.

### Other scripts

```bash
npm run dev:server   # API only (node --watch)
npm run dev:web      # frontend only
npm run build        # production build of the SPA
npm run smoke        # 31-check API suite (needs a running API; cleans up after itself)
```

### Deploy to Vercel

See [DEPLOYMENT.md](./DEPLOYMENT.md). In short: import the repo, set the
Supabase database settings (`SUPABASE_DB_USER` / `SUPABASE_DB_PASSWORD` /
`SUPABASE_DB_HOST`, or one `DATABASE_URL`), optionally `CRON_SECRET` and the
bootstrap admin pair, and deploy.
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
| `BOOTSTRAP_ADMIN_EMAIL` | – | Optional: provision this admin on boot |
| `BOOTSTRAP_ADMIN_PASSWORD` | – | Must satisfy the workspace policy |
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
  src/schema.js        Idempotent DDL for 11 tables + row level security
  src/security.js      scrypt hashing, session tokens, API key generation
  src/policy.js        password policy + recycle engine + API key lifecycle
  src/provision.js     account creation, first-admin claim, operator bootstrap
  src/routes-auth.js   register / login / logout / me / profile / password policy
  src/routes-api.js    posts, linked apps, settings, admin (members, policy)
  src/slug.js          post slugs
scripts/               migrate / create-admin / reset / backdate / smoke-test
web/
  src/App.tsx          routes + guards
  src/lib/api.ts       typed API client
  src/components/base  Untitled UI React components (vendored)
  src/components/app   app shell, cards, widgets, modal
  src/pages/auth/LoginPage.tsx
  src/pages/app/{Dashboard,Blogs,MyBlogs,LinkedApplications,Settings}.tsx
vercel.json            build, rewrites, cron, security headers
```

## API surface (all under `/api`)

```
POST /auth/register · POST /auth/login · POST /auth/logout · GET /auth/me
POST /auth/change-password
GET  /overview
GET/POST /posts · GET/PUT/DELETE /posts/:id
POST /posts/:id/publish · /recycle · /restore
GET/PATCH/POST/DELETE /linked-apps[/:id]
GET/PUT  /settings/password-policy · POST /settings/password-policy/preview
GET/PUT  /settings/api · GET /settings/api/preview?days=N
GET/POST /settings/api-keys · POST /settings/api-keys/:id/rotate · DELETE /settings/api-keys/:id
GET/POST /settings/mcp · PATCH/DELETE /settings/mcp/:id · POST /settings/mcp/:id/ping
GET  /activity
```

Authenticate machine-to-machine calls with `x-api-key: bf_live_…` (keys are stored hashed, expire with the recycle period and can be rotated or revoked).

## Security notes

- scrypt password hashing (N=16384, r=8, p=1) with a random 16-byte salt per password.
- Sessions use random 32-byte tokens stored **hashed** in Postgres, delivered as `HttpOnly`, `SameSite=Lax` cookies.
- All ten Supabase tables have **row level security enabled** with no policies, so the public anon key cannot read or write anything; the browser only ever talks to the API.
- Login rate limiting per IP + email.
- The password policy is enforced **only on the server**; the UI merely previews it.
- API keys are shown once, stored as SHA-256 hashes.
