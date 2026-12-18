import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { api } from '../lib/api';
import { useConfig } from '../lib/hooks';
import { addDays, businessToday, euro, fmtDateTime, fmtDuration, fmtTime, fmtWeekdayDate, paymentLabel } from '../lib/format';
import { printElement, reportCss } from '../lib/print';
import { Badge, Button, Loading, PageHeader } from '../components/ui';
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
    total_cents: number;
    payment_method: string | null;
    customer_name: string | null;
    category_name: string;
    cancel_reason: string | null;
    cancel_note: string | null;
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

export function DailyReportPage() {
  const { data: config } = useConfig();
  const [date, setDate] = useState<string | null>(null);
  const day = date ?? (config ? businessToday(config.settings.billing.dayChangeHour) : null);
  const { data } = useQuery({ queryKey: ['daily', day], queryFn: () => api.get<DailyReport>(`/api/reports/daily?date=${day}`), enabled: !!day });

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
            <Kpi label="Stornos" value={String(data.totals.cancellations)} />
            <Kpi label="Bonus" value={`−${euro(data.totals.bonus_discount)}`} sub={`+${data.totals.points_earned} / −${data.totals.points_redeemed} Punkte`} />
          </div>
          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Breakdown title="Nach Tischtyp (Spielzeit)" rows={data.byTableType} showMinutes />
            <Breakdown title="Nach Kundenkategorie" rows={data.byCategory} showMinutes />
            <Breakdown title="Zubehör" rows={data.byItem} countLabel="Stk." />
          </div>
          {/* own scroll area: once scrolled into view it fills the screen, and the column headers stay visible */}
          <div className="card overflow-auto" style={{ maxHeight: 'max(24rem, calc(100dvh - 8rem))' }}>
            <table className="table-std table-sticky">
              <thead>
                <tr>
                  <th>Beleg</th>
                  <th>Zeit</th>
                  <th>Tische</th>
                  <th>Kunde</th>
                  <th>Pers.</th>
                  <th>Min.</th>
                  <th className="text-right">Spielzeit</th>
                  <th className="text-right">Zubehör</th>
                  <th className="text-right">Bonus</th>
                  <th className="text-right">Gesamt</th>
                  <th>Zahlung</th>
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
                {data.sessions.map((s) => (
                  <tr key={s.id} className={s.status === 'cancelled' ? 'bg-red-500/10' : undefined}>
                    <td className="num font-semibold">{s.receipt_no ?? '–'}</td>
                    <td className="num whitespace-nowrap">
                      {fmtTime(s.started_at)}–{fmtTime(s.ended_at)}
                    </td>
                    <td>{s.segments.map((sg) => sg.table).join(' → ')}</td>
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
                        <Badge color="red" className="whitespace-nowrap">Storno: {s.cancel_reason}</Badge>
                      ) : (
                        paymentLabel[s.payment_method ?? '']
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function Kpi({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div className={strong ? 'rounded-xl bg-gold-500/15 p-4 text-white ring-1 ring-gold-500/40' : 'card p-4'}>
      <div className={strong ? 'text-sm text-white/70' : 'text-sm text-slate-400'}>{label}</div>
      <div className="num text-2xl font-black">{value}</div>
      {sub && <div className={strong ? 'text-sm text-white/70' : 'text-sm text-slate-400'}>{sub}</div>}
    </div>
  );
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

/** A4 print layout */
function ReportDocument({ r }: { r: DailyReport }) {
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
              <td>{s.status === 'cancelled' ? `STORNO: ${s.cancel_reason}${s.cancel_note ? ` (${s.cancel_note})` : ''}` : paymentLabel[s.payment_method ?? '']}</td>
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
