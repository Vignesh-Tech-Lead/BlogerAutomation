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

4. Apply the schema. The API does this itself on the first request
   (`ensureSchema()` — idempotent `CREATE TABLE IF NOT EXISTS`), or you can do it
   ahead of time:

   ```bash
   DATABASE_URL="postgresql://blogflow_app.<ref>:<password>@aws-1-<region>.pooler.supabase.com:6543/postgres" \
     npm run db:migrate
   ```

   Eleven tables are created (`users`, `sessions`, `registration_policy`,
   `password_policy`, `api_settings`, `api_keys`, `mcp_servers`,
   `linked_applications`, `posts`, `activity`, `settings_audit`). **No rows are
   inserted** except the single `registration_policy` row that holds the default
   signup rules.

### Security model

* RLS is enabled on all eleven tables and **no policies exist**, so the
  `anon`/`authenticated` roles can read nothing.
* Those roles additionally have table and sequence privileges revoked, including
  default privileges, so a later migration that forgets RLS still cannot expose
  data through PostgREST.
* The API connects as `blogflow_app` (not `postgres`, not `service_role`).
* Passwords are scrypt hashes; sessions are SHA-256 hashes of random tokens in
  an httpOnly cookie.

## 2. Vercel

1. Import the GitHub repo. **Root Directory** = repository root; the build runs
   `npm --workspace web run build` and outputs `web/dist`.
2. Environment variables (Production, Preview, Development):

   | Key | Value |
   | --- | --- |
   | `SUPABASE_DB_USER` | `blogflow_app.<project-ref>` |
   | `SUPABASE_DB_PASSWORD` | the role password (mark it **sensitive**) |
   | `SUPABASE_DB_HOST` | `aws-1-<region>.pooler.supabase.com` |
   | `DATABASE_URL` | *(alternative)* a complete pooler URI |
   | `CRON_SECRET` | any random string, recommended |
   | `BOOTSTRAP_ADMIN_EMAIL` | *(optional)* the operator's email |
   | `BOOTSTRAP_ADMIN_PASSWORD` | *(optional)* must satisfy the policy |

   `db.js` composes and percent-encodes the connection string from
   `SUPABASE_DB_*`, so a password containing `@ / + =` works unchanged.

3. Deploy. `vercel.json` handles the rest:

   * `/api/(.*)` → `api/index.js` (the Express app as one function)
   * `web/dist` as the static output, with SPA routing
   * daily cron → `/api/cron/recycle`

## 3. Creating the first account

Three equivalent options — pick one:

| Route | How | Result |
| --- | --- | --- |
| Operator bootstrap | set `BOOTSTRAP_ADMIN_EMAIL` + `BOOTSTRAP_ADMIN_PASSWORD` and redeploy | that account is created (or promoted) to **admin** |
| CLI | `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run admin:create` | same thing, from your machine |
| First signup | open `/login` → *Create an account* | the very first account is promoted to **admin** automatically |

Once an admin exists, that admin manages everything from
**Settings → Administration**: the workspace password policy applied to every
new signup, creating member accounts, changing roles, disabling access and
resetting passwords. Members keep their own password policy row and can tune
their recycle period under **Settings → API recycle period**.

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
| `npm run admin:create` | provision an admin from env vars |
| `npm run db:reset` | **destructive** — drop everything (`CONFIRM_RESET=yes`) |
| `npm run smoke` | 31-check API suite; creates and deletes its own throwaway account |

## Verifying the deployment

```bash
curl -s https://blogflow-automation.vercel.app/api/health
# {"ok":true,"service":"blogflow-api","database":"supabase-postgres",
#  "environment":"production","users":1,"admins":1,"latencyMs":41,...}
```

`/api/health` proves the whole chain (Vercel function → Supabase pooler →
schema) and reports how many accounts exist. While the database settings are
missing or wrong it answers `503` with a hint instead of a stack trace, and the
login page shows that hint verbatim.
