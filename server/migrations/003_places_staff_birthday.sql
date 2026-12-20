-- Places that can only be reserved (no floor plan, no tariff, no payment): dart boards and tables to sit at
CREATE TABLE places (
  id     serial PRIMARY KEY,
  kind   text NOT NULL CHECK (kind IN ('dart', 'gastro')),
  number int NOT NULL CHECK (number > 0),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (kind, number)
);
-- Starting numbers, adjustable under Verwaltung > Dart & Gastro
INSERT INTO places (kind, number) SELECT 'dart', generate_series(1, 2);
INSERT INTO places (kind, number) SELECT 'gastro', generate_series(1, 4);

-- Desk team: names to choose from when something is cancelled (no logins, see users)
CREATE TABLE staff (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true
);

-- A reservation is either for a billiard table or for a place
ALTER TABLE reservations ALTER COLUMN table_id DROP NOT NULL;
ALTER TABLE reservations ADD COLUMN place_id int REFERENCES places(id);
ALTER TABLE reservations ADD CONSTRAINT reservations_table_or_place CHECK (num_nonnulls(table_id, place_id) = 1);
ALTER TABLE reservations ADD COLUMN cancelled_by_staff_id int REFERENCES staff(id);
ALTER TABLE reservations ADD COLUMN cancelled_at timestamptz;

ALTER TABLE sessions ADD COLUMN cancelled_by_staff_id int REFERENCES staff(id);

ALTER TABLE members ADD COLUMN birthday date;

-- One birthday mail per member and year. sent_at stays NULL if the app stopped while sending.
CREATE TABLE birthday_mails (
  member_id  int NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  year       int NOT NULL,
  email      text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  sent_at    timestamptz,
  PRIMARY KEY (member_id, year)
);
