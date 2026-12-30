-- Addresses and Google accounts removed from the site, as keyed hashes: a
-- Google login doesn't make a new account for them (utilities/blockedLogins.ts)
CREATE TABLE IF NOT EXISTS blocked_logins (
  key_hash TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON blocked_logins TO :app_user;

-- The name the site wrote into the sheet for the member
ALTER TABLE flight_log_web_entries ADD COLUMN IF NOT EXISTS logged_name TEXT;

-- input_hash when the flight was marked Tarkistettu: a flight edited since
-- then needs a new check
ALTER TABLE sheet_flights ADD COLUMN IF NOT EXISTS checked_hash TEXT;
