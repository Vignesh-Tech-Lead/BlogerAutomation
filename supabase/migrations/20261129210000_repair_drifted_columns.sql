-- Repair drift from installs created by earlier releases.
--
-- The workspace tables may already exist when this runs: `CREATE TABLE IF NOT
-- EXISTS` then skips them, leaving older columns missing. The API writes those
-- columns during sign-in, so a missing one fails the login *after* Supabase Auth
-- has already accepted the password:
--
--   sessions.supabase_token   -> "column supabase_token does not exist" (42703)
--   users.supabase_user_id    -> links the workspace row to the Supabase account
--
-- Adding a column is a rewrite-free metadata change in PostgreSQL 11+, so this is
-- safe on live data. IF NOT EXISTS makes it idempotent.
--
-- This runs as whatever role the SQL editor uses (postgres), so it succeeds even
-- though the API's own role does not own the tables.

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS supabase_token TEXT;
ALTER TABLE users    ADD COLUMN IF NOT EXISTS supabase_user_id UUID;

-- Older installs stored a password hash that is now Supabase's job.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- Ensure the link column is unique even on installs that predate the index.
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_supabase_id ON users (supabase_user_id);
