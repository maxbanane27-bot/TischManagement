import { ReactNode, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, Minus, Table2 } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api, qs } from '../lib/api';
import { useConfig } from '../lib/hooks';
import { addDays, euro, fmtDuration, fmtHours, fmtPercent, isoDate } from '../lib/format';
import { Field, Loading, PageHeader, Tabs } from '../components/ui';

// Validated categorical palette (fixed order, never cycled) and sequential blue ramp
// Dark-surface steps of the validated categorical palette (checked against the card surface #2c3637)
const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
// Sequential blue for the dark surface: "nothing" recedes into the card, more = brighter
const SEQ = ['#364142', '#0e3d7e', '#0f4a96', '#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7'];
const AXIS = { fontSize: 12, fill: '#9ca3af' };
const GRID = '#3b4748';
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

type Metric = 'revenue' | 'minutes' | 'sessions';
const metricLabel: Record<Metric, string> = { revenue: 'Umsatz', minutes: 'Spielstunden', sessions: 'Buchungen' };
const fmtMetric = (m: Metric, v: number) => (m === 'revenue' ? euro(v) : m === 'minutes' ? fmtHours(v) : v.toLocaleString('de-AT'));
const axisMetric = (m: Metric) => (v: number) =>
  m === 'revenue' ? `${Math.round(v / 100).toLocaleString('de-AT')} €` : m === 'minutes' ? `${Math.round(v / 60)} h` : String(v);

interface Kpis {
  sessions: number;
  cancellations: number;
  revenue: number;
  minutes: number;
  persons: number;
  avg_minutes: number;
  members: number;
  utilization: number | null;
}

interface Stats {
  granularity: 'day' | 'month' | 'year';
  current: Kpis;
  previous: Kpis & { from: string; to: string };
  series: { bucket: string; revenue: number; minutes: number; sessions: number }[];
  perTable: { tableId: number; number: number; typeName: string; minutes: number; sessions: number; revenue: number; utilization: number | null }[];
  perCategory: { name: string; sessions: number; revenue: number; minutes: number }[];
  perClub: { id: number; name: string; sessions: number; members: number; revenue: number; minutes: number }[];
  topMembers: { id: number; name: string; club_name: string | null; sessions: number; revenue: number; minutes: number; points: number }[];
  perItem: { name: string; quantity: number; revenue: number }[];
  heatmap: { weekday: number; hour: number; minutes: number }[];
  cancelReasons: { name: string; count: number }[];
}

function presetRange(p: string): [string, string] {
  const today = isoDate();
  const y = Number(today.slice(0, 4));
  const m = today.slice(0, 7);
  switch (p) {
    case '7': return [addDays(today, -6), today];
    case '30': return [addDays(today, -29), today];
    case 'month': return [`${m}-01`, today];
    case 'year': return [`${y}-01-01`, today];
    case 'lastyear': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    default: return [addDays(today, -29), today];
  }
}

