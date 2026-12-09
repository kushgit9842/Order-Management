-- UPI id (shown in WhatsApp messages) and an optional monthly earnings goal, in paise.
ALTER TABLE users ADD COLUMN IF NOT EXISTS upi_id text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_goal integer NOT NULL DEFAULT 0;
