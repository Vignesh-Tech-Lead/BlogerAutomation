# BlogFlow — Blog Post Automation

A complete blog post automation application: a split-screen login with real backend password validation, a colourful analytics dashboard, a post pipeline, linked publishing platforms, and a settings area where you plan your **password policy**, **MCP servers** and the **API recycle period**.

Built with **React 19 + Vite + TypeScript + Tailwind CSS v4** and the **[Untitled UI React](https://github.com/untitleduico/react)** component library. The backend is a small **Express + SQLite** API (Node's built-in `node:sqlite`, no native build step).

---

## The recycle period (the core rule)

> “What is the recycle period? We enter the number of days, and the day a published blog reaches that period it is removed from my platform.”

That is exactly how it works:

1. You set a **recycle period in days** (1 – 365) in **Settings → API recycle period**.
2. When a post is published, the server stamps it with
   `unpublish_at = published_at + recycle period`.
3. A scheduler runs on the server **every 60 seconds** (and on every dashboard load). Any published post whose `unpublish_at` has passed is moved to **recycled** — it is removed from your platform automatically.
4. Recycled posts are never deleted. They stay in **My Blogs → Recycled**, where you can **restore** them to drafts and republish (which starts a brand new period).
5. Changing the period **re-stamps every live post** immediately, so the new window applies to content that is already published. The settings screen previews the exact removal date for each live post before you save.
6. The same window drives the **API recycle period**: every API key expires at the end of the period and is flagged for rotation before then.

---

## What is included

| Area | Details |
| --- | --- |
| **Login** | Classic split-screen design: gradient brand panel with a live mini-chart on the left, form on the right. Sign in, create an account, show/hide password, remember me (7-day session vs 1-day), rate limiting (6 attempts / 10 min), demo credentials button. |
| **Backend validation** | Passwords hashed with **scrypt + per-user salt**; the client renders the policy it gets from the server (`/api/settings/password-policy/preview`) instead of inventing its own rules. Weak passwords are rejected server-side on register *and* change-password. |
| **Dashboard** | Greeting hero with recycle-pipeline summary, four colourful KPI cards, publishing-vs-recycling area chart (Recharts), library-mix donut, recycle countdown list, automation activity feed, recent posts table, workspace configuration snapshot. |
| **Blogs** | Card grid of every post (published / scheduled / draft / recycled), featured post, filter tabs, debounced search, cover gradients, recycle countdowns. |
| **My Blogs** | Personal library with per-status counts, inline actions (publish, recycle now, restore, edit, details, delete), detail drawer with full metadata and an edit modal. |
| **Linked Application** | Connected platforms (WordPress, Medium, Dev.to, LinkedIn, Ghost, Hashnode…), per-platform auto-publish toggle, reconnect/disable/disconnect, “send test post”, and an explainer of what happens on publish day vs recycle day. |
| **Settings → Account** | Profile summary + change password with the live policy checklist. |
| **Settings → Password policy** | Minimum length slider, four character rules, expiry presets, strength meter, live password tester. Saved to the server and enforced on every password change. |
| **Settings → API recycle period** | Day slider + presets + numeric input, auto-recycle switch, grace period, **live schedule preview table** (removal date + days left for each live post), and instant re-stamping of live posts on save. |
| **Settings → MCP servers** | Register HTTP/SSE/stdio servers with tools, enable/disable, ping, remove, plus a copy-ready MCP client snippet. |
| **Settings → API keys** | Create with scopes, one-time secret reveal, rotate, revoke; each key shows its rotation window and days left, driven by the recycle period. API keys authenticate real requests (`x-api-key`). |
| **Extras** | Toasts (Sonner), skeleton loaders, empty states, responsive down to mobile, settings audit trail + activity log. |

Untitled UI React components used (vendored into `web/src/components`, as the library is copy-and-paste): Button, Input, TextArea, Label, HintText, Checkbox, Toggle, Avatar, Badges, Dropdown, Select/ComboBox, Tooltip, ProgressBar, FeaturedIcon, plus the official Tailwind theme (`styles/theme.css`, `typography.css`).

---

## Run it

```bash
npm install          # installs both workspaces
npm run dev          # API on :4000 + Vite on :5173
```

Open <http://localhost:5173>.

**Demo account**

```
email:    demo@blogflow.app
password: BlogFlow@2026
```

The demo workspace is seeded on first boot with 14 posts across every status, 6 linked platforms, 3 MCP servers, 4 API keys and a recycle period of 30 days.

### Other scripts

```bash
npm run dev:server   # API only (node --watch)
npm run dev:web      # frontend only
npm run build        # production build of the SPA
npm start            # API + built SPA on :4000
```

Production build then `npm start` serves the compiled app from the Express server at <http://localhost:4000>.

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4000` | API port (Vite proxies `/api` to it) |
| `BLOGFLOW_DATA_DIR` | `server/data` | Where `blogflow.db` is written |
| `BLOGFLOW_DB` | – | Explicit SQLite file path |

Delete `server/data/` to reset the workspace; it is re-seeded on next start.

---

## Project layout

```
server/
  src/index.js         Express app, static hosting, recycle scheduler (every 60s)
  src/db.js            SQLite schema (node:sqlite)
  src/security.js      scrypt hashing, session tokens, API key generation
  src/policy.js        password policy validation + recycle engine + API key lifecycle
  src/routes-auth.js   register / login / logout / me / change-password
  src/routes-api.js    posts, linked apps, settings (policy, recycle, MCP, keys), activity
  src/seed.js          demo workspace
web/
  src/App.tsx          routes + guards
  src/lib/api.ts       typed API client
  src/lib/auth.tsx     session context
  src/components/base  Untitled UI React components (vendored)
  src/components/app   app shell, cards, widgets, modal
  src/pages/auth/LoginPage.tsx
  src/pages/app/{Dashboard,Blogs,MyBlogs,LinkedApplications,Settings}.tsx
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
- Sessions use random 32-byte tokens stored **hashed** in SQLite, delivered as `HttpOnly`, `SameSite=Lax` cookies.
- Login rate limiting per IP + email.
- The password policy is enforced **only on the server**; the UI merely previews it.
- API keys are shown once, stored as SHA-256 hashes.
