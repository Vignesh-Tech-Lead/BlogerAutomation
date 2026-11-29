-- Identity moves to Supabase Auth; the app keeps only a workspace profile.
--
--   * users.supabase_user_id links an auth.users row to this workspace
--   * passwords and roles are no longer stored here (password_hash is left in
--     place, nullable, so an existing install can roll forward without data loss)
--   * invites records who was invited and when
--   * registration_policy / password_policy are dropped: Supabase governs
--     passwords, and there is no sign-up form to police

ALTER TABLE users ADD COLUMN IF NOT EXISTS supabase_user_id UUID;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_supabase_id ON users (supabase_user_id);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS supabase_token TEXT;

CREATE TABLE IF NOT EXISTS invites (
    id               TEXT PRIMARY KEY,
    email            TEXT NOT NULL,
    supabase_user_id UUID,
    status           TEXT NOT NULL DEFAULT 'pending',
    invited_by       INTEGER REFERENCES users (id) ON DELETE SET NULL,
    invited_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_invites_email ON invites (email);

DROP TABLE IF EXISTS password_policy;
DROP TABLE IF EXISTS registration_policy;

-- A draft may reuse a title; only a published post needs a unique URL.
DROP INDEX IF EXISTS idx_posts_user_slug;
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_published_slug
    ON posts (user_id, slug) WHERE status = 'published';