export function StatsPage() {
  const { data: config } = useConfig();
  const [preset, setPreset] = useState('30');
  const [[from, to], setRange] = useState(presetRange('30'));
  const [roomId, setRoomId] = useState<number | ''>('');
  const [tableTypeId, setTableTypeId] = useState<number | ''>('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [clubId, setClubId] = useState<number | ''>('');
  const [metric, setMetric] = useState<Metric>('revenue');
  const [tableMetric, setTableMetric] = useState<'utilization' | Metric>('utilization');

  const filter = { roomId: roomId || undefined, tableTypeId: tableTypeId || undefined, categoryId: categoryId || undefined, clubId: clubId || undefined };
  const { data, isFetching } = useQuery({
    queryKey: ['stats', from, to, filter],
    queryFn: () => api.get<Stats>(`/api/stats${qs({ from, to, ...filter })}`),
    placeholderData: (prev) => prev,
  });
  const { data: years } = useQuery({
    queryKey: ['stats', 'years', filter],
    queryFn: () => api.get<{ year: number; month: number; revenue: number; minutes: number; sessions: number }[]>(`/api/stats/years${qs(filter)}`),
  });

  const typeColor = useMemo(() => {
    // Colour follows the cloth on the floor plan: pool blue, snooker green. A second type of the
    // same kind gets the next unused palette colour so the legend stays unambiguous.
    const KIND_COLOR = { pool: SERIES[0], snooker: '#2a9a52' } as const; // snooker = cloth green of TableGraphic
    const map: Record<string, string> = {};
    const used = new Set<string>();
    const types = config?.tableTypes ?? [];
    for (const t of types) {
      if (!used.has(KIND_COLOR[t.kind])) {
        map[t.name] = KIND_COLOR[t.kind];
        used.add(KIND_COLOR[t.kind]);
      }
    }
    for (const t of types) {
      if (map[t.name]) continue;
      const c = SERIES.find((s) => !used.has(s)) ?? SERIES[0];
      map[t.name] = c;
      used.add(c);
    }
    return map;
  }, [config]);

  if (!config) return <Loading />;

  const selectCls = 'input py-2';
  return (
    <>
      <PageHeader title="Statistik">Auswertungen über Tische, Kunden, Clubs und Zeiträume – inklusive Vorperiodenvergleich.</PageHeader>

      {/* filter row */}
      <div className="card mb-5 flex flex-wrap items-end gap-3 p-4">
        <Field label="Zeitraum" className="w-44">
          <select
            className={selectCls}
            value={preset}
            onChange={(e) => {
              setPreset(e.target.value);
              if (e.target.value !== 'custom') setRange(presetRange(e.target.value));
            }}
          >
            <option value="7">Letzte 7 Tage</option>
            <option value="30">Letzte 30 Tage</option>
            <option value="month">Dieser Monat</option>
            <option value="year">Dieses Jahr</option>
            <option value="lastyear">Letztes Jahr</option>
            <option value="custom">Benutzerdefiniert</option>
          </select>
        </Field>
        <Field label="Von" className="w-40">
          <input type="date" className={selectCls} value={from} onChange={(e) => { setPreset('custom'); setRange([e.target.value, to]); }} />
        </Field>
        <Field label="Bis" className="w-40">
          <input type="date" className={selectCls} value={to} onChange={(e) => { setPreset('custom'); setRange([from, e.target.value]); }} />
        </Field>
        <FilterSelect label="Raum" value={roomId} onChange={setRoomId} options={config.rooms.map((r) => [r.id, r.name])} />
        <FilterSelect label="Tischtyp" value={tableTypeId} onChange={setTableTypeId} options={config.tableTypes.map((r) => [r.id, r.name])} />
        <FilterSelect label="Kundenkategorie" value={categoryId} onChange={setCategoryId} options={config.categories.map((r) => [r.id, r.name])} />
        <FilterSelect label="Club" value={clubId} onChange={setClubId} options={config.clubs.map((r) => [r.id, r.name])} />
        {isFetching && <span className="pb-3 text-sm text-slate-500">lädt …</span>}
      </div>

      {!data ? (
        <Loading />
      ) : (
        <div className="space-y-5">
          {/* KPI tiles */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <KpiTile label="Umsatz" value={euro(data.current.revenue)} cur={data.current.revenue} prev={data.previous.revenue} />
            <KpiTile label="Spielzeit" value={fmtHours(data.current.minutes)} cur={data.current.minutes} prev={data.previous.minutes} />
            <KpiTile label="Buchungen" value={String(data.current.sessions)} cur={data.current.sessions} prev={data.previous.sessions} />
            <KpiTile label="Auslastung" value={fmtPercent(data.current.utilization)} cur={data.current.utilization ?? 0} prev={data.previous.utilization ?? 0} />
            <KpiTile label="Ø Spieldauer" value={fmtDuration(data.current.avg_minutes)} cur={data.current.avg_minutes} prev={data.previous.avg_minutes} />
            <KpiTile label="Gäste" value={String(data.current.persons)} cur={data.current.persons} prev={data.previous.persons} />
          </div>
          <p className="-mt-2 text-xs text-slate-400">
            Vergleich mit {data.previous.from.split('-').reverse().join('.')} – {data.previous.to.split('-').reverse().join('.')} · Stornos: {data.current.cancellations} · Mitglieder: {data.current.members}
          </p>

          {/* time series */}
          <ChartCard
            title={`${metricLabel[metric]} pro ${data.granularity === 'day' ? 'Tag' : data.granularity === 'month' ? 'Monat' : 'Jahr'}`}
            controls={<Tabs value={metric} onChange={setMetric} tabs={(Object.keys(metricLabel) as Metric[]).map((m) => ({ value: m, label: metricLabel[m] }))} />}
            table={
              <SimpleTable
                head={['Zeitraum', 'Umsatz', 'Spielzeit', 'Buchungen']}
                rows={data.series.map((s) => [bucketLabel(s.bucket, data.granularity), euro(s.revenue), fmtHours(s.minutes), s.sessions])}
              />
            }
          >
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={data.series} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barCategoryGap={2}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} tickFormatter={(b) => bucketLabel(b, data.granularity, true)} minTickGap={12} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={axisMetric(metric)} width={70} />
                <Tooltip cursor={{ fill: 'rgba(255,255,255,.06)' }} content={<ChartTip format={(v: number) => fmtMetric(metric, v)} labelFormat={(b: string) => bucketLabel(b, data.granularity)} />} />
                <Bar dataKey={metric} name={metricLabel[metric]} fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          {/* year comparison */}
          {years && <YearComparison rows={years} metric={metric} />}

          {/* per table */}
          <ChartCard
            title="Nach Tisch"
            controls={
              <Tabs
                value={tableMetric}
                onChange={setTableMetric}
                tabs={[{ value: 'utilization' as const, label: 'Auslastung' }, ...(Object.keys(metricLabel) as Metric[]).map((m) => ({ value: m, label: metricLabel[m] }))]}
              />
            }
            legend={Object.entries(typeColor).map(([name, color]) => ({ name, color }))}
            table={
              <SimpleTable
                head={['Tisch', 'Typ', 'Auslastung', 'Spielzeit', 'Buchungen', 'Umsatz (Spielzeit)']}
                rows={data.perTable.map((t) => [t.number, t.typeName, fmtPercent(t.utilization), fmtHours(t.minutes), t.sessions, euro(t.revenue)])}
              />
            }
          >
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={data.perTable.map((t) => ({ ...t, label: String(t.number), value: tableMetric === 'utilization' ? t.utilization ?? 0 : t[tableMetric] }))} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barCategoryGap={2}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} interval={0} />
                <YAxis
                  tick={AXIS}
                  tickLine={false}
                  axisLine={false}
                  width={70}
                  tickFormatter={tableMetric === 'utilization' ? (v) => `${v} %` : axisMetric(tableMetric)}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,.06)' }}
                  content={<ChartTip format={(v: number) => (tableMetric === 'utilization' ? fmtPercent(v) : fmtMetric(tableMetric, v))} labelFormat={(l: string) => `Tisch ${l}`} />}
                />
                <Bar dataKey="value" name={tableMetric === 'utilization' ? 'Auslastung' : metricLabel[tableMetric]} radius={[4, 4, 0, 0]} maxBarSize={40}>
                  {data.perTable.map((t) => (
                    <Cell key={t.tableId} fill={typeColor[t.typeName] ?? SERIES[0]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <p className="mt-1 text-xs text-slate-400">Auslastung = gespielte Minuten im Verhältnis zu den Öffnungsstunden des Zeitraums.</p>
          </ChartCard>

          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Belegung nach Wochentag und Uhrzeit" table={<HeatmapTable data={data.heatmap} />}>
              <Heatmap data={data.heatmap} />
            </ChartCard>
            <ChartCard
              title="Nach Kundenkategorie"
              table={<SimpleTable head={['Kategorie', 'Buchungen', 'Spielzeit', 'Umsatz']} rows={data.perCategory.map((c) => [c.name, c.sessions, fmtHours(c.minutes), euro(c.revenue)])} />}
            >
              <HBars rows={data.perCategory.map((c) => ({ label: c.name, value: c.revenue, sub: `${c.sessions} Buchungen · ${fmtHours(c.minutes)}` }))} format={euro} />
            </ChartCard>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Clubs" table={<SimpleTable head={['Club', 'Mitglieder', 'Buchungen', 'Spielzeit', 'Umsatz']} rows={data.perClub.map((c) => [c.name, c.members, c.sessions, fmtHours(c.minutes), euro(c.revenue)])} />}>
              {data.perClub.length === 0 ? <NoData /> : <HBars rows={data.perClub.map((c) => ({ label: c.name, value: c.minutes, sub: `${c.members} Mitgl. · ${euro(c.revenue)}` }))} format={fmtHours} />}
            </ChartCard>
            <ChartCard title="Top-Mitglieder (Spielzeit)" table={<SimpleTable head={['Mitglied', 'Club', 'Besuche', 'Spielzeit', 'Umsatz', 'Punkte']} rows={data.topMembers.map((m) => [m.name, m.club_name ?? '–', m.sessions, fmtHours(m.minutes), euro(m.revenue), m.points])} />}>
              {data.topMembers.length === 0 ? <NoData /> : <HBars rows={data.topMembers.slice(0, 10).map((m) => ({ label: m.name, value: m.minutes, sub: `${m.club_name ?? ''} ${m.sessions} Besuche` }))} format={fmtHours} />}
            </ChartCard>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Zubehör" table={<SimpleTable head={['Artikel', 'Menge', 'Umsatz']} rows={data.perItem.map((i) => [i.name, i.quantity, euro(i.revenue)])} />}>
              {data.perItem.length === 0 ? <NoData /> : <HBars rows={data.perItem.map((i) => ({ label: i.name, value: i.quantity, sub: euro(i.revenue) }))} format={(v) => `${v} Stk.`} />}
            </ChartCard>
            <ChartCard title="Stornogründe" table={<SimpleTable head={['Grund', 'Anzahl']} rows={data.cancelReasons.map((c) => [c.name, c.count])} />}>
              {data.cancelReasons.length === 0 ? <NoData /> : <HBars rows={data.cancelReasons.map((c) => ({ label: c.name, value: c.count }))} format={(v) => String(v)} />}
            </ChartCard>
          </div>
        </div>
      )}
    </>
  );
}

function bucketLabel(b: string, g: Stats['granularity'], short = false) {
  if (g === 'day') {
    const [y, m, d] = b.split('-');
    return short ? `${d}.${m}.` : `${d}.${m}.${y}`;
  }
  if (g === 'month') {
    const [y, m] = b.split('-');
    return short ? `${MONTHS[Number(m) - 1]} ${y.slice(2)}` : `${MONTHS[Number(m) - 1]} ${y}`;
  }
  return b;
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: number | ''; onChange: (v: number | '') => void; options: [number, string][] }) {
  return (
    <Field label={label} className="w-44">
      <select className="input py-2" value={value} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')}>
        <option value="">Alle</option>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </Field>
  );
}

function KpiTile({ label, value, cur, prev }: { label: string; value: string; cur: number; prev: number }) {
  const delta = prev > 0 ? ((cur - prev) / prev) * 100 : null;
  const Icon = delta === null || Math.abs(delta) < 0.5 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="card p-4">
      <div className="text-sm font-medium text-slate-400">{label}</div>
      <div className="num mt-1 text-2xl font-black text-white">{value}</div>
      <div className={clsx('mt-1 flex items-center gap-1 text-sm font-semibold', delta === null ? 'text-slate-500' : delta >= 0 ? 'text-emerald-300' : 'text-red-300')}>
        <Icon className="h-4 w-4" aria-hidden="true" />
        {delta === null ? 'keine Vorperiode' : `${delta >= 0 ? '+' : ''}${delta.toLocaleString('de-AT', { maximumFractionDigits: 1 })} % ggü. Vorperiode`}
      </div>
    </div>
  );
}

function ChartCard({
  title, controls, children, table, legend,
}: { title: string; controls?: ReactNode; children: ReactNode; table?: ReactNode; legend?: { name: string; color: string }[] }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-lg font-bold text-white">{title}</h2>
        {legend && (
          <div className="flex gap-3 text-sm text-slate-300">
            {legend.map((l) => (
              <span key={l.name} className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm" style={{ background: l.color }} />
                {l.name}
              </span>
            ))}
          </div>
        )}
        {controls}
        {table && (
          <button
            onClick={() => setShowTable((v) => !v)}
            className={clsx('flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-sm font-semibold', showTable ? 'bg-gold-500/15 text-gold-300 ring-1 ring-inset ring-gold-500/40' : 'text-slate-300 hover:bg-white/10 hover:text-white')}
            aria-pressed={showTable}
          >
            <Table2 className="h-4 w-4" /> Tabelle
          </button>
        )}
      </div>
      {showTable ? <div className="max-h-[420px] overflow-auto">{table}</div> : children}
    </section>
  );
}

