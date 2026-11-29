# Deploying BlogFlow (Supabase + Vercel)

The app is a Vite SPA plus an Express API that runs as a Vercel serverless
function. All state lives in Supabase Postgres (no SQLite, no local files),
which is what makes it serverless-safe.

## 1. Supabase

1. Create a project at <https://supabase.com/dashboard>.
2. **Project Settings → Database → Connection string → Transaction pooler**.
   Copy the URI — it looks like:

   ```
   postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres
   ```

   Use the *transaction pooler* (port `6543`): serverless functions open many
   short-lived connections, and the session pooler runs out far sooner.

3. Nothing else is required. On first request the API runs an idempotent
   bootstrap that creates every table and enables row level security, then seeds
   the demo workspace. To do it ahead of time:

   ```bash
   DATABASE_URL="postgresql://…pooler.supabase.com:6543/postgres" npm run db:migrate
   DATABASE_URL="postgresql://…" npm run db:seed
   ```

All ten tables have RLS enabled with no policies, so the `anon` and
`authenticated` keys can read nothing. Every query goes through the API using
the database connection.

## 2. Vercel

1. Import the GitHub repo, then set **Root Directory** to the repository root
   (the build runs `npm --workspace web run build` and outputs `web/dist`).
2. Add the environment variable:

   | Key | Value | Environments |
   | --- | --- | --- |
   | `DATABASE_URL` | the Supabase pooler URI | Production, Preview, Development |
   | `CRON_SECRET` | any random string | Production (optional but recommended) |

3. Deploy. `vercel.json` already handles the rest:

   * `/api/(.*)` → `api/index.js` (the Express app as one function)
   * `web/dist` as the static output, with SPA routing
   * hourly cron → `/api/cron/recycle`

## 3. How the recycle engine runs without a long-lived server

A serverless function cannot hold a 60-second interval, so the sweep is invoked
two ways:

* **On read** — every `/api/overview` and `/api/posts` call runs the sweep for
  that workspace before responding, so the dashboard is always current.
* **On schedule** — Vercel Cron calls `/api/cron/recycle` (hourly on the Hobby
  plan; change `schedule` in `vercel.json` to `*/10 * * * *` on Pro for a
  tighter window). The endpoint requires `Authorization: Bearer $CRON_SECRET`
  when that variable is set.

The rule is unchanged: a published post is removed from the platform on the day
it reaches the recycle period, then stays in My Blogs → Recycled.

## 4. Local development

```bash
# any Postgres works, e.g.:
docker run --rm -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16

DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/postgres" npm run dev
```

Other scripts: `npm run db:migrate`, `npm run db:seed`, `npm run db:reset`,
`npm run smoke` (23-case API test suite).

## Verifying the deployment

```bash
curl -s https://blogflow-automation.vercel.app/api/health
# {"ok":true,"service":"blogflow-api","database":"supabase-postgres","users":17,...}
```

`/api/health` is the fastest way to prove the whole chain works (Vercel function →
Supabase pooler → schema). While `DATABASE_URL` is missing or wrong it answers
`503` with a hint instead of a stack trace, so an empty health check tells you
exactly what to fix.
