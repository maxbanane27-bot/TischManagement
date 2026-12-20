-- Contact address, mandatory for new reservations (checked by the API). NULL = made before this field existed.
ALTER TABLE reservations ADD COLUMN email text;
