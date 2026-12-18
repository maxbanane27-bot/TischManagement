import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Star, Trophy, Users } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useIsAdmin } from '../lib/hooks';
import { euro, fmtDuration } from '../lib/format';
import type { Member } from '../lib/types';
import { Badge, Button, Empty, Field, Loading, Modal, PageHeader, Tabs, Toggle, useErrorToast, useToast } from '../components/ui';
import { MemberAvatar } from '../components/MemberPicker';
import { MemberDialog } from './MembersPage';

interface Club {
  id: number;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  active: boolean;
  member_count: number;
  bonus_points: number;
}

export function ClubsPage() {
  const isAdmin = useIsAdmin();
  const { data: clubs } = useQuery({ queryKey: ['clubs'], queryFn: () => api.get<Club[]>('/api/clubs') });
  const [open, setOpen] = useState<number | null>(null);
  const [edit, setEdit] = useState<Club | 'new' | null>(null);
  const [filter, setFilter] = useState('');

  const list = (clubs ?? []).filter((c) => c.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <PageHeader
        title="Clubs"
        actions={
          isAdmin && (
            <Button variant="primary" icon={<Plus className="h-5 w-5" />} onClick={() => setEdit('new')}>
              Neuer Club
            </Button>
          )
        }
      >
        Clubs mit ihren Mitgliedern und gesammelten Bonuspunkten.
      </PageHeader>
      <div className="relative mb-4 max-w-md">
        <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
        <input className="input pl-10" placeholder="Club suchen …" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      {!clubs ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty>Noch keine Clubs angelegt.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((c) => (
            <button key={c.id} onClick={() => setOpen(c.id)} className="card card-link p-4 text-left">
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gold-500/20 text-amber-200">
                  <Trophy className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-lg font-bold">{c.name}</div>
                  <div className="text-sm text-slate-400">{c.contact_person ?? '–'}</div>
                </div>
                {!c.active && <Badge color="red">inaktiv</Badge>}
              </div>
              <div className="mt-3 flex gap-5 text-sm">
                <span className="flex items-center gap-1 text-slate-200">
                  <Users className="h-4 w-4" /> {c.member_count} Mitglieder
                </span>
                <span className="flex items-center gap-1 font-semibold text-amber-300">
                  <Star className="h-4 w-4" /> {c.bonus_points} Punkte
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
      {open !== null && <ClubDetail id={open} onClose={() => setOpen(null)} onEdit={(c) => { setOpen(null); setEdit(c); }} />}
      {edit !== null && <ClubForm club={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function ClubDetail({ id, onClose, onEdit }: { id: number; onClose: () => void; onEdit: (c: Club) => void }) {
  const isAdmin = useIsAdmin();
  const [member, setMember] = useState<number | null>(null);
  const [year, setYear] = useState<string>('all');
  const { data } = useQuery({
    queryKey: ['club', id, year],
    queryFn: () =>
      api.get<Club & { members: Member[]; totals: { visits: number; minutes: number; revenue: number }; years: number[] }>(
        `/api/clubs/${id}${qs({ year: year === 'all' ? undefined : year })}`,
      ),
    placeholderData: (prev) => prev, // keep the figures on screen while switching years
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={data?.name ?? 'Club'}
      size="lg"
      footer={isAdmin && data && <Button onClick={() => onEdit(data)}>Club bearbeiten</Button>}
    >
      {!data ? (
        <Loading />
      ) : (
        <>
          {data.years.length > 0 && (
            <div className="mb-3">
              <Tabs
                value={year}
                onChange={setYear}
                tabs={[{ value: 'all', label: 'Gesamt' }, ...data.years.map((y) => ({ value: String(y), label: String(y) }))]}
              />
            </div>
          )}
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Info label="Besuche" value={String(data.totals.visits)} />
            <Info label="Spielzeit" value={fmtDuration(data.totals.minutes)} />
            <Info label="Umsatz" value={euro(data.totals.revenue)} />
          </div>
          {(data.contact_person || data.phone || data.email) && (
            <p className="mb-4 text-sm text-slate-300">
              Kontakt: {[data.contact_person, data.phone, data.email].filter(Boolean).join(' · ')}
            </p>
          )}
          <h3 className="mb-2 font-bold">
            Mitglieder & Bonuspunkte <span className="text-sm font-normal text-slate-400">(aktueller Stand)</span>
          </h3>
          {data.members.length === 0 ? (
            <Empty>Keine Mitglieder zugeordnet. Mitglieder werden unter „Mitglieder“ einem Club zugewiesen.</Empty>
          ) : (
            <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
              {data.members.map((m) => (
                <li key={m.id}>
                  <button className="flex w-full items-center gap-3 p-2 text-left hover:bg-white/5" onClick={() => setMember(m.id)}>
                    <MemberAvatar member={m} size={44} />
                    <div className="flex-1">
                      <div className="font-semibold">
                        {m.first_name} {m.last_name}
                      </div>
                      <div className="text-sm text-slate-400">{m.member_no ?? m.category_name}</div>
                    </div>
                    <span className="flex items-center gap-1 font-bold text-amber-300">
                      <Star className="h-4 w-4" /> {m.bonus_points}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {member !== null && <MemberDialog id={member} onClose={() => setMember(null)} />}
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat p-3">
      <div className="stat-label">{label}</div>
      <div className="num text-xl font-bold">{value}</div>
    </div>
  );
}

function ClubForm({ club, onClose }: { club: Club | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const [f, setF] = useState({
    name: club?.name ?? '',
    contactPerson: club?.contact_person ?? '',
    phone: club?.phone ?? '',
    email: club?.email ?? '',
    notes: club?.notes ?? '',
    active: club?.active ?? true,
  });
  const save = useMutation({
    mutationFn: () => (club ? api.put(`/api/clubs/${club.id}`, f) : api.post('/api/clubs', f)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['clubs'] });
      qc.invalidateQueries({ queryKey: ['config'] });
      toast('Club gespeichert');
      onClose();
    },
    onError,
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open
      onClose={onClose}
      title={club ? 'Club bearbeiten' : 'Neuer Club'}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!f.name.trim()}>
            Speichern
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2">
          <input className="input" value={f.name} onChange={set('name')} autoFocus />
        </Field>
        <Field label="Ansprechperson">
          <input className="input" value={f.contactPerson} onChange={set('contactPerson')} />
        </Field>
        <Field label="Telefon">
          <input className="input" value={f.phone} onChange={set('phone')} />
        </Field>
        <Field label="E-Mail" className="sm:col-span-2">
          <input className="input" value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Notiz" className="sm:col-span-2">
          <textarea className="input" rows={2} value={f.notes} onChange={set('notes')} />
        </Field>
        {club && <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Club aktiv" />}
      </div>
    </Modal>
  );
}
