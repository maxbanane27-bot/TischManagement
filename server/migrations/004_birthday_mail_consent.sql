-- When the member agreed to get the birthday voucher by email; NULL = no consent, no mail
ALTER TABLE members ADD COLUMN birthday_mail_consent_at timestamptz;
