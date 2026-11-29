-- Applications added from the library.
--
-- A library entry (dev.to / any Forem instance) is configured by its API key
-- alone: the base URL, the header the key is sent in and the versioned accept
-- header all come from the catalogue. The key has to be replayed to the remote
-- application on every publish and connection test, so it is stored encrypted
-- (AES-256-GCM) rather than hashed; only the masked hint is ever returned to the
-- browser. `last_*` records the outcome of the most recent test.
--
-- Reference: https://developers.forem.com/api

ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS library_id          TEXT NOT NULL DEFAULT '';
ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS api                 TEXT;
ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS api_key_encrypted   TEXT NOT NULL DEFAULT '';
ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS last_checked_at     TIMESTAMPTZ;
ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS last_status        TEXT NOT NULL DEFAULT '';
ALTER TABLE linked_applications ADD COLUMN IF NOT EXISTS last_message       TEXT NOT NULL DEFAULT '';
