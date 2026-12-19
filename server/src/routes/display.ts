import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../db.js';
import { requireLogin, requireUser } from '../auth.js';
import { displayState } from '../display.js';
import { broadcast } from '../events.js';
import { loadOpening, openingOn } from '../opening.js';
import { businessDate } from '../pricing.js';
import { sessionDetail } from '../sessions.js';
import { getSettings } from '../settings.js';
import { parse } from '../util.js';

const deskId = z.string().regex(/^[a-z0-9]{8,64}$/);

/** The open bill, reduced to what may be seen publicly: no names, phone numbers or notes */
async function currentView(desk?: string) {
  for (const e of displayState.entries(desk)) {
    const d = await sessionDetail(e.sessionId, e.kind === 'paid' ? {} : { bonusRewards: e.bonusRewards, now: e.asOf });
    // cancelled, or finished somewhere else in the meantime
    if (d.session.status !== (e.kind === 'paid' ? 'finished' : 'running')) continue;
    const last = d.bill.segments[d.bill.segments.length - 1];
    const type = await one<{ kind: string }>(
      'SELECT tt.kind FROM billiard_tables bt JOIN table_types tt ON tt.id = bt.table_type_id WHERE bt.id = $1',
      [last.tableId],
    );
    return {
      kind: e.kind,
      tableNumber: last.tableNumber,
      tableTypeName: last.tableTypeName,
      tableKind: type?.kind ?? 'pool',
      startedAt: d.session.started_at,
      persons: d.session.persons,
      paymentMethod: d.session.payment_method,
      bill: d.bill,
      bonus: { enabled: d.bonus.enabled, balance: d.bonus.balance, points: d.bonus.canEarn ? d.bonus.pointsPreview : 0 },
    };
  }
  return null;
}

/** Tariffs and offers shown while nobody is paying */
async function promo() {
  const [settings, types, categories, tariffs, accessories, opening] = await Promise.all([
    getSettings(),
    q<{ id: number; name: string; kind: string }>('SELECT id, name, kind FROM table_types WHERE active ORDER BY sort_order, id'),
    q<{ id: number; name: string; earns_bonus: boolean; is_default: boolean }>(
      'SELECT id, name, earns_bonus, is_default FROM customer_categories WHERE active ORDER BY sort_order, id',
    ),
    q<{ customer_category_id: number; table_type_id: number; price_per_hour_cents: number }>('SELECT * FROM tariffs'),
    q<{ name: string; price_cents: number }>('SELECT name, price_cents FROM accessories WHERE active AND price_cents > 0 ORDER BY sort_order, id'),
    loadOpening(),
  ]);
  const { billing, bonus, business } = settings;
  return {
    business: { name: business.name, phone: business.phone },
    types: types
      .map((t) => ({
        ...t,
        prices: categories.flatMap((c) => {
          const tariff = tariffs.find((x) => x.customer_category_id === c.id && x.table_type_id === t.id);
          return tariff ? [{ categoryId: c.id, name: c.name, isDefault: c.is_default, pricePerHourCents: tariff.price_per_hour_cents }] : [];
        }),
      }))
      .filter((t) => t.prices.length > 0),
    accessories: accessories.map((a) => ({ name: a.name, priceCents: a.price_cents })),
    perMinute: billing.incrementMinutes <= 1 && billing.minimumMinutes <= 1,
    bonus: {
      enabled: bonus.enabled && bonus.redeemThresholdPoints > 0 && categories.some((c) => c.earns_bonus),
      pointsPerHour: bonus.pointsPerHour,
      thresholdPoints: bonus.redeemThresholdPoints,
      redeemMinutes: bonus.redeemMinutes,
      categories: categories.filter((c) => c.earns_bonus).map((c) => c.name),
    },
    today: openingOn(businessDate(new Date(), billing.dayChangeHour), opening.seasons, opening.exceptions),
  };
}

export default async function displayRoutes(app: FastifyInstance) {
  /** The only data the front screen login can read. Desks pass their own id to see just their own bill. */
  app.get('/api/display', { preHandler: requireLogin }, async (req) => {
    const { desk } = parse(z.object({ desk: deskId.optional() }), req.query);
    const [view, offers] = await Promise.all([currentView(desk), promo()]);
    return { view, promo: offers, serverTime: new Date() };
  });

  /** A desk reports the bill it has open (repeated regularly) or that it was closed */
  app.post('/api/display', { preHandler: requireUser }, async (req) => {
    const b = parse(
      z.discriminatedUnion('action', [
        z.object({
          action: z.literal('show'),
          deskId,
          kind: z.enum(['bill', 'interim']),
          sessionId: z.number().int().positive(),
          bonusRewards: z.number().int().min(0).max(100).default(0),
          asOf: z.coerce.date(),
        }),
        z.object({ action: z.literal('clear'), deskId }),
      ]),
      req.body,
    );
    const changed =
      b.action === 'clear'
        ? displayState.clear(b.deskId)
        : displayState.show(b.deskId, { kind: b.kind, sessionId: b.sessionId, bonusRewards: b.bonusRewards, asOf: b.asOf });
    if (changed) broadcast('display');
    return { ok: true };
  });
}
