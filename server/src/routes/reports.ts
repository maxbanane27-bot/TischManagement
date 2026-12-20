import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../db.js';
import { requireAdmin, requireUser } from '../auth.js';
import { getSettings } from '../settings.js';
import { eachDate, loadOpening, openMinutesOn } from '../opening.js';
import { sessionDetail } from '../sessions.js';
import { dateStr, idParam, parse } from '../util.js';

export default async function reportRoutes(app: FastifyInstance) {
  /** Receipt data (also for reprints) */
  app.get('/api/receipts/:id', { preHandler: requireUser }, async (req) => {
    const { id } = parse(idParam, req.params);
    const detail = await sessionDetail(id);
    const settings = await getSettings();
    return { ...detail, business: settings.business };
  });

  /** Daily income statement with full usage details */
  app.get('/api/reports/daily', { preHandler: requireUser }, async (req) => {
    const { date } = parse(z.object({ date: dateStr }), req.query);
    const settings = await getSettings();
    const sessions = await q(
      `SELECT s.id, s.status, s.receipt_no, s.started_at, s.ended_at, s.persons, s.billed_minutes, s.time_cents, s.items_cents,
              s.discount_cents, s.bonus_minutes_redeemed, s.bonus_points_earned, s.bonus_points_redeemed, s.total_cents, s.vat_percent,
              s.payment_method, s.customer_name, s.cancel_note, cc.name AS category_name, cr.label AS cancel_reason, st.name AS cancelled_by_name,
              CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name, m.member_no,
              u1.display_name AS started_by_name, u2.display_name AS ended_by_name,
              (SELECT json_agg(json_build_object('table', b.number, 'type', tt.name, 'started_at', x.started_at, 'ended_at', x.ended_at,
                        'minutes', x.minutes, 'rate', x.price_per_hour_cents, 'cost', x.cost_cents) ORDER BY x.started_at)
               FROM session_segments x JOIN billiard_tables b ON b.id = x.table_id JOIN table_types tt ON tt.id = b.table_type_id
               WHERE x.session_id = s.id) AS segments,
              (SELECT json_agg(json_build_object('name', i.name, 'quantity', i.quantity, 'unit', i.unit_price_cents) ORDER BY i.added_at)
               FROM session_items i WHERE i.session_id = s.id) AS items
       FROM sessions s
       JOIN customer_categories cc ON cc.id = s.customer_category_id
       LEFT JOIN members m ON m.id = s.member_id
       LEFT JOIN cancel_reasons cr ON cr.id = s.cancel_reason_id
       LEFT JOIN users u1 ON u1.id = s.started_by
       LEFT JOIN users u2 ON u2.id = s.ended_by
       LEFT JOIN staff st ON st.id = s.cancelled_by_staff_id
       WHERE s.business_date = $1 AND s.status <> 'running'
       ORDER BY s.ended_at`,
      [date],
    );
    const byMethod = await q(
      `SELECT payment_method AS key, count(*)::int AS count, sum(total_cents)::int AS cents
       FROM sessions WHERE business_date = $1 AND status <> 'running' AND total_cents > 0 GROUP BY 1 ORDER BY 1`,
      [date],
    );
    const byCategory = await q(
      `SELECT cc.name AS key, count(*)::int AS count, sum(s.total_cents)::int AS cents, sum(s.billed_minutes)::int AS minutes
       FROM sessions s JOIN customer_categories cc ON cc.id = s.customer_category_id
       WHERE s.business_date = $1 AND s.status = 'finished' GROUP BY 1 ORDER BY 3 DESC`,
      [date],
    );
    // every monitored tariff is listed, also without cancellations, so the printout shows that it was checked
    const monitoredCancellations = await q(
      `SELECT cc.name AS key, count(s.id)::int AS count, count(s.id) FILTER (WHERE s.total_cents = 0)::int AS free,
              coalesce(sum(s.billed_minutes), 0)::int AS minutes, coalesce(sum(s.total_cents), 0)::int AS cents
       FROM customer_categories cc LEFT JOIN sessions s ON s.customer_category_id = cc.id AND s.business_date = $1 AND s.status = 'cancelled'
       WHERE cc.monitored GROUP BY cc.id HAVING cc.active OR count(s.id) > 0 ORDER BY cc.sort_order, cc.id`,
      [date],
    );
    const byTableType = await q(
      `SELECT tt.name AS key, count(DISTINCT x.session_id)::int AS count, sum(x.cost_cents)::int AS cents, sum(x.minutes)::int AS minutes
       FROM session_segments x JOIN sessions s ON s.id = x.session_id
       JOIN billiard_tables b ON b.id = x.table_id JOIN table_types tt ON tt.id = b.table_type_id
       WHERE s.business_date = $1 AND s.status <> 'running' GROUP BY 1 ORDER BY 1`,
      [date],
    );
    const byItem = await q(
      `SELECT i.name AS key, sum(i.quantity)::int AS count, sum(i.quantity * i.unit_price_cents)::int AS cents
       FROM session_items i JOIN sessions s ON s.id = i.session_id
       WHERE s.business_date = $1 AND s.status <> 'running' AND (s.status = 'finished' OR s.total_cents > 0) GROUP BY 1 ORDER BY 1`,
      [date],
    );
    const totals = await one(
      `SELECT count(*) FILTER (WHERE status = 'finished')::int AS sessions,
              count(*) FILTER (WHERE status = 'cancelled')::int AS cancellations,
              coalesce(sum(total_cents), 0)::int AS revenue,
              coalesce(sum(round(total_cents * vat_percent / (100 + vat_percent))), 0)::int AS vat,
              coalesce(sum(discount_cents), 0)::int AS bonus_discount,
              coalesce(sum(bonus_points_earned), 0)::int AS points_earned,
              coalesce(sum(bonus_points_redeemed), 0)::int AS points_redeemed,
              coalesce(sum(billed_minutes) FILTER (WHERE status = 'finished'), 0)::int AS minutes,
              coalesce(sum(persons) FILTER (WHERE status = 'finished'), 0)::int AS persons
       FROM sessions WHERE business_date = $1 AND status <> 'running'`,
      [date],
    );
    const running = await one<{ n: number }>(`SELECT count(*)::int AS n FROM sessions WHERE status = 'running'`);
    return { date, business: settings.business, sessions, byMethod, byCategory, byTableType, byItem, monitoredCancellations, totals, running: running?.n ?? 0, createdAt: new Date() };
  });

  // ------------------------------------------------------------------ Business intelligence (admin)

  const statsFilter = z.object({
    from: dateStr,
    to: dateStr,
    roomId: z.coerce.number().int().positive().optional(),
    tableTypeId: z.coerce.number().int().positive().optional(),
    categoryId: z.coerce.number().int().positive().optional(),
    clubId: z.coerce.number().int().positive().optional(),
  });
  type Filter = z.infer<typeof statsFilter>;

  /** Shared CTEs: filtered sessions (sess) and their filtered table segments (seg). Params $1..$6 */
  const base = `
    WITH sess AS (
      SELECT s.*, m.club_id FROM sessions s LEFT JOIN members m ON m.id = s.member_id
      WHERE s.status <> 'running' AND s.business_date BETWEEN $1::date AND $2::date
        AND ($3::int IS NULL OR s.customer_category_id = $3)
        AND ($4::int IS NULL OR m.club_id = $4)
        AND EXISTS (SELECT 1 FROM session_segments x JOIN billiard_tables b ON b.id = x.table_id
                    WHERE x.session_id = s.id AND ($5::int IS NULL OR b.room_id = $5) AND ($6::int IS NULL OR b.table_type_id = $6))
    ), seg AS (
      SELECT x.*, b.number, b.room_id, b.table_type_id, sess.business_date, sess.status, sess.customer_category_id, sess.club_id, sess.member_id
      FROM session_segments x JOIN sess ON sess.id = x.session_id JOIN billiard_tables b ON b.id = x.table_id
      WHERE ($5::int IS NULL OR b.room_id = $5) AND ($6::int IS NULL OR b.table_type_id = $6)
    )`;
  const params = (f: Filter, from = f.from, to = f.to) => [from, to, f.categoryId ?? null, f.clubId ?? null, f.roomId ?? null, f.tableTypeId ?? null];

  async function kpis(f: Filter, from: string, to: string, tableCount: number) {
    const k = await one(
      `${base}
       SELECT count(*) FILTER (WHERE status = 'finished')::int AS sessions,
              count(*) FILTER (WHERE status = 'cancelled')::int AS cancellations,
              coalesce(sum(total_cents), 0)::int AS revenue,
              coalesce(sum(billed_minutes) FILTER (WHERE status = 'finished'), 0)::int AS minutes,
              coalesce(sum(persons) FILTER (WHERE status = 'finished'), 0)::int AS persons,
              coalesce(avg(billed_minutes) FILTER (WHERE status = 'finished'), 0)::int AS avg_minutes,
              count(DISTINCT member_id)::int AS members
       FROM sess`,
      params(f, from, to),
    );
    const used = await one<{ m: number }>(`${base} SELECT coalesce(sum(minutes), 0)::int AS m FROM seg`, params(f, from, to));
    const { seasons, exceptions } = await loadOpening();
    const openPerTable = eachDate(from, to).reduce((s, d) => s + openMinutesOn(d, seasons, exceptions), 0);
    const utilization = openPerTable > 0 && tableCount > 0 ? (used!.m / (openPerTable * tableCount)) * 100 : null;
    return { ...k, utilization, openMinutesPerTable: openPerTable };
  }

  app.get('/api/stats', { preHandler: requireAdmin }, async (req) => {
    const f = parse(statsFilter, req.query);
    const p = params(f);

    const tables = await q<{ id: number; number: number; room_id: number; table_type_id: number; type_name: string }>(
      `SELECT b.id, b.number, b.room_id, b.table_type_id, tt.name AS type_name FROM billiard_tables b JOIN table_types tt ON tt.id = b.table_type_id
       WHERE ($1::int IS NULL OR b.room_id = $1) AND ($2::int IS NULL OR b.table_type_id = $2) AND (b.active OR EXISTS (SELECT 1 FROM session_segments x WHERE x.table_id = b.id))
       ORDER BY b.number`,
      [f.roomId ?? null, f.tableTypeId ?? null],
    );

    // previous period of the same length for comparison
    const days = eachDate(f.from, f.to).length;
    const prevTo = new Date(`${f.from}T12:00:00Z`);
    prevTo.setUTCDate(prevTo.getUTCDate() - 1);
    const prevFrom = new Date(prevTo);
    prevFrom.setUTCDate(prevFrom.getUTCDate() - (days - 1));
    const iso = (d: Date) => d.toISOString().slice(0, 10);

    const [current, previous] = await Promise.all([kpis(f, f.from, f.to, tables.length), kpis(f, iso(prevFrom), iso(prevTo), tables.length)]);

    const granularity = days <= 62 ? 'day' : days <= 3 * 366 ? 'month' : 'year';
    const series = await q(
      `${base}
       SELECT to_char(date_trunc('${granularity}', business_date), '${granularity === 'day' ? 'YYYY-MM-DD' : granularity === 'month' ? 'YYYY-MM' : 'YYYY'}') AS bucket,
              coalesce(sum(total_cents), 0)::int AS revenue,
              coalesce(sum(billed_minutes) FILTER (WHERE status = 'finished'), 0)::int AS minutes,
              count(*) FILTER (WHERE status = 'finished')::int AS sessions
       FROM sess GROUP BY 1 ORDER BY 1`,
      p,
    );

    const perTableRows = await q(
      `${base}
       SELECT table_id, coalesce(sum(minutes), 0)::int AS minutes, count(DISTINCT session_id)::int AS sessions, coalesce(sum(cost_cents), 0)::int AS revenue
       FROM seg GROUP BY table_id`,
      p,
    );
    const perTable = tables.map((t) => {
      const r = perTableRows.find((x) => x.table_id === t.id);
      const minutes = r?.minutes ?? 0;
      return {
        tableId: t.id,
        number: t.number,
        typeName: t.type_name,
        minutes,
        sessions: r?.sessions ?? 0,
        revenue: r?.revenue ?? 0,
        utilization: current.openMinutesPerTable > 0 ? (minutes / current.openMinutesPerTable) * 100 : null,
      };
    });

    const perCategory = await q(
      `${base}
       SELECT cc.name, cc.color, count(*) FILTER (WHERE sess.status = 'finished')::int AS sessions,
              coalesce(sum(sess.total_cents), 0)::int AS revenue, coalesce(sum(sess.billed_minutes), 0)::int AS minutes
       FROM sess JOIN customer_categories cc ON cc.id = sess.customer_category_id
       GROUP BY cc.id ORDER BY revenue DESC`,
      p,
    );
    const perClub = await q(
      `${base}
       SELECT cl.id, cl.name, count(*) FILTER (WHERE sess.status = 'finished')::int AS sessions, count(DISTINCT sess.member_id)::int AS members,
              coalesce(sum(sess.total_cents), 0)::int AS revenue, coalesce(sum(sess.billed_minutes), 0)::int AS minutes
       FROM sess JOIN clubs cl ON cl.id = sess.club_id
       GROUP BY cl.id ORDER BY minutes DESC`,
      p,
    );
    const topMembers = await q(
      `${base}
       SELECT m.id, m.first_name || ' ' || m.last_name AS name, cl.name AS club_name,
              count(*) FILTER (WHERE sess.status = 'finished')::int AS sessions, coalesce(sum(sess.total_cents), 0)::int AS revenue,
              coalesce(sum(sess.billed_minutes), 0)::int AS minutes, coalesce(sum(sess.bonus_points_earned), 0)::int AS points
       FROM sess JOIN members m ON m.id = sess.member_id LEFT JOIN clubs cl ON cl.id = m.club_id
       GROUP BY m.id, cl.name ORDER BY minutes DESC LIMIT 20`,
      p,
    );
    const perItem = await q(
      `${base}
       SELECT i.name, sum(i.quantity)::int AS quantity, sum(i.quantity * i.unit_price_cents)::int AS revenue
       FROM session_items i JOIN sess ON sess.id = i.session_id WHERE sess.status = 'finished' OR sess.total_cents > 0
       GROUP BY i.name ORDER BY quantity DESC`,
      p,
    );
    const heatmap = await q(
      `${base}
       SELECT extract(isodow FROM h)::int AS weekday, extract(hour FROM h)::int AS hour,
              round(sum(extract(epoch FROM least(seg.ended_at, h + interval '1 hour') - greatest(seg.started_at, h)) / 60))::int AS minutes
       FROM seg, generate_series(date_trunc('hour', seg.started_at), seg.ended_at, interval '1 hour') AS h
       WHERE seg.ended_at IS NOT NULL
       GROUP BY 1, 2`,
      p,
    );
    const cancelReasons = await q(
      `${base}
       SELECT coalesce(cr.label, '–') AS name, count(*)::int AS count
       FROM sess LEFT JOIN cancel_reasons cr ON cr.id = sess.cancel_reason_id
       WHERE sess.status = 'cancelled' GROUP BY 1 ORDER BY 2 DESC`,
      p,
    );

    return {
      filter: f,
      granularity,
      current,
      previous: { ...previous, from: iso(prevFrom), to: iso(prevTo) },
      series,
      perTable,
      perCategory,
      perClub,
      topMembers,
      perItem,
      heatmap,
      cancelReasons,
    };
  });

  /** Month-by-month comparison across all years (same filters except the date range) */
  app.get('/api/stats/years', { preHandler: requireAdmin }, async (req) => {
    const f = parse(statsFilter.partial({ from: true, to: true }), req.query);
    return q(
      `${base}
       SELECT extract(year FROM business_date)::int AS year, extract(month FROM business_date)::int AS month,
              coalesce(sum(total_cents), 0)::int AS revenue,
              coalesce(sum(billed_minutes) FILTER (WHERE status = 'finished'), 0)::int AS minutes,
              count(*) FILTER (WHERE status = 'finished')::int AS sessions
       FROM sess GROUP BY 1, 2 ORDER BY 1, 2`,
      params({ ...f, from: '1900-01-01', to: '2999-12-31' } as Filter),
    );
  });
}
