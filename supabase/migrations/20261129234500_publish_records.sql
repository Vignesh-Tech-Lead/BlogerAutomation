-- Publish records.
--
-- A post is not "published" until an application has accepted it, so every push
-- to a linked application writes a row here: the remote article id and URL for a
-- success, the reason for a failure. The remote id is kept because taking the
-- article down again (the recycle sweep, or an explicit remove) needs it.
--
-- `sync_mode` is the policy the push was made under:
--   auto   — the post was published with "publish to linked applications" on, so
--            the recycle sweep removes the remote article when the post is recycled;
--   manual — a person pressed "Send to application"; the article is not removed
--            automatically.

CREATE TABLE IF NOT EXISTS publish_records (
    id             TEXT PRIMARY KEY,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id        TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    app_id         TEXT NOT NULL,
    app_name       TEXT NOT NULL DEFAULT '',
    remote_id      TEXT,
    remote_url     TEXT,
    sync_mode      TEXT NOT NULL DEFAULT 'manual',
    ok             INTEGER NOT NULL DEFAULT 0,
    message        TEXT NOT NULL DEFAULT '',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    unpublished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_publish_records_post ON publish_records(user_id, post_id);
CREATE INDEX IF NOT EXISTS idx_publish_records_app  ON publish_records(user_id, app_id);

-- The API connects as a dedicated role (see 20261129200000_app_role_rls.sql); it
-- must be able to write these rows. Only touches the role when it exists.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'blogflow_app') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON publish_records TO blogflow_app';
    END IF;
END $$;
