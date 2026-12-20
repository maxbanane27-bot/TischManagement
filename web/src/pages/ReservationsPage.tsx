import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, ChevronLeft, ChevronRight, Mail, Phone, Repeat, Search, Users, X } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useConfig, useNow } from '../lib/hooks';
import { addDays, fmtDate, fmtDateTime, fmtTime, fmtWeekdayDate, isEmail, isoDate, TZ } from '../lib/format';
import type { Member, Reservation, ReservationKind, SeriesResult } from '../lib/types';
import { Badge, Button, Field, Loading, Modal, PageHeader, Stepper, useErrorToast, useToast } from '../components/ui';
import { MemberPicker } from '../components/MemberPicker';
import { bookables, isPlace, KindFilter, kindInfo, KindPicker, KINDS, NewReservationTile, type KindFilterValue } from '../components/ReservationKinds';

const START_HOUR = 10;
const HOURS = 17; // 10:00 - 03:00

const statusInfo: Record<Reservation['status'], { label: string; color: 'violet' | 'green' | 'red' | 'slate' }> = {
  booked: { label: 'Reserviert', color: 'violet' },
  checked_in: { label: 'Eingecheckt', color: 'green' },
  cancelled: { label: 'Storniert', color: 'red' },
  no_show: { label: 'Nicht erschienen', color: 'slate' },
};

/** "Storniert von Anna, 20.12.2026 18:30" */
function CancelledBy({ r }: { r: Partial<Reservation> }) {
  if (r.status !== 'cancelled' || !r.cancelled_at) return null;
  return (
    <span className="whitespace-nowrap text-xs text-slate-400">
      {r.cancelled_by_name ? `von ${r.cancelled_by_name}, ` : ''}
      {fmtDateTime(r.cancelled_at)}
    </span>
  );
}

/** "Jeden Montag", "Jeden 2. Montag" */
function everyLabel(weeks: number, day: string | Date) {
  const weekday = new Date(day).toLocaleDateString('de-AT', { weekday: 'long', timeZone: TZ });
  return `Jeden ${weeks > 1 ? `${weeks}. ` : ''}${weekday}`;
}

function SeriesIcon({ r }: { r: Reservation }) {
  if (!r.series_id) return null;
  return <Repeat className="ml-1.5 inline h-3.5 w-3.5 shrink-0 opacity-80" aria-label="Serientermin" />;
}

