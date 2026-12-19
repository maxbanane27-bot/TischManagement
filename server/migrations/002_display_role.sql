-- Role for the customer-facing front screen: may only read the customer display, nothing else
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'desk', 'display'));
