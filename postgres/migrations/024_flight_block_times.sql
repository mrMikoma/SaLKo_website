-- Off-block and on-block times a member logs for their own pilot logbook, in
-- Finnish time. Not in the club's sheet, and not used in billing.
ALTER TABLE flight_log_web_entries ADD COLUMN IF NOT EXISTS off_block TIME;
ALTER TABLE flight_log_web_entries ADD COLUMN IF NOT EXISTS on_block TIME;
