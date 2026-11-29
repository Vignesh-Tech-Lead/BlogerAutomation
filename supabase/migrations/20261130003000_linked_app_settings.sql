-- Per-application non-secret settings (Outrank's product id).
--
-- Some library applications need one more thing than an API key before they can
-- take a post: Outrank publishes into a *product*, so it needs the product id.
-- These values are not secrets (the key stays in api_key_encrypted), so they are
-- stored as a small JSON object and returned to the browser.
--
-- This column has to be added by a role that owns the table. The app connects as
-- `blogflow_app`, and the workspace tables are owned by `postgres`, so the
-- self-healing ALTER inside `ensureSchema()` can only apply it when
-- SUPABASE_DB_OWNER_PASSWORD is set. Without that, every /linked-apps and /library
-- call failed with 42703 undefined_column — which surfaced in the browser as the
-- generic "Database unavailable" banner. Hence a real migration, and a health
-- check that names the missing column instead of blaming the connection.

ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS settings TEXT NOT NULL DEFAULT '{}';

COMMENT ON COLUMN linked_applications.settings IS
    'Non-secret per-application settings as JSON, e.g. {"product_id": "…"} for Outrank. Never holds the API key.';
