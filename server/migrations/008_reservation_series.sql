-- Repeating reservations ("every Monday 17:00"): each date is an ordinary reservation, the series only ties them together.
CREATE TABLE reservation_series (
  id          serial PRIMARY KEY,
  every_weeks int NOT NULL CHECK (every_weeks BETWEEN 1 AND 8),
  created_by  int REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE reservations ADD COLUMN series_id int REFERENCES reservation_series(id);
CREATE INDEX reservations_series_idx ON reservations (series_id, starts_at) WHERE series_id IS NOT NULL;
