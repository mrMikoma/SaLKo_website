-- In the dev environment, a test address typed when sending: the message goes
-- there instead of MAIL_REDIRECT_TO. Never set when mail goes to recipients.
ALTER TABLE email_outbox ADD COLUMN IF NOT EXISTS redirect_to TEXT;
