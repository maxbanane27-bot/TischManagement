import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, UserPlus } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useConfig, useDebounced, useIsAdmin } from '../lib/hooks';
import { euro, fmtDate, fmtDateTime, fmtDuration, isEmail, isoDate, statusLabel } from '../lib/format';
import type { Member } from '../lib/types';
import { Badge, Button, Empty, Field, Loading, Modal, PageHeader, sortRows, SortState, SortTh, Tabs, Toggle, useErrorToast, useToast } from '../components/ui';
import { MemberAvatar } from '../components/MemberPicker';
import { PhotoCapture } from '../components/PhotoCapture';

interface MemberDetail extends Member {
  rewardsAvailable: number;
  bonusHistory: { id: number; points: number; kind: string; note: string | null; created_at: string; receipt_no: number | null; created_by_name: string | null }[];
  sessions: { id: number; status: string; receipt_no: number | null; started_at: string; billed_minutes: number | null; total_cents: number | null; tables: string }[];
  totals: { visits: number; minutes: number; revenue: number };
}

type SortKey = 'name' | 'no' | 'club' | 'category' | 'phone' | 'email' | 'bonus' | 'visit';

const byText = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '', 'de', { sensitivity: 'base', numeric: true });
const byName = (a: Member, b: Member) => byText(a.last_name, b.last_name) || byText(a.first_name, b.first_name);
const SORTERS: Record<SortKey, (a: Member, b: Member) => number> = {
  name: byName,
  no: (a, b) => byText(a.member_no, b.member_no),
  club: (a, b) => byText(a.club_name, b.club_name) || byName(a, b),
  category: (a, b) => byText(a.category_name, b.category_name) || byName(a, b),
  phone: (a, b) => byText(a.phone, b.phone),
  email: (a, b) => byText(a.email, b.email),
  bonus: (a, b) => a.bonus_points - b.bonus_points,
  visit: (a, b) => (a.last_visit ?? '').localeCompare(b.last_visit ?? ''),
};
/** Empty values always go last. */
const isEmpty: Partial<Record<SortKey, (m: Member) => boolean>> = {
  no: (m) => !m.member_no,
  club: (m) => !m.club_name,
  phone: (m) => !m.phone,
  email: (m) => !m.email,
  visit: (m) => !m.last_visit,
};

