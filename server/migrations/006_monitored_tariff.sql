-- "Überwachter Tarif": cancellations of these customer categories get their own summary in the daily report
ALTER TABLE customer_categories ADD COLUMN monitored boolean NOT NULL DEFAULT false;
