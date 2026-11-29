-- API key rotation is a choice, not a fixed 30 days.
--
-- A key is created (or rotated) with one of six windows:
--   1w   every week        (7 days)
--   1m   every month       (calendar month; the default)
--   3m   every 3 months
--   6m   every 6 months
--   1y   every year
--   never  no expiry at all — active until it is revoked by hand
--
-- `api_keys.rotation` records the window each key was issued with, so rotating a
-- key restarts the same window instead of silently re-imposing 30 days.
-- `api_settings.key_rotation` is only the default applied to new keys; changing
-- it never moves an existing key. `never` needs `expires_at` to be nullable.

ALTER TABLE api_settings ADD COLUMN IF NOT EXISTS key_rotation TEXT NOT NULL DEFAULT '1m';
ALTER TABLE api_keys     ADD COLUMN IF NOT EXISTS rotation     TEXT NOT NULL DEFAULT '1m';
ALTER TABLE api_keys     ALTER COLUMN expires_at DROP NOT NULL;

-- Rows written before the choices existed carried a day count.
UPDATE api_keys SET rotation = '1m' WHERE rotation NOT IN ('1w', '1m', '3m', '6m', '1y', 'never');

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'blogflow_app') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON api_settings TO blogflow_app';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON api_keys TO blogflow_app';
    END IF;
END $$;
