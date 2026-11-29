-- The recycle period belongs to publishing, not to the API.
--
-- Recycling decides how long a post stays live on the application it was
-- published to, so the policy moves out of `api_settings` (which now only holds
-- API-side metadata) into its own `publish_settings` table. API keys keep a
-- fixed rotation window and no longer read the recycle period.
--
-- Existing policies are carried over as-is. Idempotent.

CREATE TABLE IF NOT EXISTS publish_settings (
    user_id               INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    recycle_period_days   INTEGER NOT NULL DEFAULT 30,
    auto_recycle_enabled  INTEGER NOT NULL DEFAULT 1,
    grace_period_days     INTEGER NOT NULL DEFAULT 3,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO publish_settings (user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at)
SELECT user_id, recycle_period_days, auto_recycle_enabled, grace_period_days, updated_at
FROM api_settings
ON CONFLICT (user_id) DO NOTHING;

-- api_settings now carries API metadata only.
ALTER TABLE api_settings DROP COLUMN IF EXISTS recycle_period_days;
ALTER TABLE api_settings DROP COLUMN IF EXISTS auto_recycle_enabled;
ALTER TABLE api_settings DROP COLUMN IF EXISTS grace_period_days;