function ChartTip({ active, payload, label, format, labelFormat }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-white/10 bg-brand-800 px-3 py-2 text-sm shadow-lg">
      <div className="mb-1 font-semibold text-white">{labelFormat ? labelFormat(label) : label}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center gap-2 text-slate-200">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color ?? p.payload?.fill }} />
          {p.name}: <b className="num text-white">{format(p.value)}</b>
        </div>
      ))}
    </div>
  );
}

function YearComparison({ rows, metric }: { rows: { year: number; month: number; revenue: number; minutes: number; sessions: number }[]; metric: Metric }) {
  const allYears = [...new Set(rows.map((r) => r.year))].sort();
  const years = allYears.slice(-SERIES.length);
  // colour follows the year (fixed slot by position from the first year shown), never rank
  const data = MONTHS.map((name, i) => {
    const row: Record<string, number | string> = { name };
    for (const y of years) {
      const r = rows.find((x) => x.year === y && x.month === i + 1);
      if (r) row[String(y)] = r[metric];
    }
    return row;
  });
  return (
    <ChartCard
      title={`Jahresvergleich: ${metricLabel[metric]} pro Monat`}
      legend={years.length > 1 ? years.map((y, i) => ({ name: String(y), color: SERIES[i] })) : undefined}
      table={
        <SimpleTable
          head={['Monat', ...years.map(String)]}
          rows={data.map((d) => [d.name as string, ...years.map((y) => (d[String(y)] !== undefined ? fmtMetric(metric, d[String(y)] as number) : '–'))])}
        />
      }
    >
      {years.length === 0 ? (
        <NoData />
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={data} margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={axisMetric(metric)} width={70} />
            <Tooltip content={<ChartTip format={(v: number) => fmtMetric(metric, v)} />} cursor={{ stroke: '#94a3b8', strokeWidth: 1 }} />
            {years.length === 1 && <Legend />}
            {years.map((y, i) => (
              <Line key={y} type="monotone" dataKey={String(y)} name={String(y)} stroke={SERIES[i]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: '#2c3637' }} activeDot={{ r: 6 }} connectNulls={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}

/** Horizontal bars with direct labels (single series) */
function HBars({ rows, format }: { rows: { label: string; value: number; sub?: string }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${format(r.value)}${r.sub ? ` · ${r.sub}` : ''}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium text-slate-100">
              {r.label} {r.sub && <span className="font-normal text-slate-400">· {r.sub}</span>}
            </span>
            <span className="num shrink-0 font-semibold text-white">{format(r.value)}</span>
          </div>
          <div className="h-2.5 rounded-full bg-white/10">
            <div className="h-2.5 rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: SERIES[0] }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Heatmap({ data }: { data: Stats['heatmap'] }) {
  const max = Math.max(1, ...data.map((d) => d.minutes));
  const hours = Array.from({ length: 24 }, (_, i) => (i + 10) % 24); // 10:00 .. 09:00
  const val = (wd: number, h: number) => data.find((d) => d.weekday === wd && d.hour === h)?.minutes ?? 0;
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[560px] gap-[2px]" style={{ gridTemplateColumns: `32px repeat(${hours.length}, minmax(0, 1fr))` }}>
          <span />
          {hours.map((h) => (
            <span key={h} className="text-center text-[11px] text-slate-400">
              {h % 2 === 0 ? h : ''}
            </span>
          ))}
          {WEEKDAYS.map((wd, i) => (
            <Row key={wd} label={wd}>
              {hours.map((h) => {
                const v = val(i + 1, h);
                const step = v === 0 ? 0 : Math.min(SEQ.length - 1, 1 + Math.floor((v / max) * (SEQ.length - 1)));
                const text = `${wd} ${h}:00–${(h + 1) % 24}:00 · ${fmtHours(v)} gespielt`;
                return (
                  <span
                    key={h}
                    className="h-7 rounded-[3px] ring-white/60 hover:ring-2"
                    style={{ background: SEQ[step] }}
                    title={text}
                    onMouseEnter={() => setHover(text)}
                    onMouseLeave={() => setHover(null)}
                  />
                );
              })}
            </Row>
          ))}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-400">
        <span className="min-h-[1rem] font-medium text-slate-200">{hover ?? 'Feld antippen oder überfahren für Details'}</span>
        <span className="flex items-center gap-1">
          wenig
          {SEQ.slice(1).map((c) => (
            <span key={c} className="h-3 w-4 rounded-sm" style={{ background: c }} />
          ))}
          viel
        </span>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className="flex items-center text-xs font-semibold text-slate-300">{label}</span>
      {children}
    </>
  );
}

function HeatmapTable({ data }: { data: Stats['heatmap'] }) {
  const rows = [...data].filter((d) => d.minutes > 0).sort((a, b) => a.weekday - b.weekday || a.hour - b.hour);
  return <SimpleTable head={['Wochentag', 'Stunde', 'Spielzeit']} rows={rows.map((d) => [WEEKDAYS[d.weekday - 1], `${d.hour}:00`, fmtHours(d.minutes)])} />;
}

function SimpleTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="table-std">
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h} className={i > 0 ? 'text-right' : undefined}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={head.length} className="py-4 text-center text-slate-400">
              Keine Daten
            </td>
          </tr>
        )}
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j} className={j > 0 ? 'num text-right' : undefined}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function NoData() {
  return <p className="py-8 text-center text-sm text-slate-400">Keine Daten im gewählten Zeitraum.</p>;
}
