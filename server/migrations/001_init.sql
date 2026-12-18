-- TischManagement - initial schema
-- All money values are stored in cents (gross, incl. VAT). All times are timestamptz.

CREATE TABLE settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE users (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  display_name  text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin', 'desk')),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rooms (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true
);

CREATE TABLE table_types (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('pool', 'snooker')),
  sort_order int NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true
);

-- pos_x / pos_y: centre of the table in percent of the room canvas (0..100)
CREATE TABLE billiard_tables (
  id            serial PRIMARY KEY,
  number        int NOT NULL UNIQUE,
  room_id       int NOT NULL REFERENCES rooms(id),
  table_type_id int NOT NULL REFERENCES table_types(id),
  pos_x         real NOT NULL DEFAULT 50,
  pos_y         real NOT NULL DEFAULT 50,
  rotation      int NOT NULL DEFAULT 0,
  scale         real NOT NULL DEFAULT 1,
  active        boolean NOT NULL DEFAULT true,
  note          text
);

CREATE TABLE customer_categories (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  description text,
  earns_bonus boolean NOT NULL DEFAULT false,
  is_default  boolean NOT NULL DEFAULT false,
  color       text NOT NULL DEFAULT '#64748b',
  sort_order  int NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true
);

CREATE TABLE tariffs (
  customer_category_id int NOT NULL REFERENCES customer_categories(id) ON DELETE CASCADE,
  table_type_id        int NOT NULL REFERENCES table_types(id) ON DELETE CASCADE,
  price_per_hour_cents int NOT NULL CHECK (price_per_hour_cents >= 0),
  PRIMARY KEY (customer_category_id, table_type_id)
);

CREATE TABLE accessories (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  price_cents int NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  is_cue      boolean NOT NULL DEFAULT false,
  sort_order  int NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true
);

CREATE TABLE cancel_reasons (
  id         serial PRIMARY KEY,
  label      text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true
);

