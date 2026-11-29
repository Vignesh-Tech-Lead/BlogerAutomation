-- Linked applications are configured explicitly: name, URL and API key.
--
-- The original table assumed a catalogue of platforms with a free-form `platform`
-- and `account`. It is now user-defined: an application has a display name, the
-- URL it lives at, and the API key it accepts (stored hashed, with a masked hint
-- for display).
--
-- Existing rows keep working: `platform` becomes `name`, and `account` — which
-- held the handle/host — becomes `url`. Idempotent.

ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS url TEXT;
ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS api_key_hash TEXT;
ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS api_key_hint TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'linked_applications' AND column_name = 'platform'
    ) THEN
        UPDATE linked_applications SET name = platform WHERE name IS NULL;
        UPDATE linked_applications
        SET url = CASE
            WHEN account IS NULL OR account = '' THEN 'https://example.com'
            WHEN account LIKE 'http%' THEN account
            ELSE 'https://' || account
        END
        WHERE url IS NULL;
    END IF;

    UPDATE linked_applications SET name = 'Application' WHERE name IS NULL;
    UPDATE linked_applications SET url = 'https://example.com' WHERE url IS NULL;
    UPDATE linked_applications SET api_key_hash = '' WHERE api_key_hash IS NULL;
END $$;

ALTER TABLE linked_applications ALTER COLUMN name SET NOT NULL;
ALTER TABLE linked_applications ALTER COLUMN url SET NOT NULL;
ALTER TABLE linked_applications ALTER COLUMN api_key_hash SET NOT NULL;

-- The old free-form columns are no longer read by the app; drop them once the
-- data has been carried across so nothing can silently depend on them.
ALTER TABLE linked_applications DROP COLUMN IF EXISTS platform;
ALTER TABLE linked_applications DROP COLUMN IF EXISTS account;
