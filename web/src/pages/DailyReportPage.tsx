import { ReactNode, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { api } from '../lib/api';
import { useConfig } from '../lib/hooks';
import { addDays, businessToday, euro, fmtDateTime, fmtDuration, fmtTime, fmtWeekdayDate, paymentLabel } from '../lib/format';
import { printElement, reportCss } from '../lib/print';
import { Badge, Button, Loading, Modal, PageHeader, sortRows, SortState, SortTh, useErrorToast } from '../components/ui';
import { reprintReceipt } from '../components/Receipt';
import type { Settings } from '../lib/types';

interface KeyRow {
  key: string;
  count: number;
  cents: number;
  minutes?: number;
}

interface DailyReport {
  date: string;
  business: Settings['business'];
  running: number;
  createdAt: string;
  totals: {
    sessions: number;
    cancellations: number;
    revenue: number;
    vat: number;
    bonus_discount: number;
    points_earned: number;
    points_redeemed: number;
    minutes: number;
    persons: number;
  };
  byMethod: KeyRow[];
  byCategory: KeyRow[];
  byTableType: KeyRow[];
  byItem: KeyRow[];
  monitoredCancellations: { key: string; count: number; free: number; minutes: number; cents: number }[];
  sessions: {
    id: number;
    status: string;
    receipt_no: number | null;
    started_at: string;
    ended_at: string;
    persons: number;
    billed_minutes: number;
    time_cents: number;
    items_cents: number;
    discount_cents: number;
    bonus_minutes_redeemed: number | null;
    vat_percent: number;
    total_cents: number;
    payment_method: string | null;
    customer_name: string | null;
    category_name: string;
    cancel_reason: string | null;
    cancel_note: string | null;
    cancelled_by_name: string | null;
    member_name: string | null;
    member_no: string | null;
    started_by_name: string | null;
    ended_by_name: string | null;
    bonus_points_earned: number | null;
    bonus_points_redeemed: number | null;
    segments: { table: number; type: string; started_at: string; ended_at: string; minutes: number; rate: number; cost: number }[];
    items: { name: string; quantity: number; unit: number }[] | null;
  }[];
}

type Booking = DailyReport['sessions'][number];
type SortKey = 'receipt' | 'time' | 'table' | 'customer' | 'persons' | 'minutes' | 'play' | 'items' | 'bonus' | 'total' | 'payment';

const customerOf = (s: Booking) => s.member_name ?? s.customer_name ?? '';
const tablesOf = (s: Booking) => s.segments.map((sg) => sg.table).join(' → ');
const paymentOf = (s: Booking) => (s.status === 'cancelled' ? `Storno: ${s.cancel_reason}` : paymentLabel[s.payment_method ?? ''] ?? '');
const SORTERS: Record<SortKey, (a: Booking, b: Booking) => number> = {
  receipt: (a, b) => (a.receipt_no ?? 0) - (b.receipt_no ?? 0),
  time: (a, b) => a.started_at.localeCompare(b.started_at) || a.ended_at.localeCompare(b.ended_at),
  table: (a, b) => tablesOf(a).localeCompare(tablesOf(b), 'de', { numeric: true }),
  customer: (a, b) => customerOf(a).localeCompare(customerOf(b), 'de', { sensitivity: 'base' }) || a.category_name.localeCompare(b.category_name, 'de'),
  persons: (a, b) => a.persons - b.persons,
  minutes: (a, b) => a.billed_minutes - b.billed_minutes,
  play: (a, b) => a.time_cents - b.time_cents,
  items: (a, b) => a.items_cents - b.items_cents,
  bonus: (a, b) => a.discount_cents - b.discount_cents,
  total: (a, b) => a.total_cents - b.total_cents,
  payment: (a, b) => paymentOf(a).localeCompare(paymentOf(b), 'de'),
};
const isEmpty: Partial<Record<SortKey, (s: Booking) => boolean>> = {
  receipt: (s) => s.receipt_no == null,
  customer: (s) => !customerOf(s),
  bonus: (s) => !s.discount_cents,
};

export function DailyReportPage() {
  const { data: config } = useConfig();
  const [date, setDate] = useState<string | null>(null);
  const day = date ?? (config ? businessToday(config.settings.billing.dayChangeHour) : null);
  const { data } = useQuery({ queryKey: ['daily', day], queryFn: () => api.get<DailyReport>(`/api/reports/daily?date=${day}`), enabled: !!day });
  const [sort, setSort] = useState<SortState<SortKey> | null>(null);
  const bookings = useMemo(() => sortRows(data?.sessions ?? [], sort, SORTERS, isEmpty), [data, sort]); // default: by end of the booking
  const th = (label: string, key: SortKey, align?: 'right') => <SortTh label={label} sortKey={key} sort={sort} onSort={setSort} align={align} />;
  const [bookingId, setBookingId] = useState<number | null>(null); // booking whose details are shown
  const booking = data?.sessions.find((s) => s.id === bookingId);
  const [cancellations, setCancellations] = useState<{ tariff?: string } | null>(null); // pop-up: all of the day, or of one tariff

  return (
    <>
      <PageHeader
        title="Tagesabschluss"
        actions={
          <Button variant="primary" icon={<Printer className="h-5 w-5" />} disabled={!data} onClick={() => data && printElement(<ReportDocument r={data} />, reportCss, `Tagesabschluss ${data.date}`)}>
            Drucken
          </Button>
        }
      >
        Einnahmen eines Geschäftstages mit allen Buchungsdetails. Buchungen nach Mitternacht zählen bis {config?.settings.billing.dayChangeHour ?? 6}:00 Uhr zum Vortag.
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button onClick={() => day && setDate(addDays(day, -1))} aria-label="Vorheriger Tag">
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <input type="date" className="input w-auto" value={day ?? ''} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <Button onClick={() => day && setDate(addDays(day, 1))} aria-label="Nächster Tag">
          <ChevronRight className="h-5 w-5" />
        </Button>
        {day && <span className="ml-2 text-lg font-semibold text-slate-200">{fmtWeekdayDate(day)}</span>}
      </div>
      {!data ? (
        <Loading />
      ) : (
        <>
          {data.running > 0 && (
            <div className="mb-4 flex items-center gap-2 rounded-xl bg-amber-500/10 p-3 font-medium text-amber-200">
              <AlertTriangle className="h-5 w-5" /> Achtung: {data.running} Tisch(e) laufen noch und sind in diesem Abschluss nicht enthalten.
            </div>
          )}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Einnahmen gesamt" value={euro(data.totals.revenue)} sub={`inkl. MwSt. ${euro(data.totals.vat)}`} strong />
            {data.byMethod.map((m) => (
              <Kpi key={m.key} label={`davon ${paymentLabel[m.key] ?? m.key}`} value={euro(m.cents)} sub={`${m.count} Buchungen`} />
            ))}
            <Kpi label="Buchungen" value={String(data.totals.sessions)} sub={`${data.totals.persons} Personen · ${fmtDuration(data.totals.minutes)}`} />
            <Kpi
              label="Stornos"
              value={String(data.totals.cancellations)}
              sub={data.totals.cancellations > 0 ? 'Wer hat storniert?' : undefined}
              onClick={data.totals.cancellations > 0 ? () => setCancellations({}) : undefined}
            />
            <Kpi label="Bonus" value={`−${euro(data.totals.bonus_discount)}`} sub={`+${data.totals.points_earned} / −${data.totals.points_redeemed} Punkte`} />
          </div>
          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Breakdown title="Nach Tischtyp (Spielzeit)" rows={data.byTableType} showMinutes />
            <Breakdown title="Nach Kundenkategorie" rows={data.byCategory} showMinutes />
            <Breakdown title="Zubehör" rows={data.byItem} countLabel="Stk." />
          </div>
          {data.monitoredCancellations.length > 0 && (
            <div className="card mb-4 overflow-x-auto p-4">
              <h3 className="mb-2 font-bold">Stornierungen nach Tarif (überwachte Tarife)</h3>
              {data.monitoredCancellations.some((r) => r.count > 0) && <p className="mb-2 text-sm text-slate-400">Tarif antippen, um zu sehen, wer storniert hat.</p>}
              <MonitoredCancellations rows={data.monitoredCancellations} className="table-std" right="text-right" onOpen={(tariff) => setCancellations({ tariff })} />
            </div>
          )}
          {/* own scroll area: once scrolled into view it fills the screen, and the column headers stay visible */}
          <div className="card overflow-auto" style={{ maxHeight: 'max(24rem, calc(100dvh - 8rem))' }}>
            <table className="table-std table-sticky">
              <thead>
                <tr>
                  {th('Beleg', 'receipt')}
                  {th('Zeit', 'time')}
                  {th('Tisch-Nr', 'table')}
                  {th('Kunde', 'customer')}
                  {th('Pers.', 'persons')}
                  {th('Min.', 'minutes')}
                  {th('Spielzeit', 'play', 'right')}
                  {th('Zubehör', 'items', 'right')}
                  {th('Bonus', 'bonus', 'right')}
                  {th('Gesamt', 'total', 'right')}
                  {th('Zahlung', 'payment')}
                </tr>
              </thead>
              <tbody>
                {data.sessions.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-6 text-center text-slate-400">
                      Keine Buchungen an diesem Tag.
                    </td>
                  </tr>
                )}
                {bookings.map((s) => (
                  <tr key={s.id} className={clsx('cursor-pointer', s.status === 'cancelled' && 'bg-red-500/10')} onClick={() => setBookingId(s.id)}>
                    <td className="num font-semibold">
                      {/* for the keyboard; the click bubbles up to the row */}
                      <button type="button" aria-haspopup="dialog" aria-label={`Details zu ${s.receipt_no ? `Beleg ${s.receipt_no}` : 'Buchung ohne Beleg'}`}>
                        {s.receipt_no ?? '–'}
                      </button>
                    </td>
                    <td className="num whitespace-nowrap">
                      {fmtTime(s.started_at)}–{fmtTime(s.ended_at)}
                    </td>
                    <td>{tablesOf(s)}</td>
                    <td>
                      {s.member_name ?? s.customer_name ?? '–'}
                      <div className="text-xs text-slate-400">{s.category_name}</div>
                    </td>
                    <td>{s.persons}</td>
                    <td>{s.billed_minutes}</td>
                    <td className="num text-right">{euro(s.time_cents)}</td>
                    <td className="num text-right">{euro(s.items_cents)}</td>
                    <td className="num text-right">{s.discount_cents ? `−${euro(s.discount_cents)}` : ''}</td>
                    <td className="num text-right font-bold">{euro(s.total_cents)}</td>
                    <td>
                      {s.status === 'cancelled' ? (
                        <>
                          <Badge color="red" className="whitespace-nowrap">Storno: {s.cancel_reason}</Badge>
                          {s.cancelled_by_name && <div className="mt-0.5 text-xs text-slate-400">von {s.cancelled_by_name}</div>}
                        </>
                      ) : (
                        paymentLabel[s.payment_method ?? '']
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {booking && <BookingModal s={booking} onClose={() => setBookingId(null)} />}
          {cancellations && (
            <CancellationsModal
              title={`Stornierungen ${cancellations.tariff ? `${cancellations.tariff}, ` : ''}${fmtWeekdayDate(data.date)}`}
              rows={data.sessions.filter((s) => s.status === 'cancelled' && (!cancellations.tariff || s.category_name === cancellations.tariff))}
              onClose={() => setCancellations(null)}
            />
          )}
        </>
      )}
    </>
  );
}

/** Everything about one booking: customer, tables, accessories, bill, who handled it */
function BookingModal({ s, onClose }: { s: Booking; onClose: () => void }) {
  const onError = useErrorToast();
  const cancelled = s.status === 'cancelled';
  const free = cancelled && s.total_cents === 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={s.receipt_no ? `Beleg ${s.receipt_no}` : 'Buchung ohne Beleg'}
      size="lg"
      footer={
        <>
          {s.receipt_no && (
            <Button icon={<Printer className="h-5 w-5" />} onClick={() => reprintReceipt(s.id).catch(onError)}>
              Beleg drucken
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            Schließen
          </Button>
        </>
      }
    >
      {cancelled && (
        <div className="mb-4 rounded-xl bg-red-500/10 p-3 ring-1 ring-red-500/30">
          <div className="font-bold text-red-300">
            {free ? 'Kostenlos storniert' : 'Storniert und verrechnet'}: {s.cancel_reason}
          </div>
          <div className="text-sm text-slate-300">Storniert von {s.cancelled_by_name ?? '(nicht erfasst)'}</div>
          {s.cancel_note && <div className="mt-1 text-sm text-slate-300">Notiz: {s.cancel_note}</div>}
        </div>
      )}
      <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        <Detail label="Kunde">
          {customerOf(s) || '–'}
          {s.member_no && <span className="font-normal text-slate-400"> ({s.member_no})</span>}
        </Detail>
        <Detail label="Tarif">{s.category_name}</Detail>
        <Detail label="Personen">{s.persons}</Detail>
        <Detail label="Beginn">{fmtDateTime(s.started_at)}</Detail>
        <Detail label="Ende">{fmtDateTime(s.ended_at)}</Detail>
        <Detail label="Spielzeit">{fmtDuration(s.billed_minutes)}</Detail>
        <Detail label="Gestartet von">{s.started_by_name ?? '–'}</Detail>
        <Detail label={cancelled ? 'Angemeldet beim Storno' : 'Kassiert von'}>{s.ended_by_name ?? '–'}</Detail>
        <Detail label="Zahlung">{paymentLabel[s.payment_method ?? ''] ?? '–'}</Detail>
      </dl>
      <div className="overflow-x-auto">
        <table className="table-std">
          <thead>
            <tr>
              <th>Tisch-Nr</th>
              <th>Zeit</th>
              <th className="text-right">Min.</th>
              <th className="text-right">Preis pro Stunde</th>
              <th className="text-right">Betrag</th>
            </tr>
          </thead>
          <tbody>
            {s.segments.map((sg, i) => (
              <tr key={i}>
                <td>
                  <b>{sg.table}</b> <span className="text-slate-400">({sg.type})</span>
                </td>
                <td className="num whitespace-nowrap">
                  {fmtTime(sg.started_at)}–{fmtTime(sg.ended_at)}
                </td>
                <td className="num text-right">{sg.minutes}</td>
                <td className="num text-right">{euro(sg.rate)}</td>
                <td className="num text-right">{euro(sg.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!!s.items?.length && (
          <table className="table-std mt-4">
            <thead>
              <tr>
                <th>Zubehör</th>
                <th className="text-right">Anzahl</th>
                <th className="text-right">Einzelpreis</th>
                <th className="text-right">Betrag</th>
              </tr>
            </thead>
            <tbody>
              {s.items.map((it, i) => (
                <tr key={i}>
                  <td>{it.name}</td>
                  <td className="num text-right">{it.quantity}</td>
                  <td className="num text-right">{euro(it.unit)}</td>
                  <td className="num text-right">{euro(free ? 0 : it.quantity * it.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <dl className="ml-auto mt-4 w-full max-w-xs space-y-1 px-3">
        <Sum label="Spielzeit" value={euro(s.time_cents)} />
        <Sum label="Zubehör" value={euro(s.items_cents)} />
        {s.discount_cents > 0 && <Sum label={`Bonus${s.bonus_minutes_redeemed ? ` (${s.bonus_minutes_redeemed} Freiminuten)` : ''}`} value={`−${euro(s.discount_cents)}`} />}
        <div className="flex justify-between gap-4 border-t border-white/20 pt-2 text-xl font-black">
          <dt>Gesamt</dt>
          <dd className="num">{euro(s.total_cents)}</dd>
        </div>
        <Sum label={`inkl. ${s.vat_percent.toLocaleString('de-AT')} % MwSt.`} value={euro(Math.round((s.total_cents * s.vat_percent) / (100 + s.vat_percent)))} />
        {!!(s.bonus_points_earned || s.bonus_points_redeemed) && <Sum label="Bonuspunkte" value={`+${s.bonus_points_earned ?? 0} / −${s.bonus_points_redeemed ?? 0}`} />}
      </dl>
    </Modal>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-slate-400">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

function Sum({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 text-sm text-slate-300">
      <dt>{label}</dt>
      <dd className="num">{value}</dd>
    </div>
  );
}

/** Who cancelled? Totals per person, then every cancellation */
function CancellationsModal({ title, rows, onClose }: { title: string; rows: Booking[]; onClose: () => void }) {
  const people = new Map<string, { count: number; free: number }>();
  for (const s of rows) {
    const name = s.cancelled_by_name ?? 'nicht erfasst';
    const p = people.get(name) ?? { count: 0, free: 0 };
    people.set(name, { count: p.count + 1, free: p.free + (s.total_cents === 0 ? 1 : 0) });
  }
  return (
    <Modal open onClose={onClose} title={title} size="xl" footer={<Button onClick={onClose}>Schließen</Button>}>
      <div className="mb-4 flex flex-wrap gap-3">
        {[...people].sort(([a, x], [b, y]) => y.count - x.count || a.localeCompare(b, 'de')).map(([name, p]) => (
          <div key={name} className="rounded-xl bg-white/5 px-4 py-2.5 ring-1 ring-white/10">
            <div className="font-bold">{name}</div>
            <div className="text-sm text-slate-400">
              {p.count} {p.count === 1 ? 'Storno' : 'Stornos'}, davon {p.free} kostenlos
            </div>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="table-std">
          <thead>
            <tr>
              <th>Storniert von</th>
              <th>Tarif</th>
              <th>Zeit</th>
              <th>Tisch-Nr</th>
              <th>Kunde</th>
              <th>Grund</th>
              <th className="text-right">Spielzeit</th>
              <th className="text-right">Verrechnet</th>
              <th>Beleg</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td className="font-semibold">{s.cancelled_by_name ?? 'nicht erfasst'}</td>
                <td>{s.category_name}</td>
                <td className="num whitespace-nowrap">
                  {fmtTime(s.started_at)}–{fmtTime(s.ended_at)}
                </td>
                <td>{tablesOf(s)}</td>
                <td>{customerOf(s) || '–'}</td>
                <td>
                  {s.cancel_reason}
                  {s.cancel_note && <div className="text-xs text-slate-400">{s.cancel_note}</div>}
                </td>
                <td className="whitespace-nowrap text-right">{s.billed_minutes} Min.</td>
                <td className="num text-right">{euro(s.total_cents)}</td>
                <td className="num">{s.receipt_no ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function Kpi({ label, value, sub, strong, onClick }: { label: string; value: string; sub?: string; strong?: boolean; onClick?: () => void }) {
  const content = (
    <>
      <div className={strong ? 'text-sm text-white/70' : 'text-sm text-slate-400'}>{label}</div>
      <div className="num text-2xl font-black">{value}</div>
      {sub && (
        <div className={clsx('flex items-center gap-1 text-sm', strong ? 'text-white/70' : onClick ? 'font-semibold text-gold-300' : 'text-slate-400')}>
          {sub}
          {onClick && <ChevronRight className="h-4 w-4" />}
        </div>
      )}
    </>
  );
  if (onClick) {
    return (
      <button type="button" aria-haspopup="dialog" onClick={onClick} className="card card-link p-4 text-left">
        {content}
      </button>
    );
  }
  return <div className={strong ? 'rounded-xl bg-gold-500/15 p-4 text-white ring-1 ring-gold-500/40' : 'card p-4'}>{content}</div>;
}

function Breakdown({ title, rows, showMinutes, countLabel = 'Buchungen' }: { title: string; rows: KeyRow[]; showMinutes?: boolean; countLabel?: string }) {
  return (
    <div className="card p-4">
      <h3 className="mb-2 font-bold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-400">–</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-white/5 last:border-0">
                <td className="py-1.5">{r.key}</td>
                <td className="py-1.5 text-slate-400">
                  {r.count} {countLabel}
                  {showMinutes && r.minutes !== undefined && ` · ${fmtDuration(r.minutes)}`}
                </td>
                <td className="num py-1.5 text-right font-semibold">{euro(r.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Same table on screen and in the printout; on screen (onOpen) a tariff with cancellations opens their details */
function MonitoredCancellations({ rows, className, right, onOpen }: {
  rows: DailyReport['monitoredCancellations'];
  className?: string;
  right: string;
  onOpen?: (tariff: string) => void;
}) {
  return (
    <table className={className}>
      <thead>
        <tr>
          <th>Tarif</th>
          <th className={right}>Stornos</th>
          <th className={right}>davon kostenlos</th>
          <th className={right}>Spielzeit</th>
          <th className={right}>Verrechnet</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={clsx(onOpen && '[&>td]:align-middle', onOpen && r.count > 0 && 'cursor-pointer') || undefined} onClick={onOpen && r.count > 0 ? () => onOpen(r.key) : undefined}>
            <td>
              {onOpen && r.count > 0 ? (
                // the click bubbles up to the row
                <button type="button" aria-haspopup="dialog" className="-my-2 flex min-h-[44px] items-center gap-1 font-semibold text-gold-300">
                  {r.key} <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                r.key
              )}
            </td>
            <td className={right}>
              <b>{r.count}</b>
            </td>
            <td className={right}>{r.free}</td>
            <td className={right}>{fmtDuration(r.minutes)}</td>
            <td className={`num ${right}`}>{euro(r.cents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A4 print layout */
function ReportDocument({ r }: { r: DailyReport }) {
  const cancelled = r.sessions.filter((s) => s.status === 'cancelled');
  return (
    <div>
      <table>
        <tbody>
          <tr>
            <td style={{ border: 'none', padding: 0 }}>
              <h1>Tagesabschluss {fmtWeekdayDate(r.date)}</h1>
              <div>
                {r.business.name} · {r.business.address} · UID {r.business.uid}
              </div>
            </td>
            <td className="r" style={{ border: 'none', padding: 0 }}>
              Erstellt: {fmtDateTime(r.createdAt)}
            </td>
          </tr>
        </tbody>
      </table>
      {r.running > 0 && <p className="b">Hinweis: {r.running} Tisch(e) waren beim Druck noch offen.</p>}
      <h2>Zusammenfassung</h2>
      <div className="grid">
        <div className="box">
          Einnahmen gesamt
          <div className="big num">{euro(r.totals.revenue)}</div>
          inkl. MwSt. {euro(r.totals.vat)}
        </div>
        <div className="box">
          {r.byMethod.map((m) => (
            <div key={m.key}>
              {paymentLabel[m.key] ?? m.key}: <b className="num">{euro(m.cents)}</b> ({m.count})
            </div>
          ))}
          {r.byMethod.length === 0 && 'Keine Zahlungen'}
        </div>
        <div className="box">
          Buchungen: <b>{r.totals.sessions}</b> · Stornos: <b>{r.totals.cancellations}</b>
          <br />
          Personen: {r.totals.persons} · Spielzeit: {fmtDuration(r.totals.minutes)}
          <br />
          Bonus: −{euro(r.totals.bonus_discount)} · Punkte +{r.totals.points_earned} / −{r.totals.points_redeemed}
        </div>
      </div>
      {r.monitoredCancellations.length > 0 && (
        <div className="box" style={{ marginTop: 10 }}>
          <b>Stornierungen nach Tarif</b> (überwachte Tarife)
          <MonitoredCancellations rows={r.monitoredCancellations} right="r" />
        </div>
      )}
      {cancelled.length > 0 && (
        <>
          <h2>Stornierungen im Detail</h2>
          <table>
            <thead>
              <tr>
                <th>Zeit</th>
                <th>Tisch</th>
                <th>Tarif</th>
                <th>Kunde</th>
                <th>Grund</th>
                <th>Storniert von</th>
                <th className="r">Spielzeit</th>
                <th className="r">Verrechnet</th>
                <th>Beleg</th>
              </tr>
            </thead>
            <tbody>
              {cancelled.map((s) => (
                <tr key={s.id}>
                  <td className="num">
                    {fmtTime(s.started_at)}–{fmtTime(s.ended_at)}
                  </td>
                  <td>{s.segments.map((sg) => `${sg.table} ${sg.type}`).join(' → ')}</td>
                  <td className="b">{s.category_name}</td>
                  <td>{s.member_name ?? s.customer_name ?? '–'}</td>
                  <td>
                    {s.cancel_reason}
                    {s.cancel_note && ` (${s.cancel_note})`}
                  </td>
                  <td className="b">{s.cancelled_by_name ?? 'nicht erfasst'}</td>
                  <td className="r">{s.billed_minutes} Min.</td>
                  <td className="r num">{euro(s.total_cents)}</td>
                  <td>{s.receipt_no ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <h2>Aufteilung</h2>
      <div className="grid">
        {[
          ['Tischtyp', r.byTableType],
          ['Kundenkategorie', r.byCategory],
          ['Zubehör', r.byItem],
        ].map(([title, rows]) => (
          <table key={title as string}>
            <thead>
              <tr>
                <th>{title as string}</th>
                <th className="r">Anz.</th>
                <th className="r">Betrag</th>
              </tr>
            </thead>
            <tbody>
              {(rows as KeyRow[]).map((x) => (
                <tr key={x.key}>
                  <td>{x.key}</td>
                  <td className="r">{x.count}</td>
                  <td className="r num">{euro(x.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      <h2>Einzelbuchungen</h2>
      <table>
        <thead>
          <tr>
            <th>Beleg</th>
            <th>Zeit</th>
            <th>Kunde / Tarif</th>
            <th>Pers.</th>
            <th className="r">Spielzeit</th>
            <th className="r">Zubehör</th>
            <th className="r">Bonus</th>
            <th className="r">Gesamt</th>
            <th>Zahlung</th>
            <th>Kassiert</th>
          </tr>
        </thead>
        <tbody>
          {r.sessions.map((s) => [
            <tr key={s.id}>
              <td className="b">{s.receipt_no ?? '–'}</td>
              <td className="num">
                {fmtTime(s.started_at)}–{fmtTime(s.ended_at)}
              </td>
              <td>
                {s.member_name ? `${s.member_name}${s.member_no ? ` (${s.member_no})` : ''}` : s.customer_name ?? '–'} / {s.category_name}
              </td>
              <td>{s.persons}</td>
              <td className="r num">{euro(s.time_cents)}</td>
              <td className="r num">{euro(s.items_cents)}</td>
              <td className="r num">{s.discount_cents ? `−${euro(s.discount_cents)}` : ''}</td>
              <td className="r num b">{euro(s.total_cents)}</td>
              <td>{s.status === 'cancelled' ? `STORNO: ${s.cancel_reason}${s.cancel_note ? ` (${s.cancel_note})` : ''}${s.cancelled_by_name ? `, von ${s.cancelled_by_name}` : ''}` : paymentLabel[s.payment_method ?? '']}</td>
              <td>{s.ended_by_name}</td>
            </tr>,
            <tr key={`${s.id}-d`} className="sub">
              <td />
              <td colSpan={9}>
                {s.segments.map((sg) => `Tisch ${sg.table} ${sg.type} ${fmtTime(sg.started_at)}–${fmtTime(sg.ended_at)} ${sg.minutes} Min. à ${euro(sg.rate)}/h = ${euro(sg.cost)}`).join(' | ')}
                {s.items?.length ? ` | ${s.items.map((i) => `${i.quantity}× ${i.name} à ${euro(i.unit)}`).join(', ')}` : ''}
                {s.bonus_points_earned ? ` | +${s.bonus_points_earned} Punkte` : ''}
                {s.bonus_points_redeemed ? ` | −${s.bonus_points_redeemed} Punkte` : ''}
              </td>
            </tr>,
          ])}
        </tbody>
      </table>
      <p style={{ marginTop: 30 }}>Kassiert / geprüft: ______________________________ &nbsp;&nbsp; Datum: ______________</p>
    </div>
  );
}
