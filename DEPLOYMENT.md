# Deploying BlogFlow (Supabase + Vercel)

The app is a Vite SPA plus an Express API that runs as a Vercel serverless
function. All state lives in Supabase Postgres (no SQLite, no local files),
which is what makes it serverless-safe.

**This is a production application: it ships with an empty database.** There is
no seed step, no demo workspace and no shared login. Every post, key and server
in the UI is something a real signed-in person created.

## 1. Supabase

1. Create a project at <https://supabase.com/dashboard>.
2. **Project Settings → Database → Connection string → Transaction pooler** —
   you need the host (`aws-<n>-<region>.pooler.supabase.com`) and port `6543`.
   Use the *transaction pooler*: serverless functions open many short-lived
   connections, and the session pooler runs out far sooner.

3. Create a dedicated login role for the API instead of using the `postgres`
   superuser. Run this in the Supabase SQL editor:

   ```sql
   CREATE ROLE blogflow_app LOGIN PASSWORD '<strong-password>'
     NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE;
   GRANT CONNECT ON DATABASE postgres TO blogflow_app;
   GRANT USAGE, CREATE ON SCHEMA public TO blogflow_app;
   GRANT USAGE ON SCHEMA extensions TO blogflow_app;
   ```

   The pooler username is then `blogflow_app.<project-ref>`.

   **This role must bypass RLS.** The tables have row level security enabled so
   PostgREST cannot read them with the anon key, and this role does not own them.
   Without `BYPASSRLS` it reads zero rows and every write fails with `42501`,
   which surfaces as "Database unavailable" right after a successful sign-in:

   ```sql
   ALTER ROLE blogflow_app BYPASSRLS;
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO blogflow_app;
   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO blogflow_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public
     GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO blogflow_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public
     GRANT USAGE, SELECT ON SEQUENCES TO blogflow_app;
   ```

   `supabase/migrations/20261129200000_app_role_rls.sql` is the idempotent form of
   the above — run it instead of typing these by hand. `/api/health` reports
   `detail: "RLS_BLOCKED"` with the affected tables if this step is missed.

   (Equivalent: connect as the project's `postgres` user, which already bypasses
   RLS. `blogflow_app` keeps the API on a role that holds no DDL rights.)

4. Apply the schema. The API does this itself on the first request
   (`ensureSchema()` — idempotent `CREATE TABLE IF NOT EXISTS`), or you can do it
   ahead of time:

   ```bash
   DATABASE_URL="postgresql://blogflow_app.<ref>:<password>@aws-1-<region>.pooler.supabase.com:6543/postgres" \
     npm run db:migrate
   ```

   Ten tables are created (`users`, `sessions`, `invites`, `api_settings`,
   `api_keys`, `mcp_servers`, `linked_applications`, `posts`, `activity`,
   `settings_audit`). **No rows are inserted at all.** Accounts live in
   Supabase Auth (`auth.users`), not here.

### Security model

* RLS is enabled on all ten tables and **no policies exist**, so the
  `anon`/`authenticated` roles can read nothing.
* Those roles additionally have table and sequence privileges revoked, including
  default privileges, so a later migration that forgets RLS still cannot expose
  data through PostgREST.
* The API connects as `blogflow_app` (not `postgres`, not `service_role`) and
  that role holds `BYPASSRLS`: it is the trusted backend, so policies written for
  the public PostgREST surface must not filter it.
* Passwords are verified by Supabase Auth and never stored by this app. Sessions
  are SHA-256 hashes of random tokens in an httpOnly cookie.

## 2. Vercel

1. Import the GitHub repo. **Root Directory** = repository root; the build runs
   `npm --workspace web run build` and outputs `web/dist`.
2. Environment variables (Production, Preview, Development):

   | Key | Value |
   | --- | --- |
   | `SUPABASE_DB_USER` | `blogflow_app.<project-ref>` |
   | `SUPABASE_DB_PASSWORD` | the role password (mark it **sensitive**) |
   | `SUPABASE_DB_HOST` | `aws-1-<region>.pooler.supabase.com` |
   | `SUPABASE_DB_OWNER_PASSWORD` *(optional)* | the password from Supabase → Database → Connection string |
   | `DATABASE_URL` | *(alternative)* a complete pooler URI |
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `SUPABASE_PUBLISHABLE_KEY` | API Keys, **publishable** (`sb_publishable_…`) |
   | `SUPABASE_SECRET_KEY` | API Keys, **secret** (`sb_secret_…`), sensitive |
   | `APP_URL` | `https://blogflow-automation.vercel.app` |
   | `CRON_SECRET` | any random string, recommended |

   `db.js` composes and percent-encodes the connection string from
   `SUPABASE_DB_*`, so a password containing `@ / + =` works unchanged.

3. Deploy. `vercel.json` handles the rest:

   * `/api/(.*)` → `api/index.js` (the Express app as one function)
   * `web/dist` as the static output, with an explicit SPA fallback:
     any path that is not an API call, a `/.well-known` document or a built
     asset is rewritten to `/index.html`, so refreshing a deep link such as
     `/blogs/<id>/edit` serves the app instead of Vercel's `404 NOT_FOUND`
   * daily cron → `/api/cron/recycle`

## 3. Accounts: invited from Supabase (there is no sign-up form)

Identity is Supabase Auth. The app has no "Create account" link, no admin role and
no member management — it verifies credentials against Supabase and links the
result to a workspace profile row (`users.supabase_user_id`).