export function ReservationsPage() {
  const { data: config } = useConfig();
  const [date, setDate] = useState(isoDate());
  const [filter, setFilter] = useState<KindFilterValue>('all');
  const [dialog, setDialog] = useState<null | DialogInit>(null);
  const now = useNow(60_000);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  const { data: found, isFetching: searching } = useQuery({
    queryKey: ['reservations', 'search', term],
    queryFn: () => api.get<Reservation[]>(`/api/reservations/search${qs({ q: term })}`),
    enabled: term.length > 0,
  });

  const dayStart = new Date(`${date}T${String(START_HOUR).padStart(2, '0')}:00:00`);
  const dayEnd = new Date(dayStart.getTime() + HOURS * 3600_000);
  const { data: list } = useQuery({
    queryKey: ['reservations', date],
    queryFn: () => api.get<Reservation[]>(`/api/reservations${qs({ from: dayStart.toISOString(), to: dayEnd.toISOString(), includeCancelled: true })}`),
  });

  // calendar rows: the tables of each room, then the places that are only reserved (dart, tables to sit at)
  const groups = useMemo(() => {
    if (!config) return [];
    const rows = (kind: ReservationKind) =>
      bookables(config, kind)
        .filter((b) => b.active)
        .map((b) => ({ ...b, kind, target: isPlace(kind) ? { place_id: b.id } : { table_id: b.id } }));
    const tables = [...rows('pool'), ...rows('snooker')].sort((a, b) => a.number - b.number);
    return [
      ...config.rooms.filter((r) => r.active).map((r) => ({ key: `r${r.id}`, title: r.name, rows: tables.filter((t) => t.roomId === r.id) })),
      ...KINDS.filter((k) => isPlace(k.kind)).map((k) => ({ key: k.kind, title: k.plural, rows: rows(k.kind) })),
    ]
      .map((g) => ({ ...g, rows: g.rows.filter((r) => filter === 'all' || r.kind === filter) }))
      .filter((g) => g.rows.length > 0);
  }, [config, filter]);

  if (!config) return <Loading />;
  const pct = (d: string | Date) => Math.min(100, Math.max(0, ((new Date(d).getTime() - dayStart.getTime()) / (HOURS * 3600_000)) * 100));
  const nowPct = now >= dayStart.getTime() && now <= dayEnd.getTime() ? pct(new Date(now)) : null;
  const shown = (list ?? []).filter((r) => filter === 'all' || r.kind === filter);
  const active = shown.filter((r) => r.status === 'booked' || r.status === 'checked_in');

  return (
    <>
      <PageHeader title="Reservierungen">Tippen Sie in eine Zeile, um eine Reservierung zu dieser Uhrzeit anzulegen.</PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button onClick={() => setDate(addDays(date, -1))} aria-label="Vorheriger Tag">
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <input type="date" className="input w-auto" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <Button onClick={() => setDate(addDays(date, 1))} aria-label="Nächster Tag">
          <ChevronRight className="h-5 w-5" />
        </Button>
        <Button variant="ghost" onClick={() => setDate(isoDate())}>
          Heute
        </Button>
        <span className="ml-2 text-lg font-semibold text-slate-200">{fmtWeekdayDate(date)}</span>
        <div className="relative ml-auto w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-10 pr-11"
            placeholder="Name oder Telefon suchen …"
            aria-label="Reservierungen nach Name suchen"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
          />
          {search && (
            <button
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
              onClick={() => setSearch('')}
              aria-label="Suche löschen"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      <div className="mb-4">
        <KindFilter value={filter} onChange={setFilter} available={(k) => bookables(config, k).some((b) => b.active)}>
          <NewReservationTile onClick={() => setDialog({ date, ...(filter !== 'all' && { kind: filter }) })} />
        </KindFilter>
      </div>

      {term && (
        <section className="card mb-4 overflow-x-auto" aria-label="Suchergebnisse">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
            <h2 className="font-bold">
              Künftige Reservierungen für „{term}“
              {found && <span className="ml-2 font-normal text-slate-400">({found.length})</span>}
            </h2>
            <Button size="sm" variant="ghost" icon={<X className="h-4 w-4" />} onClick={() => setSearch('')}>
              Schließen
            </Button>
          </div>
          {!found ? (
            searching && <Loading />
          ) : found.length === 0 ? (
            <p className="px-4 py-6 text-center text-slate-400">Keine künftigen Reservierungen gefunden.</p>
          ) : (
            <table className="table-std">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Zeit</th>
                  <th>Tisch</th>
                  <th>Name</th>
                  <th>Personen</th>
                  <th>Kontakt</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {found.map((r) => (
                  <tr
                    key={r.id}
                    className="cursor-pointer"
                    title="Reservierung öffnen"
                    onClick={() => {
                      const day = isoDate(new Date(r.starts_at));
                      setDate(day);
                      if (filter !== r.kind) setFilter('all'); // the opened one must be visible behind the dialog
                      setDialog({ ...r, date: day });
                    }}
                  >
                    <td className="num whitespace-nowrap font-semibold">
                      {new Date(r.starts_at).toLocaleDateString('de-AT', { weekday: 'short', timeZone: TZ })} {fmtDate(r.starts_at)}
                    </td>
                    <td className="num whitespace-nowrap">
                      {fmtTime(r.starts_at)}–{fmtTime(r.ends_at)}
                    </td>
                    <td>
                      {r.table_number} <span className="text-slate-400">({r.type_name})</span>
                    </td>
                    <td className="font-medium">
                      {r.customer_name}
                      <SeriesIcon r={r} />
                      {r.member_name && r.member_name !== r.customer_name && <span className="ml-1 text-slate-400">· {r.member_name}</span>}
                    </td>
                    <td>{r.persons}</td>
                    <td>
                      {r.phone}
                      {r.email && <div className="text-xs text-slate-400">{r.email}</div>}
                    </td>
                    <td>
                      <Badge color={statusInfo[r.status].color}>{statusInfo[r.status].label}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {/* Own scroll area limited to the screen height, so the hour row (and the current room label) stay visible */}
      <div className="card overflow-auto" style={{ maxHeight: 'max(24rem, calc(100dvh - 23rem))' }}>
        <div className="min-w-[900px]">
          <div className="sticky top-0 z-30 flex h-8 items-center border-b border-white/10 bg-[#343e3f] text-xs font-semibold text-slate-400 shadow-md shadow-black/25">
            <div className="w-28 shrink-0 px-3">Tisch</div>
            <div className="relative flex-1">
              {Array.from({ length: HOURS }, (_, i) => (
                <span key={i} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${(i / HOURS) * 100}%` }}>
                  {String((START_HOUR + i) % 24).padStart(2, '0')}
                </span>
              ))}
            </div>
          </div>
          {groups.map((g) => (
            <div key={g.key}>
              <div className="sticky top-8 z-[25] bg-[#414a4b] px-3 py-1 text-sm font-bold text-brand-200">{g.title}</div>
              {g.rows.map((t) => (
                <div key={t.id} className="flex border-b border-white/5">
                  <div className="flex w-28 shrink-0 items-center gap-2 px-3 py-1">
                    <span className="num text-lg font-black">{t.number}</span>
                    <span className={clsx('text-xs font-semibold', kindInfo(t.kind).text)}>{t.typeName}</span>
                  </div>
                  <div
                    className="relative h-12 flex-1 cursor-pointer hover:bg-white/5"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const minutes = Math.floor((((e.clientX - rect.left) / rect.width) * HOURS * 60) / 30) * 30;
                      const start = new Date(dayStart.getTime() + minutes * 60_000);
                      setDialog({ date: isoDate(start), time: fmtTime(start), ...t.target });
                    }}
                  >
                    {Array.from({ length: HOURS }, (_, i) => (
                      <span key={i} className="absolute inset-y-0 border-l border-white/5" style={{ left: `${(i / HOURS) * 100}%` }} />
                    ))}
                    {nowPct !== null && <span className="absolute inset-y-0 z-10 w-0.5 bg-red-500" style={{ left: `${nowPct}%` }} />}
                    {active
                      .filter((r) => (isPlace(t.kind) ? r.place_id : r.table_id) === t.id)
                      .map((r) => (
                        <button
                          key={r.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDialog({ ...r, date: isoDate(new Date(r.starts_at)) });
                          }}
                          className={clsx(
                            'absolute inset-y-1 z-20 overflow-hidden rounded-md px-2 text-left text-xs font-semibold text-white shadow transition hover:brightness-110',
                            r.status === 'checked_in' && 'ring-2 ring-inset ring-white/75',
                          )}
                          // colour = what is reserved (tables in the cloth colours of the floor plan); checked in = white frame + tick
                          style={{
                            left: `${pct(r.starts_at)}%`,
                            width: `${Math.max(2, pct(r.ends_at) - pct(r.starts_at))}%`,
                            background: `linear-gradient(180deg, ${kindInfo(t.kind).color.join(', ')})`,
                          }}
                          title={`${r.customer_name} ${fmtTime(r.starts_at)}–${fmtTime(r.ends_at)} · ${statusInfo[r.status].label}`}
                        >
                          <div className="flex items-center gap-1 truncate">
                            {r.status === 'checked_in' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-label="Eingecheckt" />}
                            <span className="truncate">{r.customer_name}</span>
                            <SeriesIcon r={r} />
                          </div>
                          <div className="truncate font-normal opacity-90">
                            {fmtTime(r.starts_at)}–{fmtTime(r.ends_at)} · {r.persons} P.
                          </div>
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-sm text-slate-400" aria-label="Legende">
        {KINDS.map((k) => (
          <span key={k.kind} className="flex items-center gap-1.5">
            <span className="h-3 w-5 rounded-sm" style={{ background: `linear-gradient(180deg, ${k.color.join(', ')})` }} />
            {k.label}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4 text-white" /> mit weißem Rahmen = eingecheckt
        </span>
      </div>

      <h2 className="mb-2 mt-6 text-lg font-bold">Liste</h2>
      <div className="card overflow-x-auto">
        <table className="table-std">
          <thead>
            <tr>
              <th>Zeit</th>
              <th>Tisch</th>
              <th>Name</th>
              <th>Personen</th>
              <th>Kontakt</th>
              <th>Notiz</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list && shown.length === 0 && (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-400">
                  Keine Reservierungen {filter !== 'all' && `für ${kindInfo(filter).label} `}an diesem Tag.
                </td>
              </tr>
            )}
            {shown.map((r) => (
              <tr key={r.id} className="cursor-pointer" onClick={() => setDialog({ ...r, date: isoDate(new Date(r.starts_at)) })}>
                <td className="num whitespace-nowrap font-semibold">
                  {fmtTime(r.starts_at)}–{fmtTime(r.ends_at)}
                </td>
                <td>
                  {r.table_number} <span className="text-slate-400">({r.type_name})</span>
                </td>
                <td>
                  {r.member_name ?? r.customer_name}
                  <SeriesIcon r={r} />
                </td>
                <td>{r.persons}</td>
                <td>
                      {r.phone}
                      {r.email && <div className="text-xs text-slate-400">{r.email}</div>}
                    </td>
                <td className="max-w-xs truncate">{r.notes}</td>
                <td>
                  <Badge color={statusInfo[r.status].color}>{statusInfo[r.status].label}</Badge> <CancelledBy r={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialog && <ReservationDialog initial={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

type DialogInit = Partial<Reservation> & { date?: string; time?: string };

export function ReservationDialog({ initial, onClose }: { initial: DialogInit; onClose: () => void }) {
  const { data: config } = useConfig();
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const editing = !!initial.id;
  const defMinutes = config?.settings.billing.reservationDefaultMinutes ?? 120;

  const startDate = initial.starts_at ? new Date(initial.starts_at) : null;
  const firstOf = (k: ReservationKind) => (config ? bookables(config, k).find((b) => b.active)?.id ?? 0 : 0);
  const [kind, setKind] = useState<ReservationKind>(
    () => initial.kind ?? config?.places.find((p) => p.id === initial.place_id)?.kind ?? config?.tables.find((t) => t.id === initial.table_id)?.kind ?? KINDS.find((k) => firstOf(k.kind))?.kind ?? 'pool',
  );
  const [targetId, setTargetId] = useState<number>(() => initial.place_id ?? initial.table_id ?? firstOf(kind));
  const [date, setDate] = useState(initial.date ?? (startDate ? isoDate(startDate) : isoDate()));
  const [time, setTime] = useState(initial.time ?? (startDate ? fmtTime(startDate) : '19:00'));
  const [duration, setDuration] = useState(
    initial.starts_at && initial.ends_at ? Math.round((new Date(initial.ends_at).getTime() - new Date(initial.starts_at).getTime()) / 60_000) : defMinutes,
  );
  const [name, setName] = useState(initial.customer_name ?? '');
  const [phone, setPhone] = useState(initial.phone ?? '');
  const [email, setEmail] = useState(initial.email ?? initial.member_email ?? '');
  const emailOk = isEmail(email);
  const [persons, setPersons] = useState(initial.persons ?? 2);
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [memberId, setMemberId] = useState<number | null>(initial.member_id ?? null);
  // contact data that came from the linked member, so it goes away again when another member is picked
  const [fromMember, setFromMember] = useState({ phone: initial.member_id ? initial.phone : null, email: initial.member_id ? initial.email : null });
  // a member without a usable address: offer to store the one typed here
  const [memberEmail, setMemberEmail] = useState(initial.member_email ?? null);
  const [keepEmail, setKeepEmail] = useState(!editing);
  const offerKeepEmail = memberId !== null && !isEmail(memberEmail);
  const [pickMember, setPickMember] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const readOnly = editing && initial.status !== 'booked';

  // Series: the same slot every n weeks (0 = single reservation), three months unless another end is chosen
  const [everyWeeks, setEveryWeeks] = useState(0);
  const [chosenUntil, setUntil] = useState<string | null>(null);
  const until = chosenUntil ?? (date ? addDays(date, 12 * 7) : '');
  const lastUntil = date ? addDays(date, 52 * 7) : '';
  const seriesDates =
    everyWeeks && date && until >= date && until <= lastUntil
      ? Math.floor((Date.parse(until) - Date.parse(date)) / (everyWeeks * 7 * 86_400_000)) + 1
      : 0;
  const seriesDay = (n: number) => addDays(date, n * everyWeeks * 7);
  const inOpenSeries = editing && (initial.series_open ?? 0) > 1;
  const [askScope, setAskScope] = useState(false);
  const [taken, setTaken] = useState<SeriesResult | null>(null);

  // Missing fields are framed red only after the first attempt to save; the frame goes away as soon as a field is filled
  const missing = { target: !targetId, date: !date, time: !time, until: everyWeeks > 0 && seriesDates < 2, name: !name.trim(), email: !emailOk };
  const [attempts, setAttempts] = useState(0);
  const invalid = (field: keyof typeof missing) => (attempts > 0 && missing[field]) || undefined;
  const form = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (attempts > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempts]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['reservations'] });
    qc.invalidateQueries({ queryKey: ['floor'] });
  };

  const save = useMutation({
    mutationFn: async ({ following, skipConflicts }: { following?: boolean; skipConflicts?: boolean }): Promise<SeriesResult | null> => {
      const starts = new Date(`${date}T${time}:00`);
      const ends = new Date(starts.getTime() + duration * 60_000);
      const body = {
        ...(isPlace(kind) ? { placeId: targetId } : { tableId: targetId }),
        customerName: name,
        phone: phone || null,
        email: email.trim(),
        memberId,
        saveEmailToMember: offerKeepEmail && keepEmail,
        persons,
        startsAt: starts.toISOString(),
        endsAt: ends.toISOString(),
        notes: notes || null,
      };
      if (!editing && everyWeeks) return api.post<SeriesResult>('/api/reservations/series', { ...body, everyWeeks, until, skipConflicts });
      if (following) return api.put<SeriesResult>(`/api/reservations/${initial.id}/following`, { ...body, skipConflicts });
      await (editing ? api.put(`/api/reservations/${initial.id}`, body) : api.post('/api/reservations', body));
      return null;
    },
    onSuccess: (series) => {
      setAskScope(false);
      if (series?.saved === 0) return setTaken(series); // some dates are taken: ask first
      invalidate();
      if (!series) toast(editing ? 'Reservierung geändert' : 'Reservierung angelegt');
      else if (editing) toast(series.saved === 1 ? '1 Termin geändert' : `${series.saved} Termine geändert`);
      else toast(`Serie mit ${series.saved} ${series.saved === 1 ? 'Termin' : 'Terminen'} angelegt`);
      onClose();
    },
    onError,
  });
  const setStatus = useMutation({
    mutationFn: (v: { status: 'cancelled' | 'no_show' | 'booked'; following?: boolean }) => api.post(`/api/reservations/${initial.id}/status`, v),
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError,
  });

  if (!config) return null;
  const choices = bookables(config, kind).filter((b) => b.active || b.id === targetId);
  const pickedMember = (m: Member) => {
    setMemberId(m.id);
    setName(`${m.first_name} ${m.last_name}`);
    // the member's own data; something typed by hand only stays if the member has none
    if (m.phone || phone === fromMember.phone) setPhone(m.phone ?? '');
    if (m.email || email === fromMember.email) setEmail(m.email ?? '');
    setFromMember({ phone: m.phone, email: m.email });
    setMemberEmail(m.email);
    setKeepEmail(true);
    setPickMember(false);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? 'Reservierung' : 'Neue Reservierung'}
      size="lg"
      footer={
        <>
          {editing && initial.status === 'booked' && (
            <>
              <Button variant="ghost" className="mr-auto text-red-400 hover:bg-red-500/15 hover:text-red-300" onClick={() => setCancelOpen(true)}>
                Stornieren
              </Button>
              <Button variant="ghost" onClick={() => setStatus.mutate({ status: 'no_show' })}>
                Nicht erschienen
              </Button>
            </>
          )}
          {editing && (initial.status === 'cancelled' || initial.status === 'no_show') && (
            <Button variant="ghost" className="mr-auto" onClick={() => setStatus.mutate({ status: 'booked' })}>
              Wieder aktivieren
            </Button>
          )}
          <Button onClick={onClose}>Abbrechen</Button>
          {!readOnly && (
            <Button
              variant="primary"
              onClick={() => {
                if (Object.values(missing).some(Boolean)) setAttempts((n) => n + 1);
                else if (inOpenSeries) setAskScope(true);
                else save.mutate({});
              }}
              loading={save.isPending}
            >
              Speichern
            </Button>
          )}
        </>
      }
    >
      {readOnly && (
        <div className="mb-4 flex items-center gap-2">
          <Badge color={statusInfo[initial.status!].color}>{statusInfo[initial.status!].label}</Badge>
          <CancelledBy r={initial} />
        </div>
      )}
      {editing && initial.series_id && initial.starts_at && (
        <div className="mb-3 flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm text-slate-300">
          <Repeat className="h-4 w-4 shrink-0" />
          <span>
            <b className="text-white">Serientermin</b> · {everyLabel(initial.series_every_weeks ?? 1, initial.starts_at)}
            {!readOnly && (inOpenSeries ? ` · noch ${initial.series_open} Termine` : ' · letzter Termin')}
          </span>
        </div>
      )}
      <div className="mb-3">
        <KindPicker
          value={kind}
          disabled={readOnly}
          available={(k) => k === kind || firstOf(k) > 0}
          onChange={(k) => {
            if (k === kind) return;
            setKind(k);
            setTargetId(firstOf(k));
          }}
        />
      </div>
      <fieldset ref={form} disabled={readOnly} className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
        <Field label={kind === 'dart' ? 'Dart-Platz' : isPlace(kind) ? kindInfo(kind).label : 'Tisch'}>
          <select className="input" aria-invalid={invalid('target')} value={targetId} onChange={(e) => setTargetId(Number(e.target.value))}>
            {isPlace(kind)
              ? choices.map((b) => (
                  <option key={b.id} value={b.id}>
                    {kindInfo(kind).label} {b.number}
                  </option>
                ))
              : config.rooms
                  .map((r) => ({ room: r, tables: choices.filter((b) => b.roomId === r.id) }))
                  .filter(({ tables }) => tables.length > 0)
                  .map(({ room, tables }) => (
                    <optgroup key={room.id} label={room.name}>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          Tisch {t.number} ({t.typeName})
                        </option>
                      ))}
                    </optgroup>
                  ))}
          </select>
        </Field>
        <Field label="Datum">
          <input type="date" className="input" aria-invalid={invalid('date')} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className={clsx('grid gap-x-4 gap-y-2.5 sm:col-span-2', editing ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>
          <Field label="Beginn">
            <input type="time" className="input" aria-invalid={invalid('time')} value={time} step={900} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field label="Dauer">
            <select className="input" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {[30, 60, 90, 120, 150, 180, 240, 300, 360].concat(duration % 30 ? [duration] : []).map((m) => (
                <option key={m} value={m}>
                  {m >= 60 ? `${Math.floor(m / 60)} Std.${m % 60 ? ` ${m % 60} Min.` : ''}` : `${m} Min.`}
                </option>
              ))}
            </select>
          </Field>
          {!editing && (
            <Field label="Wiederholung">
              <select className="input" value={everyWeeks} onChange={(e) => setEveryWeeks(Number(e.target.value))}>
                <option value={0}>Keine</option>
                {[1, 2, 3, 4].map((w) => (
                  <option key={w} value={w}>
                    {everyLabel(w, `${date || isoDate()}T12:00:00`)}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        {everyWeeks > 0 && (
          <>
            <Field label="Serie bis einschließlich">
              <input type="date" className="input" aria-invalid={invalid('until')} min={date} max={lastUntil} value={until} onChange={(e) => setUntil(e.target.value)} />
            </Field>
            <p className="flex items-center gap-2 self-end text-sm text-slate-300 sm:min-h-[46px]">
              <Repeat className="h-4 w-4 shrink-0" />
              {seriesDates >= 2 ? (
                <span>
                  <b className="text-white">{seriesDates} Termine:</b>{' '}
                  {Array.from({ length: Math.min(3, seriesDates - 1) }, (_, i) => fmtDate(seriesDay(i)).slice(0, 6)).join(', ')}
                  {seriesDates > 4 ? ' … ' : ', '}
                  {fmtDate(seriesDay(seriesDates - 1))}
                </span>
              ) : (
                <span className="text-amber-300">Mindestens zwei Termine, höchstens ein Jahr</span>
              )}
            </p>
          </>
        )}
        <Field label="Name (Pflichtfeld)" className="sm:col-span-2">
          <div className="flex gap-2">
            <input className="input" required aria-invalid={invalid('name')} value={name} onChange={(e) => { setName(e.target.value); setMemberId(null); }} autoFocus={!editing} />
            <Button onClick={() => setPickMember(true)} className="shrink-0">
              Mitglied …
            </Button>
          </div>
          {memberId && <span className="mt-1 block text-xs font-semibold text-emerald-300">Mitglied verknüpft</span>}
        </Field>
        <Field label={<span className="flex items-center gap-1"><Phone className="h-4 w-4" /> Telefon</span>}>
          <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <div>
          <Field
            label={
              <span className="flex items-center gap-1">
                <Mail className="h-4 w-4" /> E-Mail (Pflichtfeld)
                {!readOnly && email.trim() && !emailOk && <span className="ml-auto text-amber-300">noch nicht vollständig</span>}
              </span>
            }
          >
            <input className="input" type="email" required aria-invalid={invalid('email')} maxLength={120} value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {offerKeepEmail && !readOnly && (
            <label className="flex min-h-[44px] cursor-pointer select-none items-center gap-3 text-sm text-slate-200">
              <input type="checkbox" className="h-6 w-6 shrink-0 cursor-pointer accent-gold-500" checked={keepEmail} onChange={(e) => setKeepEmail(e.target.checked)} />
              Auch beim Mitglied speichern
            </label>
          )}
        </div>
        <div>
          <span className="label flex items-center gap-1">
            <Users className="h-4 w-4" /> Personen
          </span>
          <Stepper value={persons} onChange={setPersons} min={1} max={30} />
        </div>
        <Field label="Notiz">
          <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </fieldset>
      {pickMember && (
        <Modal open title="Mitglied auswählen" onClose={() => setPickMember(false)}>
          <MemberPicker autoFocus onSelect={pickedMember} />
        </Modal>
      )}
      {askScope && (
        <Modal
          open
          title="Serientermin ändern"
          onClose={() => setAskScope(false)}
          footer={
            <>
              <Button onClick={() => setAskScope(false)}>Zurück</Button>
              <Button variant="primary" onClick={() => save.mutate({ following: true })} disabled={save.isPending}>
                Diesen und alle folgenden ({initial.series_open})
              </Button>
              <Button variant="primary" onClick={() => save.mutate({})} disabled={save.isPending}>
                Nur diesen Termin
              </Button>
            </>
          }
        >
          <p className="text-slate-200">Für welche Termine soll die Änderung gelten?</p>
          <p className="mt-1 text-sm text-slate-400">In die folgenden Termine wird nur übernommen, was Sie hier geändert haben.</p>
        </Modal>
      )}
      {taken && (
        <Modal
          open
          title={taken.free > 0 ? 'Einige Termine sind schon belegt' : 'Alle Termine sind schon belegt'}
          onClose={() => setTaken(null)}
          footer={
            <>
              <Button onClick={() => setTaken(null)}>Zurück</Button>
              {taken.free > 0 && (
                <Button variant="primary" onClick={() => save.mutate({ following: editing, skipConflicts: true })} loading={save.isPending}>
                  {taken.free === 1 ? 'Den freien Termin' : `Die ${taken.free} freien Termine`} {editing ? 'ändern' : 'reservieren'}
                </Button>
              )}
            </>
          }
        >
          <p className="mb-2 text-slate-200">Es wurde noch nichts {editing ? 'geändert' : 'gespeichert'}. Bereits reserviert:</p>
          <ul className="divide-y divide-white/5">
            {taken.conflicts.map((c) => (
              <li key={c.starts_at} className="flex gap-4 py-1.5">
                <span className="num font-semibold">{fmtDate(c.starts_at)}</span>
                <span className="text-slate-300">{c.taken_by}</span>
              </li>
            ))}
          </ul>
          {editing && taken.free > 0 && <p className="mt-2 text-sm text-slate-400">Termine, deren neue Zeit belegt ist, bleiben unverändert.</p>}
        </Modal>
      )}
      {cancelOpen && (
        <Modal
          open
          title="Reservierung stornieren"
          onClose={() => setCancelOpen(false)}
          footer={
            <>
              <Button onClick={() => setCancelOpen(false)}>Zurück</Button>
              {(initial.series_open ?? 0) > 1 && (
                <Button variant="danger" onClick={() => setStatus.mutate({ status: 'cancelled', following: true })} disabled={setStatus.isPending}>
                  Diesen und alle folgenden ({initial.series_open})
                </Button>
              )}
              <Button variant="danger" onClick={() => setStatus.mutate({ status: 'cancelled' })} loading={setStatus.isPending}>
                {(initial.series_open ?? 0) > 1 ? 'Nur diesen Termin' : 'Reservierung stornieren'}
              </Button>
            </>
          }
        >
          <p className="text-slate-200">
            <b>{initial.customer_name}</b> · {initial.type_name} {initial.table_number} · {fmtDate(initial.starts_at)}, {fmtTime(initial.starts_at)}–{fmtTime(initial.ends_at)} Uhr
          </p>
        </Modal>
      )}
    </Modal>
  );
}
