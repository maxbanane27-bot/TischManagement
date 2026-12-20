import { ReactNode, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  ArrowRightLeft, Ban, CalendarPlus, Clock, CreditCard, Package, Play, Printer, Receipt as ReceiptIcon, Star, Trash2, UserRound, Users, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { setServerTime, useConfig, useNow } from '../lib/hooks';
import { euro, fmtDateTime, fmtTime, minutesSince, paymentLabel, statusLabel } from '../lib/format';
import type { Config, FloorTable, Member, RecentBooking, SessionDetail } from '../lib/types';
import { Badge, Button, ChoiceGrid, Field, Modal, Spinner, Stepper, Toggle, useErrorToast, useToast } from './ui';
import { MemberAvatar, MemberPicker } from './MemberPicker';
import { BillView } from './BillView';
import { printReceipt, reprintReceipt } from './Receipt';
import { CheckoutScreen } from './CheckoutScreen';
import { activeStaff, StaffChoice } from './StaffChoice';
import { useCustomerDisplay } from '../lib/customerDisplay';
import { ReservationDialog } from '../pages/ReservationsPage';

export function priceFor(config: Config, categoryId: number, tableTypeId: number): number | null {
  return config.tariffs.find((t) => t.customer_category_id === categoryId && t.table_type_id === tableTypeId)?.price_per_hour_cents ?? null;
}

export function TablePanel({ table, tables, onClose }: { table: FloorTable; tables: FloorTable[]; onClose: () => void }) {
  const { data: config } = useConfig();
  const room = config?.rooms.find((r) => r.id === table.room_id);
  const [reserveOpen, setReserveOpen] = useState(false);

  return (
    <aside className="flex h-full w-full flex-col bg-brand-800 shadow-panel md:w-[440px]" aria-label={`Tisch ${table.number}`}>
      <div className={clsx('flex items-center gap-3 px-5 py-4 text-white', table.session_id ? 'bg-amber-600' : table.kind === 'snooker' ? 'bg-emerald-800' : 'bg-sky-800')}>
        <div className="num text-4xl font-black leading-none">{table.number}</div>
        <div className="flex-1">
          <div className="font-semibold">
            {table.type_name} · {room?.name}
          </div>
          <div className="text-sm text-white/85">{!table.active ? 'gesperrt' : table.session_id ? 'belegt' : 'frei'}</div>
        </div>
        <button onClick={onClose} className="rounded-lg p-2 hover:bg-white/15" aria-label="Schließen (Esc)">
          <X className="h-7 w-7" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {!config ? (
          <Spinner />
        ) : !table.active ? (
          <div className="rounded-lg bg-white/10 p-4 text-slate-300">Dieser Tisch ist gesperrt. {table.note}</div>
        ) : table.session_id ? (
          <RunningSession table={table} tables={tables} config={config} />
        ) : (
          <>
            <StartForm table={table} config={config} key={table.id} />
            <Button className="mt-3 w-full" icon={<CalendarPlus className="h-5 w-5" />} onClick={() => setReserveOpen(true)}>
              Reservierung anlegen
            </Button>
          </>
        )}
        <RecentBookings tableId={table.id} />
      </div>
      {reserveOpen && <ReservationDialog initial={{ table_id: table.id }} onClose={() => setReserveOpen(false)} />}
    </aside>
  );
}

// ---------------------------------------------------------------- Start

function StartForm({ table, config }: { table: FloorTable; config: Config }) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const activeCats = config.categories.filter((c) => c.active);
  const defaultCat = activeCats.find((c) => c.is_default) ?? activeCats[0];
  const [member, setMember] = useState<Member | null>(null);
  const [categoryId, setCategoryId] = useState<number>(defaultCat?.id);
  const [name, setName] = useState(table.res_name ?? '');
  const [persons, setPersons] = useState(table.res_persons ?? 2);
  const cues = config.accessories.filter((a) => a.active && a.is_cue);
  const [cueQty, setCueQty] = useState<Record<number, number>>({});
  const totalCues = Object.values(cueQty).reduce((a, b) => a + b, 0);
  const maxCues = config.settings.billing.maxCues;
  const [useReservation, setUseReservation] = useState(!!table.res_id);

  const start = useMutation({
    mutationFn: () =>
      api.post<SessionDetail>('/api/sessions', {
        tableId: table.id,
        categoryId,
        memberId: member?.id ?? null,
        customerName: member ? null : name || null,
        persons,
        reservationId: useReservation ? table.res_id : null,
        items: Object.entries(cueQty)
          .filter(([, q]) => q > 0)
          .map(([id, q]) => ({ accessoryId: Number(id), quantity: q })),
      }),
    onSuccess: (d) => {
      setServerTime(d.serverTime);
      qc.invalidateQueries({ queryKey: ['floor'] });
      toast(`Tisch ${table.number} gestartet`);
    },
    onError,
  });

  const pickMember = (m: Member) => {
    setMember(m);
    setCategoryId(m.customer_category_id);
  };

  return (
    <div className="space-y-5">
      {table.res_id && (
        <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-3">
          <div className="text-sm font-semibold text-violet-200">
            Reserviert: {table.res_name} · {fmtTime(table.res_starts_at)}–{fmtTime(table.res_ends_at)} · {table.res_persons} Pers.
          </div>
          <div className="mt-2">
            <Toggle checked={useReservation} onChange={setUseReservation} label="Diese Reservierung einchecken" />
          </div>
        </div>
      )}

      <section>
        <h3 className="label">Mitglied (optional)</h3>
        {member ? (
          <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
            <MemberAvatar member={member} size={88} />
            <div className="min-w-0 flex-1">
              <div className="text-lg font-bold">
                {member.first_name} {member.last_name}
              </div>
              <div className="text-sm text-slate-300">
                {member.member_no && `${member.member_no} · `}
                {member.club_name ?? member.category_name}
              </div>
              <div className="mt-1 flex items-center gap-1 text-sm font-semibold text-amber-300">
                <Star className="h-4 w-4" /> {member.bonus_points} Punkte
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setMember(null)} aria-label="Mitglied entfernen">
              <X className="h-5 w-5" />
            </Button>
          </div>
        ) : (
          <MemberPicker onSelect={pickMember} />
        )}
      </section>

      <section>
        <h3 className="label">Tarif / Kundenkategorie</h3>
        <ChoiceGrid
          columns={2}
          value={categoryId}
          onChange={setCategoryId}
          options={activeCats.map((c) => {
            const p = priceFor(config, c.id, table.table_type_id);
            return { value: c.id, label: c.name, color: c.color, sub: p === null ? 'kein Tarif' : `${euro(p)} / Std.` };
          })}
        />
      </section>

      {!member && (
        <Field label="Name (optional)">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Vorname oder Gruppe" />
        </Field>
      )}

      <div className="flex flex-wrap items-end gap-6">
        <div>
          <span className="label">Personen</span>
          <Stepper value={persons} onChange={setPersons} min={1} max={20} label="Personen" />
        </div>
      </div>

      {cues.length > 0 && (
        <section>
          <h3 className="label">
            Queues ({totalCues}/{maxCues})
          </h3>
          <div className="space-y-2">
            {cues.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium">{c.name}</div>
                  <div className="text-sm text-slate-400">{c.price_cents ? `${euro(c.price_cents)} pro Stück` : 'kostenlos'}</div>
                </div>
                <Stepper
                  value={cueQty[c.id] ?? 0}
                  onChange={(v) => setCueQty({ ...cueQty, [c.id]: v })}
                  max={(cueQty[c.id] ?? 0) + (maxCues - totalCues)}
                  label={c.name}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      <Button variant="success" size="xl" className="w-full" icon={<Play className="h-6 w-6" />} loading={start.isPending} onClick={() => start.mutate()} disabled={!categoryId}>
        Tisch {table.number} starten
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------- Running

function RunningSession({ table, tables, config }: { table: FloorTable; tables: FloorTable[]; config: Config }) {
  const sessionId = table.session_id!;
  const qc = useQueryClient();
  const onError = useErrorToast();
  const now = useNow(10_000);
  const { data: detail } = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => api.get<SessionDetail>(`/api/sessions/${sessionId}`),
    refetchInterval: 30_000,
  });
  type DialogKind = 'items' | 'switch' | 'interim' | 'cancel' | 'checkout' | 'member';
  const [dialog, setDialog] = useState<null | DialogKind>(null);

  // refresh the running bill every minute
  const minute = Math.floor(now / 60_000);
  useEffect(() => {
    qc.invalidateQueries({ queryKey: ['session', sessionId] });
  }, [minute, qc, sessionId]);

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<SessionDetail>(`/api/sessions/${sessionId}`, body),
    onSuccess: (d) => qc.setQueryData(['session', sessionId], d),
    onError,
  });
  const removeItem = useMutation({
    mutationFn: (itemId: number) => api.del<SessionDetail>(`/api/sessions/${sessionId}/items/${itemId}`),
    onSuccess: (d) => qc.setQueryData(['session', sessionId], d),
    onError,
  });

  // keyboard shortcuts within the panel
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (dialog || e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const map: Record<string, DialogKind> = { a: 'checkout', z: 'interim', w: 'switch', q: 'items' };
      const d = map[e.key.toLowerCase()];
      if (d) {
        e.preventDefault();
        setDialog(d);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [dialog]);

  if (!detail) return <Spinner />;
  const s = detail.session;
  const minutes = minutesSince(s.started_at, now);
  const memberLike = s.member_id
    ? { id: s.member_id, first_name: s.member_name?.split(' ')[0] ?? '', last_name: s.member_name?.split(' ').slice(1).join(' ') ?? '', has_photo: !!s.member_has_photo }
    : null;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Spielzeit" value={`${minutes} Min.`} icon={<Clock className="h-4 w-4" />} big />
        <Stat label="Aktueller Stand" value={euro(detail.bill.totalCents)} big />
        <Stat label="Beginn" value={`${fmtTime(s.started_at)} Uhr`} />
        <Stat label="Tarif" value={s.category_name} />
      </div>

      {table.segment_count > 1 && (
        <div className="rounded-lg bg-sky-500/10 px-3 py-2 text-sm text-sky-200">
          Tischwechsel: {detail.bill.segments.map((sg) => sg.tableNumber).join(' → ')}
        </div>
      )}

      <section className="rounded-xl border border-white/10 p-3">
        {memberLike ? (
          <div className="flex items-center gap-3">
            <MemberAvatar member={memberLike} size={88} />
            <div className="min-w-0 flex-1">
              <div className="text-lg font-bold">{s.member_name}</div>
              <div className="text-sm text-slate-300">
                {s.member_no && `${s.member_no} · `}
                {s.club_name ?? 'kein Club'}
              </div>
              <div className="mt-1 flex items-center gap-1 text-sm font-semibold text-amber-300">
                <Star className="h-4 w-4" /> {detail.bonus.balance} Punkte
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-white/10 text-slate-400">
              <UserRound className="h-7 w-7" />
            </div>
            <div className="flex-1">
              <div className="font-semibold">{s.customer_name || 'Gast'}</div>
              <button className="link text-sm" onClick={() => setDialog('member')}>
                Mitglied zuordnen
              </button>
            </div>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-white/5 pt-3">
          <div>
            <span className="label">Personen</span>
            <Stepper value={s.persons} onChange={(v) => patch.mutate({ persons: v })} min={1} max={20} label="Personen" />
          </div>
          <Field label="Tarif" className="min-w-[160px] flex-1">
            <select className="input" value={s.customer_category_id} onChange={(e) => patch.mutate({ categoryId: Number(e.target.value) })}>
              {config.categories
                .filter((c) => c.active || c.id === s.customer_category_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </Field>
        </div>
      </section>

      <section>
        <div className="mb-1 flex items-center justify-between">
          <h3 className="label mb-0">Zubehör</h3>
          <Button size="sm" icon={<Package className="h-4 w-4" />} onClick={() => setDialog('items')}>
            Hinzufügen
          </Button>
        </div>
        {detail.items.length === 0 ? (
          <div className="text-sm text-slate-400">Kein Zubehör gebucht.</div>
        ) : (
          <ul className="divide-y divide-white/5 rounded-lg border border-white/10">
            {detail.items.map((it) => (
              <li key={it.id} className="flex items-center gap-2 px-3 py-1.5 text-[15px]">
                <span className="flex-1">
                  {it.quantity} × {it.name}
                </span>
                <span className="num text-slate-300">{euro(it.unitPriceCents * it.quantity)}</span>
                <button className="rounded p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400" onClick={() => removeItem.mutate(it.id)} aria-label={`${it.name} entfernen`}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Button size="lg" icon={<ReceiptIcon className="h-5 w-5" />} onClick={() => setDialog('interim')}>
          Zwischenstand <Kbd>Z</Kbd>
        </Button>
        <Button size="lg" icon={<ArrowRightLeft className="h-5 w-5" />} onClick={() => setDialog('switch')}>
          Tisch wechseln <Kbd>W</Kbd>
        </Button>
        <Button variant="gold" size="xl" className="col-span-2" icon={<CreditCard className="h-6 w-6" />} onClick={() => setDialog('checkout')}>
          Abrechnen <Kbd dark>A</Kbd>
        </Button>
        <Button variant="ghost" className="col-span-2 text-red-400 hover:bg-red-500/15 hover:text-red-300" icon={<Ban className="h-5 w-5" />} onClick={() => setDialog('cancel')}>
          Stornieren
        </Button>
      </div>

      {dialog === 'items' && <AccessoryDialog sessionId={sessionId} config={config} detail={detail} onClose={() => setDialog(null)} />}
      {dialog === 'switch' && <SwitchDialog sessionId={sessionId} table={table} tables={tables} config={config} categoryId={s.customer_category_id} onClose={() => setDialog(null)} />}
      {dialog === 'interim' && <InterimDialog detail={detail} tableNumber={table.number} config={config} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && <CancelDialog sessionId={sessionId} detail={detail} config={config} minutes={minutes} onClose={() => setDialog(null)} />}
      {dialog === 'checkout' && <CheckoutScreen sessionId={sessionId} tableNumber={table.number} config={config} onClose={() => setDialog(null)} />}
      {dialog === 'member' && (
        <Modal open title="Mitglied zuordnen" onClose={() => setDialog(null)}>
          <MemberPicker
            autoFocus
            onSelect={(m) => {
              patch.mutate({ memberId: m.id, categoryId: m.customer_category_id });
              setDialog(null);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function Kbd({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <kbd className={clsx('ml-1 hidden rounded border px-1.5 text-xs font-semibold lg:inline', dark ? 'border-brand-950/30 text-brand-950/70' : 'border-white/20 text-slate-400')}>{children}</kbd>
  );
}

function Stat({ label, value, icon, big }: { label: string; value: ReactNode; icon?: ReactNode; big?: boolean }) {
  return (
    <div className="stat">
      <div className="stat-label flex items-center gap-1">
        {icon}
        {label}
      </div>
      <div className={clsx('num font-bold text-white', big ? 'text-2xl' : 'text-base')}>{value}</div>
    </div>
  );
}

// ---------------------------------------------------------------- Dialogs

function AccessoryDialog({ sessionId, config, detail, onClose }: { sessionId: number; config: Config; detail: SessionDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [qty, setQty] = useState<Record<number, number>>({});
  const maxCues = config.settings.billing.maxCues;
  const bookedCues = detail.items.filter((i) => i.isCue).reduce((a, i) => a + i.quantity, 0);
  const addedCues = config.accessories.filter((a) => a.is_cue).reduce((a, c) => a + (qty[c.id] ?? 0), 0);
  const add = useMutation({
    mutationFn: () =>
      api.post<SessionDetail>(`/api/sessions/${sessionId}/items`, {
        items: Object.entries(qty)
          .filter(([, q]) => q > 0)
          .map(([id, q]) => ({ accessoryId: Number(id), quantity: q })),
      }),
    onSuccess: (d) => {
      qc.setQueryData(['session', sessionId], d);
      qc.invalidateQueries({ queryKey: ['floor'] });
      onClose();
    },
    onError,
  });
  const any = Object.values(qty).some((v) => v > 0);
  return (
    <Modal
      open
      onClose={onClose}
      title="Zubehör hinzufügen"
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={() => add.mutate()} loading={add.isPending} disabled={!any}>
            Hinzufügen
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-400">
        Queues am Tisch: {bookedCues + addedCues} von max. {maxCues}
      </p>
      <div className="space-y-3">
        {config.accessories
          .filter((a) => a.active)
          .map((a) => {
            const cur = qty[a.id] ?? 0;
            const max = a.is_cue ? cur + Math.max(0, maxCues - bookedCues - addedCues) : 10;
            return (
              <div key={a.id} className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium">{a.name}</div>
                  <div className="text-sm text-slate-400">
                    {a.price_cents ? euro(a.price_cents) : 'kostenlos'}
                    {a.is_cue && ' · Queue'}
                  </div>
                </div>
                <Stepper value={cur} onChange={(v) => setQty({ ...qty, [a.id]: v })} max={max} label={a.name} />
              </div>
            );
          })}
      </div>
    </Modal>
  );
}

function SwitchDialog({
  sessionId, table, tables, config, categoryId, onClose,
}: { sessionId: number; table: FloorTable; tables: FloorTable[]; config: Config; categoryId: number; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const [target, setTarget] = useState<number | null>(null);
  const free = useMemo(() => tables.filter((t) => t.active && !t.session_id && t.id !== table.id), [tables, table.id]);
  const sw = useMutation({
    mutationFn: () => api.post<SessionDetail>(`/api/sessions/${sessionId}/switch`, { toTableId: target }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['floor'] });
      qc.invalidateQueries({ queryKey: ['session', sessionId] });
      toast(`Gewechselt auf Tisch ${tables.find((t) => t.id === target)?.number}`);
      onClose();
    },
    onError,
  });
  const currentPrice = priceFor(config, categoryId, table.table_type_id);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Tisch ${table.number} wechseln`}
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={() => sw.mutate()} loading={sw.isPending} disabled={!target}>
            Wechseln
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-300">
        Bisherige Spielzeit, Zubehör und Kosten werden übernommen. Ab dem Wechsel gilt der Tarif des neuen Tisches (aktuell {euro(currentPrice)} / Std.).
      </p>
      {config.rooms
        .filter((r) => r.active)
        .map((room) => {
          const list = free.filter((t) => t.room_id === room.id);
          if (!list.length) return null;
          return (
            <div key={room.id} className="mb-4">
              <h3 className="mb-2 text-sm font-bold text-slate-200">{room.name}</h3>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {list.map((t) => {
                  const p = priceFor(config, categoryId, t.table_type_id);
                  return (
                    <button
                      key={t.id}
                      onClick={() => setTarget(t.id)}
                      className={clsx(
                        'rounded-lg border-2 p-2 text-center transition',
                        target === t.id ? 'border-gold-500 bg-white/10' : 'border-white/10 hover:border-white/30',
                      )}
                    >
                      <div className="num text-2xl font-black">{t.number}</div>
                      <div className={clsx('text-xs font-semibold', t.kind === 'snooker' ? 'text-emerald-300' : 'text-sky-300')}>{t.type_name}</div>
                      <div className="text-xs text-slate-400">{p === null ? 'kein Tarif' : `${euro(p)}/h`}</div>
                      {t.res_id && <div className="text-[11px] font-semibold text-violet-300">Res. {fmtTime(t.res_starts_at)}</div>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      {free.length === 0 && <p className="text-slate-400">Kein freier Tisch verfügbar.</p>}
    </Modal>
  );
}

function InterimDialog({ detail, tableNumber, config, onClose }: { detail: SessionDetail; tableNumber: number; config: Config; onClose: () => void }) {
  useCustomerDisplay(detail, 'interim');
  return (
    <Modal
      open
      onClose={onClose}
      title={`Zwischenstand Tisch ${tableNumber}`}
      footer={
        <>
          <Button onClick={onClose}>Schließen</Button>
          <Button variant="primary" icon={<Printer className="h-5 w-5" />} onClick={() => printReceipt(detail, config.settings.business, 'interim')}>
            Drucken
          </Button>
        </>
      }
    >
      <div className="mb-3 flex items-center gap-4 text-sm text-slate-300">
        <span>Beginn {fmtTime(detail.session.started_at)} Uhr</span>
        <span className="flex items-center gap-1">
          <Users className="h-4 w-4" /> {detail.session.persons} Personen
        </span>
        <span>{detail.session.category_name}</span>
      </div>
      <BillView bill={detail.bill} running large />
      {detail.session.persons > 1 && (
        <p className="mt-3 rounded-lg bg-white/5 p-2 text-center text-slate-300">
          pro Person ca. <b>{euro(Math.ceil(detail.bill.totalCents / detail.session.persons))}</b>
        </p>
      )}
    </Modal>
  );
}

function CancelDialog({ sessionId, detail, config, minutes, onClose }: { sessionId: number; detail: SessionDetail; config: Config; minutes: number; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const free = minutes <= detail.freeCancelMinutes;
  const [reasonId, setReasonId] = useState<number | null>(null);
  const [staffId, setStaffId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [charge, setCharge] = useState(!free && detail.bill.totalCents > 0);
  const [method, setMethod] = useState<'bar' | 'karte'>('bar');
  const cancel = useMutation({
    mutationFn: () => api.post<SessionDetail>(`/api/sessions/${sessionId}/cancel`, { reasonId, staffId, note: note || null, charge, paymentMethod: charge ? method : undefined }),
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ['floor'] });
      toast('Buchung storniert');
      if (charge && d.session.receipt_no) printReceipt(d, config.settings.business, 'receipt');
      onClose();
    },
    onError,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Buchung stornieren"
      footer={
        <>
          <Button onClick={onClose}>Zurück</Button>
          <Button variant="danger" onClick={() => cancel.mutate()} loading={cancel.isPending} disabled={!reasonId || (!staffId && activeStaff(config).length > 0)}>
            {charge ? `Stornieren & ${euro(detail.bill.totalCents)} kassieren` : 'Kostenlos stornieren'}
          </Button>
        </>
      }
    >
      <div className={clsx('mb-4 rounded-lg p-3 text-sm', free ? 'bg-emerald-500/10 text-emerald-200' : 'bg-amber-500/10 text-amber-200')}>
        Laufzeit {minutes} Min. –{' '}
        {free ? `innerhalb der kostenlosen Stornofrist (${detail.freeCancelMinutes} Min.).` : `die kostenlose Stornofrist (${detail.freeCancelMinutes} Min.) ist abgelaufen.`} Aktueller Stand:{' '}
        <b>{euro(detail.bill.totalCents)}</b>
      </div>
      <div className="mb-4">
        <StaffChoice config={config} value={staffId} onChange={setStaffId} />
      </div>
      <h3 className="label">Stornogrund</h3>
      <ChoiceGrid
        columns={2}
        value={reasonId}
        onChange={setReasonId}
        options={config.cancelReasons.filter((r) => r.active).map((r) => ({ value: r.id, label: r.label }))}
      />
      <Field label="Bemerkung (optional)" className="mt-4">
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {detail.bill.totalCents > 0 && (
        <div className="mt-4 space-y-3">
          <Toggle checked={charge} onChange={setCharge} label={`Bisherige Kosten verrechnen (${euro(detail.bill.totalCents)})`} />
          {charge && (
            <ChoiceGrid
              columns={2}
              value={method}
              onChange={setMethod}
              options={[
                { value: 'bar', label: 'Bar' },
                { value: 'karte', label: 'Karte' },
              ]}
            />
          )}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- Recent bookings

function RecentBookings({ tableId }: { tableId: number }) {
  const onError = useErrorToast();
  const { data } = useQuery({ queryKey: ['recent', tableId], queryFn: () => api.get<RecentBooking[]>(`/api/tables/${tableId}/recent`) });
  return (
    <section className="mt-6 border-t border-white/10 pt-4">
      <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Letzte Buchungen</h3>
      {!data ? (
        <Spinner />
      ) : data.length === 0 ? (
        <p className="text-sm text-slate-400">Noch keine Buchungen.</p>
      ) : (
        <ul className="space-y-2">
          {data.map((b) => (
            <li key={b.id} className="flex items-center gap-2 rounded-lg border border-white/10 p-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  {fmtDateTime(b.ended_at)} · {b.billed_minutes ?? 0} Min. · {euro(b.total_cents)}
                </div>
                <div className="truncate text-slate-400">
                  {b.member_name ?? b.customer_name ?? b.category_name} · {b.persons} Pers. ·{' '}
                  {b.status === 'cancelled' ? <Badge color="red">{statusLabel[b.status]}</Badge> : paymentLabel[b.payment_method ?? ''] ?? ''}
                  {b.receipt_no && ` · Nr. ${b.receipt_no}`}
                </div>
              </div>
              {b.receipt_no && (
                <Button size="sm" variant="ghost" onClick={() => reprintReceipt(b.id).catch(onError)} aria-label="Beleg drucken">
                  <Printer className="h-5 w-5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
