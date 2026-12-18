-- Synthetic bookings for testing statistics / reports. DEV DATABASE ONLY - never run against production.
-- Usage: .claude/skills/tischmanagement-dev/scripts/dev.sh psql < .claude/skills/tischmanagement-dev/scripts/seed-history.sql
-- Creates 4-13 finished bookings per day from 2025-01-01 until yesterday.
DO $$
DECLARE d date; i int; t record; st timestamptz; mins int; rate int; sid int; cat int; mem int; members int[];
BEGIN
  members := ARRAY(SELECT id FROM members WHERE active);
  FOR d IN SELECT generate_series(date '2025-01-01', current_date - 1, interval '1 day')::date LOOP
    FOR i IN 1..(4 + floor(random() * 10))::int LOOP
      SELECT bt.id, bt.table_type_id INTO t FROM billiard_tables bt WHERE bt.active ORDER BY random() LIMIT 1;
      SELECT id INTO cat FROM customer_categories WHERE active ORDER BY random() LIMIT 1;
      SELECT price_per_hour_cents INTO rate FROM tariffs WHERE customer_category_id = cat AND table_type_id = t.table_type_id;
      CONTINUE WHEN rate IS NULL;
      st := (d + time '17:00' + (random() * 6 * 60 || ' min')::interval) AT TIME ZONE 'Europe/Vienna';
      mins := 30 + floor(random() * 150)::int;
      mem := CASE WHEN cardinality(members) > 0 AND random() < 0.4 THEN members[1 + floor(random() * cardinality(members))::int] END;
      UPDATE counters SET value = value + 1 WHERE name = 'receipt_no';
      INSERT INTO sessions (status, customer_category_id, member_id, persons, started_at, ended_at, business_date, billed_minutes,
                            time_cents, items_cents, discount_cents, total_cents, vat_percent, payment_method, paid_at, receipt_no, bonus_points_earned)
      VALUES ('finished', cat, mem, 1 + floor(random() * 4)::int, st, st + (mins || ' min')::interval, d, mins,
              round(mins * rate / 60.0), 0, 0, round(mins * rate / 60.0), 20,
              CASE WHEN random() < 0.6 THEN 'bar' ELSE 'karte' END, st + (mins || ' min')::interval,
              (SELECT value FROM counters WHERE name = 'receipt_no'), CASE WHEN mem IS NULL THEN 0 ELSE mins / 6 END)
      RETURNING id INTO sid;
      INSERT INTO session_segments (session_id, table_id, started_at, ended_at, price_per_hour_cents, minutes, cost_cents)
      VALUES (sid, t.id, st, st + (mins || ' min')::interval, rate, mins, round(mins * rate / 60.0));
    END LOOP;
  END LOOP;
END $$;
SELECT count(*) AS sessions_total FROM sessions;