CREATE TABLE clubs (
  id             serial PRIMARY KEY,
  name           text NOT NULL,
  contact_person text,
  phone          text,
  email          text,
  notes          text,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE members (
  id                   serial PRIMARY KEY,
  member_no            text UNIQUE,
  first_name           text NOT NULL,
  last_name            text NOT NULL,
  phone                text,
  email                text,
  customer_category_id int NOT NULL REFERENCES customer_categories(id),
  club_id              int REFERENCES clubs(id) ON DELETE SET NULL,
  photo                bytea,
  photo_mime           text,
  notes                text,
  active               boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX members_name_idx ON members (lower(last_name), lower(first_name));

-- Gap-free receipt numbers (a sequence would leave gaps after rolled-back transactions)
CREATE TABLE counters (
  name  text PRIMARY KEY,
  value int NOT NULL
);
INSERT INTO counters (name, value) VALUES ('receipt_no', 0);

-- One session = one group of customers using one or more tables (table switches create segments)
CREATE TABLE sessions (
  id                     serial PRIMARY KEY,
  status                 text NOT NULL CHECK (status IN ('running', 'finished', 'cancelled')),
  customer_category_id   int NOT NULL REFERENCES customer_categories(id),
  member_id              int REFERENCES members(id),
  customer_name          text,
  persons                int NOT NULL DEFAULT 1 CHECK (persons BETWEEN 1 AND 50),
  reservation_id         int,
  notes                  text,
  started_at             timestamptz NOT NULL DEFAULT now(),
  ended_at               timestamptz,
  business_date          date,
  started_by             int REFERENCES users(id),
  ended_by               int REFERENCES users(id),
  -- snapshot of the final bill
  billed_minutes         int,
  time_cents             int,
  items_cents            int,
  discount_cents         int,
  bonus_minutes_redeemed int,
  bonus_points_redeemed  int,
  bonus_points_earned    int,
  total_cents            int,
  vat_percent            numeric(5,2),
  payment_method         text CHECK (payment_method IN ('bar', 'karte', 'sonstige')),
  paid_at                timestamptz,
  receipt_no             int UNIQUE,
  cancel_reason_id       int REFERENCES cancel_reasons(id),
  cancel_note            text
);
CREATE INDEX sessions_status_idx ON sessions (status);
CREATE INDEX sessions_business_date_idx ON sessions (business_date);
CREATE INDEX sessions_member_idx ON sessions (member_id);
CREATE INDEX sessions_started_idx ON sessions (started_at);

CREATE TABLE session_segments (
  id                   serial PRIMARY KEY,
  session_id           int NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  table_id             int NOT NULL REFERENCES billiard_tables(id),
  started_at           timestamptz NOT NULL,
  ended_at             timestamptz,
  price_per_hour_cents int NOT NULL,
  minutes              int,
  cost_cents           int
);
-- A table can only be occupied by one running session at a time
CREATE UNIQUE INDEX session_segments_one_open_per_table ON session_segments (table_id) WHERE ended_at IS NULL;
CREATE INDEX session_segments_session_idx ON session_segments (session_id);
CREATE INDEX session_segments_table_idx ON session_segments (table_id, started_at);

CREATE TABLE session_items (
  id               serial PRIMARY KEY,
  session_id       int NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  accessory_id     int REFERENCES accessories(id),
  name             text NOT NULL,
  is_cue           boolean NOT NULL DEFAULT false,
  unit_price_cents int NOT NULL,
  quantity         int NOT NULL CHECK (quantity > 0),
  added_at         timestamptz NOT NULL DEFAULT now(),
  added_by         int REFERENCES users(id)
);
CREATE INDEX session_items_session_idx ON session_items (session_id);

-- Payments are kept separately so a card terminal can be integrated later
CREATE TABLE payments (
  id           serial PRIMARY KEY,
  session_id   int NOT NULL REFERENCES sessions(id),
  method       text NOT NULL CHECK (method IN ('bar', 'karte', 'sonstige')),
  amount_cents int NOT NULL,
  status       text NOT NULL DEFAULT 'ok' CHECK (status IN ('pending', 'ok', 'failed')),
  reference    text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   int REFERENCES users(id)
);

CREATE TABLE bonus_transactions (
  id         serial PRIMARY KEY,
  member_id  int NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  session_id int REFERENCES sessions(id),
  points     int NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('earn', 'redeem', 'adjust')),
  note       text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by int REFERENCES users(id)
);
CREATE INDEX bonus_transactions_member_idx ON bonus_transactions (member_id);

CREATE TABLE reservations (
  id            serial PRIMARY KEY,
  table_id      int NOT NULL REFERENCES billiard_tables(id),
  customer_name text NOT NULL,
  phone         text,
  member_id     int REFERENCES members(id),
  persons       int NOT NULL DEFAULT 2,
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz NOT NULL,
  notes         text,
  status        text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'checked_in', 'cancelled', 'no_show')),
  session_id    int REFERENCES sessions(id),
  created_by    int REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX reservations_time_idx ON reservations (starts_at);

-- Opening hours per season. A season repeats every year and runs from its start (month/day)
-- until the next season starts. weekday: ISO (1 = Monday ... 7 = Sunday).
-- close_time <= open_time means the business closes after midnight.
CREATE TABLE opening_seasons (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  start_month int NOT NULL CHECK (start_month BETWEEN 1 AND 12),
  start_day   int NOT NULL CHECK (start_day BETWEEN 1 AND 31),
  UNIQUE (start_month, start_day)
);

CREATE TABLE opening_hours (
  season_id  int NOT NULL REFERENCES opening_seasons(id) ON DELETE CASCADE,
  weekday    int NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  open_time  time,
  close_time time,
  closed     boolean NOT NULL DEFAULT false,
  PRIMARY KEY (season_id, weekday)
);

-- Special days (holidays, events) override the weekly schedule
CREATE TABLE opening_exceptions (
  day        date PRIMARY KEY,
  open_time  time,
  close_time time,
  closed     boolean NOT NULL DEFAULT false,
  note       text
);