export function MembersPage() {
  const { data: config } = useConfig();
  const [search, setSearch] = useState('');
  const [clubId, setClubId] = useState<number | ''>('');
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const q = useDebounced(search.trim());
  const { data: members } = useQuery({
    queryKey: ['members', q, clubId, showInactive],
    queryFn: () => api.get<Member[]>(`/api/members${qs({ search: q, clubId: clubId || undefined, all: showInactive || undefined })}`),
  });
  const [sort, setSort] = useState<SortState<SortKey> | null>(null);
  // default: by last name, as delivered by the server
  const rows = useMemo(() => members && sortRows(members, sort, SORTERS, isEmpty), [members, sort]);
  const th = (label: string, key: SortKey, align?: 'right') => <SortTh label={label} sortKey={key} sort={sort} onSort={setSort} align={align} />;

  return (
    <>
      <PageHeader
        title="Mitglieder"
        actions={
          <Button variant="primary" icon={<UserPlus className="h-5 w-5" />} onClick={() => setEditing('new')}>
            Neues Mitglied
          </Button>
        }
      >
        Mitglieder mit Foto zur schnellen Erkennung an der Kasse, inkl. Bonuspunkte.
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[260px] flex-1">
          <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
          <input className="input pl-10" placeholder="Name, Nummer, Telefon, Club …" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input w-auto" value={clubId} onChange={(e) => setClubId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Alle Clubs</option>
          {config?.clubs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <Toggle checked={showInactive} onChange={setShowInactive} label="Inaktive anzeigen" />
      </div>
      {!rows ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>Keine Mitglieder gefunden.</Empty>
      ) : (
        /* own scroll area limited to the screen height, so the column headers (sort buttons) stay visible */
        <div className="card overflow-auto" style={{ maxHeight: 'max(24rem, calc(100dvh - 15rem))' }}>
          <table className="table-std table-sticky [&_td]:align-middle">
            <thead>
              <tr>
                {th('Name', 'name')}
                {th('Nr.', 'no')}
                {th('Club', 'club')}
                {th('Kategorie', 'category')}
                {th('Telefon', 'phone')}
                {th('E-Mail', 'email')}
                {th('Bonus', 'bonus', 'right')}
                {th('Letzter Besuch', 'visit')}
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className="cursor-pointer" onClick={() => setEditing(m.id)}>
                  <td>
                    <div className="flex items-center gap-3">
                      <MemberAvatar member={m} size={44} />
                      {/* for the keyboard; the click bubbles up to the row */}
                      <button type="button" aria-haspopup="dialog" className="text-left text-base font-bold">
                        {m.first_name} {m.last_name}
                      </button>
                      {!m.active && <Badge color="red">inaktiv</Badge>}
                    </div>
                  </td>
                  <td className="num whitespace-nowrap">{m.member_no || '–'}</td>
                  <td>{m.club_name ?? '–'}</td>
                  <td>
                    <Badge color="slate" className="whitespace-nowrap">
                      <span className="h-2 w-2 rounded-full" style={{ background: m.category_color }} />
                      {m.category_name}
                    </Badge>
                  </td>
                  <td className="num whitespace-nowrap">{m.phone || '–'}</td>
                  <td className="max-w-[16rem] truncate">{m.email || '–'}</td>
                  <td className="num text-right font-semibold text-amber-300">{m.bonus_points}</td>
                  <td className="num whitespace-nowrap">{fmtDate(m.last_visit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing !== null && <MemberDialog id={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

export function MemberDialog({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data: config } = useConfig();
  const isAdmin = useIsAdmin();
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const [tab, setTab] = useState<'daten' | 'bonus' | 'besuche'>('daten');
  const { data: detail } = useQuery({ queryKey: ['member', id], queryFn: () => api.get<MemberDetail>(`/api/members/${id}`), enabled: id !== null });

  const [form, setForm] = useState({ memberNo: '', firstName: '', lastName: '', phone: '', email: '', birthday: '', birthdayMailConsent: false, categoryId: 0, clubId: 0, notes: '', active: true });
  // optional, but used for reservations: an incomplete address is framed red on the first attempt to save
  const emailOk = !form.email.trim() || isEmail(form.email);
  const [attempted, setAttempted] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoChanged, setPhotoChanged] = useState(false);

  useEffect(() => {
    if (detail) {
      setForm({
        memberNo: detail.member_no ?? '',
        firstName: detail.first_name,
        lastName: detail.last_name,
        phone: detail.phone ?? '',
        email: detail.email ?? '',
        birthday: detail.birthday ?? '',
        birthdayMailConsent: !!detail.birthday_mail_consent_at,
        categoryId: detail.customer_category_id,
        clubId: detail.club_id ?? 0,
        notes: detail.notes ?? '',
        active: detail.active,
      });
      setPhoto(detail.has_photo ? `/api/members/${detail.id}/photo?t=${Date.now()}` : null);
    } else if (id === null && config) {
      const memberCat = config.categories.find((c) => c.active && c.earns_bonus) ?? config.categories[0];
      setForm((f) => ({ ...f, categoryId: memberCat?.id ?? 0 }));
    }
  }, [detail, id, config]);

  const save = useMutation({
    mutationFn: async () => {
      const body = { ...form, clubId: form.clubId || null, memberNo: form.memberNo || null, birthday: form.birthday || null };
      const res = id === null ? await api.post<{ id: number }>('/api/members', body) : await api.put<{ id: number }>(`/api/members/${id}`, body);
      if (photoChanged) await api.put(`/api/members/${res.id}/photo`, { dataUrl: photo });
      return res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members'] });
      qc.invalidateQueries({ queryKey: ['member'] });
      toast('Mitglied gespeichert');
      onClose();
    },
    onError,
  });

  const [adjust, setAdjust] = useState({ points: '', note: '' });
  const adjustBonus = useMutation({
    mutationFn: () => api.post(`/api/members/${id}/bonus`, { points: Number(adjust.points), note: adjust.note }),
    onSuccess: () => {
      setAdjust({ points: '', note: '' });
      qc.invalidateQueries({ queryKey: ['member', id] });
      qc.invalidateQueries({ queryKey: ['members'] });
      toast('Punkte gebucht');
    },
    onError,
  });

  if (!config || (id !== null && !detail)) return null;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: k === 'categoryId' || k === 'clubId' ? Number(e.target.value) : e.target.value });

  return (
    <Modal
      open
      onClose={onClose}
      title={id === null ? 'Neues Mitglied' : `${detail!.first_name} ${detail!.last_name}`}
      size="lg"
      footer={
        tab === 'daten' && (
          <>
            <Button onClick={onClose}>Abbrechen</Button>
            <Button variant="primary" onClick={() => (emailOk ? save.mutate() : setAttempted(true))} loading={save.isPending} disabled={!form.firstName.trim() || !form.lastName.trim()}>
              Speichern
            </Button>
          </>
        )
      }
    >
      {id !== null && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'daten', label: 'Stammdaten' },
              { value: 'bonus', label: `Bonuspunkte (${detail!.bonus_points})` },
              { value: 'besuche', label: 'Besuche' },
            ]}
          />
          <div className="text-sm text-slate-400">
            {detail!.totals.visits} Besuche · {fmtDuration(detail!.totals.minutes)} · {euro(detail!.totals.revenue)}
          </div>
        </div>
      )}

      {tab === 'daten' && (
        <div className="grid gap-5 md:grid-cols-[200px_1fr]">
          <PhotoCapture
            current={photo}
            onChange={(p) => {
              setPhoto(p);
              setPhotoChanged(true);
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vorname">
              <input className="input" value={form.firstName} onChange={set('firstName')} autoFocus={id === null} />
            </Field>
            <Field label="Nachname">
              <input className="input" value={form.lastName} onChange={set('lastName')} />
            </Field>
            <Field label="Mitgliedsnummer">
              <input className="input" value={form.memberNo} onChange={set('memberNo')} />
            </Field>
            <Field label="Kundenkategorie (Tarif)">
              <select className="input" value={form.categoryId} onChange={set('categoryId')}>
                {config.categories
                  .filter((c) => c.active || c.id === form.categoryId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.earns_bonus ? ' ★' : ''}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Club">
              <select className="input" value={form.clubId} onChange={set('clubId')}>
                <option value={0}>– kein Club –</option>
                {config.clubs
                  .filter((c) => c.active || c.id === form.clubId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Telefon">
              <input className="input" type="tel" value={form.phone} onChange={set('phone')} />
            </Field>
            <Field label="Geburtsdatum">
              <input className="input" type="date" min="1900-01-01" max={isoDate()} value={form.birthday} onChange={set('birthday')} />
            </Field>
            <Field
              label={
                <span className="flex">
                  E-Mail
                  {!emailOk && <span className="ml-auto text-amber-300">noch nicht vollständig</span>}
                </span>
              }
              hint="Wird bei Reservierungen für dieses Mitglied verwendet"
            >
              <input className="input" type="email" maxLength={120} aria-invalid={(attempted && !emailOk) || undefined} value={form.email} onChange={set('email')} />
            </Field>
            <label className="flex min-h-[44px] cursor-pointer select-none items-start gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 sm:col-span-2">
              <input
                type="checkbox"
                className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer accent-gold-500"
                checked={form.birthdayMailConsent}
                onChange={(e) => setForm({ ...form, birthdayMailConsent: e.target.checked })}
              />
              <span>
                <span className="block text-[15px] text-slate-200">Mitglied stimmt zu, zum Geburtstag einen Gutschein per E-Mail zu erhalten</span>
                {form.birthdayMailConsent && (!form.birthday || !form.email.trim()) ? (
                  <span className="block text-sm text-amber-300">
                    Dafür fehlt noch: {[!form.birthday && 'Geburtsdatum', !form.email.trim() && 'E-Mail'].filter(Boolean).join(' und ')}
                  </span>
                ) : (
                  form.birthdayMailConsent &&
                  detail?.birthday_mail_consent_at && <span className="block text-sm text-slate-400">Zugestimmt am {fmtDate(detail.birthday_mail_consent_at)}</span>
                )}
              </span>
            </label>
            <Field label="Notiz" className="sm:col-span-2">
              <textarea className="input" rows={2} value={form.notes} onChange={set('notes')} />
            </Field>
            {isAdmin && id !== null && (
              <div className="sm:col-span-2">
                <Toggle checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label="Mitglied aktiv" />
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'bonus' && detail && (
        <div>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-amber-500/10 p-4">
              <div className="text-sm text-amber-200">Punktestand</div>
              <div className="num text-3xl font-black text-amber-200">{detail.bonus_points}</div>
            </div>
            <div className="rounded-xl bg-emerald-500/10 p-4 sm:col-span-2">
              <div className="text-sm text-emerald-200">Einlösbar</div>
              <div className="text-xl font-bold text-emerald-200">
                {detail.rewardsAvailable > 0
                  ? `${detail.rewardsAvailable} × ${config.settings.bonus.redeemMinutes} Freiminuten`
                  : `Noch ${config.settings.bonus.redeemThresholdPoints - (detail.bonus_points % config.settings.bonus.redeemThresholdPoints)} Punkte bis zur nächsten Belohnung`}
              </div>
            </div>
          </div>
          {isAdmin && (
            <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border border-white/10 p-3">
              <Field label="Punkte (+/−)" className="w-32">
                <input className="input" type="number" value={adjust.points} onChange={(e) => setAdjust({ ...adjust, points: e.target.value })} />
              </Field>
              <Field label="Begründung" className="min-w-[200px] flex-1">
                <input className="input" value={adjust.note} onChange={(e) => setAdjust({ ...adjust, note: e.target.value })} />
              </Field>
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => adjustBonus.mutate()} loading={adjustBonus.isPending} disabled={!Number(adjust.points) || !adjust.note.trim()}>
                Korrektur buchen
              </Button>
            </div>
          )}
          <table className="table-std">
            <thead>
              <tr>
                <th>Datum</th>
                <th>Art</th>
                <th>Info</th>
                <th className="text-right">Punkte</th>
              </tr>
            </thead>
            <tbody>
              {detail.bonusHistory.map((b) => (
                <tr key={b.id}>
                  <td className="whitespace-nowrap">{fmtDateTime(b.created_at)}</td>
                  <td>
                    <Badge color={b.kind === 'earn' ? 'green' : b.kind === 'redeem' ? 'gold' : 'slate'}>
                      {b.kind === 'earn' ? 'Gutschrift' : b.kind === 'redeem' ? 'Eingelöst' : 'Korrektur'}
                    </Badge>
                  </td>
                  <td>
                    {b.note}
                    {b.receipt_no && <span className="text-slate-400"> · Beleg {b.receipt_no}</span>}
                    {b.created_by_name && <span className="text-slate-400"> · {b.created_by_name}</span>}
                  </td>
                  <td className={`num text-right font-bold ${b.points < 0 ? 'text-red-400' : 'text-emerald-300'}`}>
                    {b.points > 0 ? '+' : ''}
                    {b.points}
                  </td>
                </tr>
              ))}
              {detail.bonusHistory.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-slate-400">
                    Noch keine Punkte.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'besuche' && detail && (
        <table className="table-std">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Tisch</th>
              <th>Dauer</th>
              <th className="text-right">Betrag</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {detail.sessions.map((s) => (
              <tr key={s.id}>
                <td>{fmtDate(s.started_at)}</td>
                <td>{s.tables}</td>
                <td>{s.billed_minutes ?? '–'} Min.</td>
                <td className="num text-right">{s.total_cents !== null ? euro(s.total_cents) : '–'}</td>
                <td>
                  <Badge color={s.status === 'finished' ? 'green' : s.status === 'running' ? 'amber' : 'red'}>{statusLabel[s.status]}</Badge>
                </td>
              </tr>
            ))}
            {detail.sessions.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 text-center text-slate-400">
                  Noch keine Besuche.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
