ALTER TABLE activity_bookings ADD COLUMN confirmation_mail_status TEXT;
ALTER TABLE activity_bookings ADD COLUMN confirmation_mail_token TEXT;
CREATE INDEX IF NOT EXISTS activity_bookings_mail_queue ON activity_bookings(id) WHERE confirmation_mail_status='queued';
