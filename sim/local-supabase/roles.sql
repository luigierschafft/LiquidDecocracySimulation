-- Passwörter für die internen Supabase-Rollen setzen (wie im offiziellen
-- Self-Hosting-Setup). Läuft einmal beim ersten Start der Datenbank.
\set pgpass `echo "$POSTGRES_PASSWORD"`

ALTER USER authenticator WITH PASSWORD :'pgpass';
ALTER USER supabase_auth_admin WITH PASSWORD :'pgpass';
ALTER USER supabase_storage_admin WITH PASSWORD :'pgpass';
