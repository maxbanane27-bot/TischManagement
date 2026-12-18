import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CalendarPlus, ChevronLeft, ChevronRight, Phone, Users } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useConfig, useNow } from '../lib/hooks';
import { addDays, fmtTime, fmtWeekdayDate, isoDate } from '../lib/format';
import type { Member, Reservation } from '../lib/types';
import { Badge, Button, Field, Loading, Modal, PageHeader, Stepper, useErrorToast, useToast } from '../components/ui';
import { MemberPicker } from '../components/MemberPicker';

const START_HOUR = 10;
const HOURS = 17; // 10:00 - 03:00

const statusInfo: Record<Reservation['status'], { label: string; color: 'violet' | 'green' | 'red' | 'slate' }> = {
  booked: { label: 'Reserviert', color: 'violet' },
  checked_in: { label: 'Eingecheckt', color: 'green' },
  cancelled: { label: 'Storniert', color: 'red' },
  no_show: { label: 'Nicht erschienen', color: 'slate' },
};

export function ReservationsPage() {
  const { data: config } = useConfig();
  const [date, setDate] = useState(isoDate());
  const [dialog, setDialog] = useState<null | DialogInit>(null);
  const now = useNow(60_000);

  const dayStart = new Date(`${date}T${String(START_HOUR).padStart(2, '0')}:00:00`);
  const dayEnd = new Date(dayStart.getTime() + HOURS * 3600_000);
  const { data: list } = useQuery({
    queryKey: ['reservations', date],
    queryFn: () => api.get<Reservation[]>(`/api/reservations${qs({ from: dayStart.toISOString(), to: dayEnd.toISOString(), includeCancelled: true })}`),
  });

  const tablesByRoom = useMemo(() => {
    if (!config) return [];
    return config.rooms
      .filter((r) => r.active)
      .map((r) => ({ room: r, tables: config.tables.filter((t) => t.room_id === r.id && t.active).sort((a, b) => a.number - b.number) }));
  }, [config]);

  if (!config) return <Loading />;
  const pct = (d: string | Date) => Math.min(100, Math.max(0, ((new Date(d).getTime() - dayStart.getTime()) / (HOURS * 3600_000)) * 100));
  const nowPct = now >= dayStart.getTime() && now <= dayEnd.getTime() ? pct(new Date(now)) : null;
  const active = (list ?? []).filter((r) => r.status === 'booked' || r.status === 'checked_in');

  return (
    <>
      <PageHeader
        title="Reservierungen"
        actions={
          <Button variant="primary" icon={<CalendarPlus className="h-5 w-5" />} onClick={() => setDialog({ date })}>
            Neue Reservierung
          </Button>
        }
      >
        Tippen Sie in eine Tischzeile, um eine Reservierung zu dieser Uhrzeit anzulegen.
      </PageHeader>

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
        <span className="ml-2 text-lg font-semibold text-slate-700">{fmtWeekdayDate(date)}</span>
      </div>

      <div className="card overflow-x-auto">
        <div className="min-w-[900px]">
          <div className="flex border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
            <div className="w-28 shrink-0 px-3 py-2">Tisch</div>
            <div className="relative flex-1">
              {Array.from({ length: HOURS }, (_, i) => (
                <span key={i} className="absolute top-2 -translate-x-1/2" style={{ left: `${(i / HOURS) * 100}%` }}>
                  {String((START_HOUR + i) % 24).padStart(2, '0')}
                </span>
              ))}
            </div>
          </div>
          {tablesByRoom.map(({ room, tables }) => (
            <div key={room.id}>
              <div className="bg-brand-50 px-3 py-1 text-sm font-bold text-brand-800">{room.name}</div>
              {tables.map((t) => (
                <div key={t.id} className="flex border-b border-slate-100">
                  <div className="flex w-28 shrink-0 items-center gap-2 px-3 py-1">
                    <span className="num text-lg font-black">{t.number}</span>
                    <span className={clsx('text-xs font-semibold', t.kind === 'snooker' ? 'text-emerald-700' : 'text-sky-700')}>{t.type_name}</span>
                  </div>
                  <div
                    className="relative h-12 flex-1 cursor-pointer hover:bg-slate-50"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const minutes = Math.floor((((e.clientX - rect.left) / rect.width) * HOURS * 60) / 30) * 30;
                      const start = new Date(dayStart.getTime() + minutes * 60_000);
                      setDialog({ date: isoDate(start), time: fmtTime(start), table_id: t.id });
                    }}
                  >
                    {Array.from({ length: HOURS }, (_, i) => (
                      <span key={i} className="absolute inset-y-0 border-l border-slate-100" style={{ left: `${(i / HOURS) * 100}%` }} />
                    ))}
                    {nowPct !== null && <span className="absolute inset-y-0 z-10 w-0.5 bg-red-500" style={{ left: `${nowPct}%` }} />}
                    {active
                      .filter((r) => r.table_id === t.id)
                      .map((r) => (
                        <button
                          key={r.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDialog({ ...r, date: isoDate(new Date(r.starts_at)) });
                          }}
                          className={clsx(
                            'absolute inset-y-1 z-20 overflow-hidden rounded-md px-2 text-left text-xs font-semibold text-white shadow',
                            r.status === 'checked_in' ? 'bg-emerald-600' : 'bg-violet-600 hover:bg-violet-700',
                          )}
                          style={{ left: `${pct(r.starts_at)}%`, width: `${Math.max(2, pct(r.ends_at) - pct(r.starts_at))}%` }}
                          title={`${r.customer_name} ${fmtTime(r.starts_at)}–${fmtTime(r.ends_at)}`}
                        >
                          <div className="truncate">{r.customer_name}</div>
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

      <h2 className="mb-2 mt-6 text-lg font-bold">Liste</h2>
      <div className="card overflow-x-auto">
        <table className="table-std">
          <thead>
            <tr>
              <th>Zeit</th>
              <th>Tisch</th>
              <th>Name</th>
              <th>Personen</th>
              <th>Telefon</th>
              <th>Notiz</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(list ?? []).length === 0 && (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-500">
                  Keine Reservierungen an diesem Tag.
                </td>
              </tr>
            )}
            {(list ?? []).map((r) => (
              <tr key={r.id} className="cursor-pointer" onClick={() => setDialog({ ...r, date: isoDate(new Date(r.starts_at)) })}>
                <td className="num whitespace-nowrap font-semibold">
                  {fmtTime(r.starts_at)}–{fmtTime(r.ends_at)}
                </td>
                <td>
                  {r.table_number} <span className="text-slate-500">({r.type_name})</span>
                </td>
                <td>{r.member_name ?? r.customer_name}</td>
                <td>{r.persons}</td>
                <td>{r.phone}</td>
                <td className="max-w-xs truncate">{r.notes}</td>
                <td>
                  <Badge color={statusInfo[r.status].color}>{statusInfo[r.status].label}</Badge>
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
  const [tableId, setTableId] = useState<number>(initial.table_id ?? config?.tables.find((t) => t.active)?.id ?? 0);
  const [date, setDate] = useState(initial.date ?? (startDate ? isoDate(startDate) : isoDate()));
  const [time, setTime] = useState(initial.time ?? (startDate ? fmtTime(startDate) : '19:00'));
  const [duration, setDuration] = useState(
    initial.starts_at && initial.ends_at ? Math.round((new Date(initial.ends_at).getTime() - new Date(initial.starts_at).getTime()) / 60_000) : defMinutes,
  );
  const [name, setName] = useState(initial.customer_name ?? '');
  const [phone, setPhone] = useState(initial.phone ?? '');
  const [persons, setPersons] = useState(initial.persons ?? 2);
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [memberId, setMemberId] = useState<number | null>(initial.member_id ?? null);
  const [pickMember, setPickMember] = useState(false);
  const readOnly = editing && initial.status !== 'booked';

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['reservations'] });
    qc.invalidateQueries({ queryKey: ['floor'] });
  };

  const save = useMutation({
    mutationFn: () => {
      const starts = new Date(`${date}T${time}:00`);
      const ends = new Date(starts.getTime() + duration * 60_000);
      const body = {
        tableId,
        customerName: name,
        phone: phone || null,
        memberId,
        persons,
        startsAt: starts.toISOString(),
        endsAt: ends.toISOString(),
        notes: notes || null,
      };
      return editing ? api.put(`/api/reservations/${initial.id}`, body) : api.post('/api/reservations', body);
    },
    onSuccess: () => {
      invalidate();
      toast(editing ? 'Reservierung geändert' : 'Reservierung angelegt');
      onClose();
    },
    onError,
  });
  const setStatus = useMutation({
    mutationFn: (status: 'cancelled' | 'no_show' | 'booked') => api.post(`/api/reservations/${initial.id}/status`, { status }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError,
  });

  if (!config) return null;
  const pickedMember = (m: Member) => {
    setMemberId(m.id);
    setName(`${m.first_name} ${m.last_name}`);
    if (m.phone) setPhone(m.phone);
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
              <Button variant="ghost" className="mr-auto text-red-700" onClick={() => setStatus.mutate('cancelled')}>
                Stornieren
              </Button>
              <Button variant="ghost" onClick={() => setStatus.mutate('no_show')}>
                Nicht erschienen
              </Button>
            </>
          )}
          {editing && (initial.status === 'cancelled' || initial.status === 'no_show') && (
            <Button variant="ghost" className="mr-auto" onClick={() => setStatus.mutate('booked')}>
              Wieder aktivieren
            </Button>
          )}
          <Button onClick={onClose}>Abbrechen</Button>
          {!readOnly && (
            <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!name.trim() || !tableId}>
              Speichern
            </Button>
          )}
        </>
      }
    >
      {readOnly && (
        <div className="mb-4">
          <Badge color={statusInfo[initial.status!].color}>{statusInfo[initial.status!].label}</Badge>
        </div>
      )}
      <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
        <Field label="Tisch">
          <select className="input" value={tableId} onChange={(e) => setTableId(Number(e.target.value))}>
            {config.rooms.map((r) => (
              <optgroup key={r.id} label={r.name}>
                {config.tables
                  .filter((t) => t.room_id === r.id && t.active)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      Tisch {t.number} ({t.type_name})
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Datum">
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Beginn">
          <input type="time" className="input" value={time} step={900} onChange={(e) => setTime(e.target.value)} />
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
        <Field label="Name" className="sm:col-span-2">
          <div className="flex gap-2">
            <input className="input" value={name} onChange={(e) => { setName(e.target.value); setMemberId(null); }} autoFocus={!editing} />
            <Button onClick={() => setPickMember(true)} className="shrink-0">
              Mitglied …
            </Button>
          </div>
          {memberId && <span className="mt-1 block text-xs font-semibold text-emerald-700">Mitglied verknüpft</span>}
        </Field>
        <Field label={<span className="flex items-center gap-1"><Phone className="h-4 w-4" /> Telefon</span>}>
          <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <div>
          <span className="label flex items-center gap-1">
            <Users className="h-4 w-4" /> Personen
          </span>
          <Stepper value={persons} onChange={setPersons} min={1} max={30} />
        </div>
        <Field label="Notiz" className="sm:col-span-2">
          <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </fieldset>
      {pickMember && (
        <Modal open title="Mitglied auswählen" onClose={() => setPickMember(false)}>
          <MemberPicker autoFocus onSelect={pickedMember} />
        </Modal>
      )}
    </Modal>
  );
}
