-- Grants for the application's own database role.
--
-- Why this exists: the API connects as a dedicated login role over the pooler
-- (SUPABASE_DB_USER = blogflow_app.<project-ref>). The workspace tables are owned
-- by `postgres` and have row level security enabled so PostgREST cannot read them
-- with the anon key. A role that is neither the owner nor BYPASSRLS therefore sees
-- zero rows and cannot insert — the API answered "Database unavailable" (42501)
-- on the first write after a successful Supabase Auth sign-in.
--
-- Rather than widening that role, the API now connects as the project's
-- privileged Postgres user (postgres → BYPASSRLS), which is the standard Supabase
-- server-side pattern: RLS protects the public PostgREST surface, while the
-- backend reaches the data directly. This file keeps an app-specific role usable
-- too, so either configuration works.
--
-- Idempotent, and only touches roles that exist: granting to a missing role would
-- abort the whole migration.

DO $$
DECLARE
    app_role TEXT := 'blogflow_app';
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
        RAISE NOTICE 'role % does not exist; nothing to grant', app_role;
        RETURN;
    END IF;

    EXECUTE format('GRANT USAGE, CREATE ON SCHEMA public TO %I', app_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', app_role);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', app_role);

    -- Tables created later by the bootstrap inherit the same grants.
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', app_role);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', app_role);

    -- RLS stays enabled for PostgREST's roles; this role is the backend and must
    -- not be filtered by policies it does not have.
    EXECUTE format('ALTER ROLE %I BYPASSRLS', app_role);
END $$;

-- Belt and braces for the public API surface: no direct PostgREST access.
DO $$
DECLARE role_name TEXT;
BEGIN
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
            BEGIN
                EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', role_name);
                EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
            EXCEPTION WHEN insufficient_privilege THEN
                RAISE WARNING 'could not revoke privileges from %', role_name;
            END;
        END IF;
    END LOOP;
END $$;
