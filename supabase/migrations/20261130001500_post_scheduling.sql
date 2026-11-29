-- Scheduled publishing.
--
-- A post with a date in `scheduled_at` and status 'scheduled' is a draft that
-- publishes itself: the sweep (also run by the cron) flips it to 'published',
-- stamps the recycle date and pushes it to the applications that take posts
-- automatically, at that moment.
--
-- Idempotent; the API applies the same DDL on boot.

ALTER TABLE posts ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_posts_scheduled ON posts (status, scheduled_at);
