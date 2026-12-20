-- Seasons start on a real date, so every year can have its own plan. A year without seasons uses the
-- latest earlier plan (see server/src/opening.ts), so the existing seasons keep applying as before.
ALTER TABLE opening_seasons ADD COLUMN starts_on date;
-- 31 June and the like were accepted until now: use the last day of that month
UPDATE opening_seasons s SET starts_on = least(m.first + s.start_day - 1, (m.first + interval '1 month - 1 day')::date)
FROM (SELECT id, make_date(extract(year FROM now())::int, start_month, 1) AS first FROM opening_seasons) m
WHERE m.id = s.id;
ALTER TABLE opening_seasons ALTER COLUMN starts_on SET NOT NULL;
ALTER TABLE opening_seasons ADD UNIQUE (starts_on);
ALTER TABLE opening_seasons DROP COLUMN start_month, DROP COLUMN start_day;