**Invite someone:**

1. Settings → Account → *Send invite* (needs `SUPABASE_SECRET_KEY`), or
   Supabase Dashboard → Authentication → Users → *Invite user*.
2. They receive the Supabase email, set a password, and sign in at `/login`.
3. Their workspace (recycle settings, activity) is created on first sign-in.

Everyone has the same permissions. To remove someone, delete them in Supabase —
their session cookie stops working immediately and the API no longer recognises
the account. Deleting the workspace row in `users` removes their posts and keys.

**Password resets** happen from the sign-in page's *Forgot password?* link
(Supabase sends the email). Nothing in this app stores a password hash.

Required environment for auth:

| Variable | Where to get it | Used for |
| --- | --- | --- |
| `SUPABASE_URL` | Project Settings → API | all auth calls |
| `SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys (public, `sb_publishable_…`) | email + password sign-in, and the browser's reset email |
| `SUPABASE_SECRET_KEY` | Project Settings → API Keys (secret, `sb_secret_…`) | sending invites, and uploading post images to Storage |
| `APP_URL` | your deployment URL | invite / reset email redirect |

Each value has aliases, so a config written for Next.js works unchanged:
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY` and the legacy `SUPABASE_ANON_KEY` /
`SUPABASE_SERVICE_ROLE_KEY` are all accepted. Old JWT keys and the new opaque
keys both work — the only difference is transport: an opaque key travels on the
`apikey` header only, never as `Authorization: Bearer`.

`SUPABASE_SECRET_KEY` is also what puts post images in **Supabase Storage**: with it set,
an upload goes to the `post-images` bucket (created public on first use) and the post only
carries the object URL. Without it images are inlined into the post as data URLs instead —
fine for a small paste, but a post stops being readable Markdown, so set it on the
deployment that real people use.

Without the first two, `/login` shows "Sign-in is not available yet" and the API
answers `503` with the missing keys named — it never falls back to a local
password store.

## 4. How the recycle engine runs without a long-lived server

A serverless function cannot hold a 60-second interval, so the sweep is invoked
two ways:

* **On read** — every `/api/overview` and `/api/posts` call runs the sweep for
  that workspace before responding, so the dashboard is always current.
* **On schedule** — Vercel Cron calls `/api/cron/recycle` (daily on the Hobby
  plan; use `*/10 * * * *` on Pro for a tighter window). The endpoint requires
  `Authorization: Bearer $CRON_SECRET` when that variable is set.

The rule is unchanged: a published post is removed from the platform on the day
it reaches the recycle period, then stays in My Blogs → Recycled where it can be
restored or republished (which starts a brand new period).

## 5. Local development

```bash
# any Postgres works, e.g.:
docker run --rm -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16

DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/postgres" npm run dev
```

Scripts:

| Command | Purpose |
| --- | --- |
| `npm run dev` | API on :4000 + Vite on :5173 |
| `npm run db:migrate` | create/upgrade the schema (no data) |
| `npm run auth:stub` | run the local Supabase Auth stub (no network) |
| `npm run db:reset` | **destructive** — drop everything (`CONFIRM_RESET=yes`) |
| `npm run smoke` | 31-check API suite; creates and deletes its own throwaway account |

## Verifying the deployment

```bash
curl -s https://blogflow-automation.vercel.app/api/health
# {"ok":true,"service":"blogflow-api","database":"supabase-postgres",
#  "auth":{"provider":"supabase","configured":true,"invites":true},"users":1,"latencyMs":41,...}
```

`/api/health` proves the whole chain (Vercel function → Supabase pooler →
schema) and reports how many accounts exist.

### When `/api/health` is not `ok`

| Response | Meaning | Fix |
| --- | --- | --- |
| `503` · `"Database is not configured."` · `missing: "SUPABASE_DB_PASSWORD"` | A setting is absent; the API never tried to connect. The `missing` field names it. | Add that variable in Vercel → Settings → Environment Variables, then **redeploy** (env changes need a new deployment). |
| `503` · `"Database unavailable."` · `detail: "RLS_BLOCKED"` | Row level security hides every table from the API role. | Run `supabase/migrations/*_app_role_rls.sql` in the SQL editor, then redeploy. The `tables` field lists what is blocked. |
| `503` · `"Database unavailable."` · `detail: "42703"` | A column the API writes is missing (schema drift from an older install). | Apply `supabase/migrations/20261129210000_repair_drifted_columns.sql`, or set `SUPABASE_DB_OWNER_PASSWORD` so the bootstrap adds it on the next boot. `reason` names the column and table. |
| `503` · `"Database unavailable."` · `detail: "42501"` | The role lacks a privilege (usually a missing sequence grant). | Apply the same migration; `reason` names the object. |
| `503` · `"Database unavailable."` · `detail: "28P01"` | Postgres rejected the credentials. | Re-copy the password from Supabase → Database → Connection string, or reset the role password and update the variable. |
| `503` · `detail: "ENOTFOUND"` / `"ETIMEDOUT"` | The pooler host is wrong or the project is paused. | Check `SUPABASE_DB_HOST` and the project's status. |
| `503` · `detail: "3D000"` | The database name does not exist. | Keep `SUPABASE_DB_NAME=postgres` (the default). |

The API deliberately has **no localhost fallback on Vercel**: a missing password
is reported as missing rather than silently dialling `127.0.0.1`. Locally the
loopback default still applies, so `npm run dev` works without env vars.
