import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useConfig } from '../lib/hooks';
import { centsToInput, euro, parseEuro } from '../lib/format';
import type { Config, ReservationKind, Settings } from '../lib/types';
import { Badge, Button, Confirm, Field, Loading, Modal, PageHeader, Stepper, Tabs, Toggle, useErrorToast, useToast } from '../components/ui';
import { KindArt } from '../components/ReservationKinds';
import { OpeningAdmin } from '../components/OpeningAdmin';

type TabKey = 'tische' | 'plaetze' | 'team' | 'tarife' | 'kategorien' | 'zubehoer' | 'storno' | 'bonus' | 'oeffnung' | 'benutzer' | 'betrieb';

export function AdminPage() {
  const [tab, setTab] = useState<TabKey>('tische');
  const { data: config } = useConfig();
  return (
    <>
      <PageHeader title="Verwaltung">Stammdaten, Tarife, Bonusprogramm, Öffnungszeiten und Benutzer.</PageHeader>
      <div className="mb-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'tische', label: 'Räume & Tische' },
            { value: 'plaetze', label: 'Dart & Gastro' },
            { value: 'tarife', label: 'Tarife' },
            { value: 'kategorien', label: 'Kundenkategorien' },
            { value: 'zubehoer', label: 'Zubehör' },
            { value: 'storno', label: 'Stornogründe' },
            { value: 'team', label: 'Theken-Team' },
            { value: 'bonus', label: 'Bonusprogramm' },
            { value: 'oeffnung', label: 'Öffnungszeiten' },
            { value: 'benutzer', label: 'Benutzer' },
            { value: 'betrieb', label: 'Betrieb & Abrechnung' },
          ]}
        />
      </div>
      {!config ? (
        <Loading />
      ) : (
        <>
          {tab === 'tische' && <TablesAdmin config={config} />}
          {tab === 'plaetze' && <PlacesAdmin config={config} />}
          {tab === 'tarife' && <TariffsAdmin config={config} />}
          {tab === 'kategorien' && (
            <Crud
              title="Kundenkategorien"
              path="categories"
              rows={config.categories}
              fields={[
                { key: 'name', col: 'name', label: 'Name', type: 'text' },
                { key: 'description', col: 'description', label: 'Beschreibung', type: 'text' },
                { key: 'color', col: 'color', label: 'Farbe', type: 'color' },
                { key: 'earnsBonus', col: 'earns_bonus', label: 'Sammelt Bonuspunkte', type: 'bool' },
                { key: 'isDefault', col: 'is_default', label: 'Standard bei Tischstart', type: 'bool' },
                { key: 'sortOrder', col: 'sort_order', label: 'Reihenfolge', type: 'number' },
                { key: 'active', col: 'active', label: 'Aktiv', type: 'bool' },
              ]}
              hint="Für jede Kategorie werden unter „Tarife“ die Preise je Tischtyp festgelegt."
            />
          )}
          {tab === 'zubehoer' && (
            <Crud
              title="Zubehör"
              path="accessories"
              rows={config.accessories}
              fields={[
                { key: 'name', col: 'name', label: 'Bezeichnung', type: 'text' },
                { key: 'priceCents', col: 'price_cents', label: 'Preis pro Nutzung', type: 'euro' },
                { key: 'isCue', col: 'is_cue', label: 'Ist ein Queue (zählt zum Queue-Limit)', type: 'bool' },
                { key: 'sortOrder', col: 'sort_order', label: 'Reihenfolge', type: 'number' },
                { key: 'active', col: 'active', label: 'Aktiv', type: 'bool' },
              ]}
              hint={`Maximal ${config.settings.billing.maxCues} Queues pro Tisch (einstellbar unter „Betrieb & Abrechnung“).`}
            />
          )}
          {tab === 'storno' && (
            <Crud
              title="Stornogründe"
              path="cancel-reasons"
              rows={config.cancelReasons}
              fields={[
                { key: 'label', col: 'label', label: 'Grund', type: 'text' },
                { key: 'sortOrder', col: 'sort_order', label: 'Reihenfolge', type: 'number' },
                { key: 'active', col: 'active', label: 'Aktiv', type: 'bool' },
              ]}
            />
          )}
          {tab === 'team' && (
            <Crud
              title="Theken-Team"
              path="staff"
              rows={config.staff}
              fields={[
                { key: 'name', col: 'name', label: 'Name', type: 'text' },
                { key: 'sortOrder', col: 'sort_order', label: 'Reihenfolge', type: 'number' },
                { key: 'active', col: 'active', label: 'Aktiv', type: 'bool' },
              ]}
              hint="Diese Namen stehen beim Stornieren eines laufenden Tisches zur Auswahl und werden mit der Stornierung gespeichert. Es sind keine Logins – diese finden Sie unter „Benutzer“. Wer nicht mehr im Team ist: auf inaktiv setzen."
            />
          )}
          {tab === 'bonus' && <BonusAdmin settings={config.settings} />}
          {tab === 'oeffnung' && <OpeningAdmin />}
          {tab === 'benutzer' && <UsersAdmin />}
          {tab === 'betrieb' && <BusinessAdmin settings={config.settings} />}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- generic CRUD

interface FieldDef {
  key: string;
  col: string;
  label: string;
  type: 'text' | 'number' | 'euro' | 'bool' | 'color' | 'select';
  options?: { value: number | string; label: string }[];
}

function Crud({ title, path, rows, fields, hint }: { title: string; path: string; rows: any[]; fields: FieldDef[]; hint?: string }) {
  const [edit, setEdit] = useState<any | null>(null);
  const [del, setDel] = useState<any | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const remove = useMutation({
    mutationFn: (id: number) => api.del(`/api/admin/${path}/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config'] });
      toast('Gelöscht');
      setDel(null);
    },
    onError: (e) => {
      onError(e);
      setDel(null);
    },
  });
  const nameField = fields[0];
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{title}</h2>
          {hint && <p className="text-sm text-slate-400">{hint}</p>}
        </div>
        <Button variant="primary" icon={<Plus className="h-5 w-5" />} onClick={() => setEdit({})}>
          Neu
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="table-std">
          <thead>
            <tr>
              {fields.map((f) => (
                <th key={f.key}>{f.label}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                {fields.map((f) => (
                  <td key={f.key}>
                    {f.type === 'bool' ? (
                      r[f.col] ? <Badge color="green">ja</Badge> : <span className="text-slate-500">nein</span>
                    ) : f.type === 'euro' ? (
                      euro(r[f.col])
                    ) : f.type === 'color' ? (
                      <span className="inline-block h-5 w-8 rounded" style={{ background: r[f.col] }} />
                    ) : f.type === 'select' ? (
                      f.options?.find((o) => o.value === r[f.col])?.label
                    ) : (
                      r[f.col]
                    )}
                  </td>
                ))}
                <td className="whitespace-nowrap text-right">
                  <Button size="sm" variant="ghost" onClick={() => setEdit(r)} aria-label="Bearbeiten">
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" className="text-red-400" onClick={() => setDel(r)} aria-label="Löschen">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <CrudForm path={path} row={edit} fields={fields} title={title} onClose={() => setEdit(null)} />}
      <Confirm
        open={!!del}
        title="Löschen?"
        text={`„${del?.[nameField.col]}“ wirklich löschen? Wenn der Eintrag bereits verwendet wurde, bitte stattdessen deaktivieren.`}
        confirmLabel="Löschen"
        danger
        onConfirm={() => remove.mutate(del.id)}
        onClose={() => setDel(null)}
      />
    </section>
  );
}

function CrudForm({ path, row, fields, title, onClose }: { path: string; row: any; fields: FieldDef[]; title: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const [v, setV] = useState<Record<string, any>>(() => {
    const init: Record<string, any> = {};
    for (const f of fields) {
      const cur = row[f.col];
      init[f.key] = f.type === 'euro' ? centsToInput(cur ?? 0) : f.type === 'bool' ? (cur ?? (f.key === 'active')) : f.type === 'color' ? (cur ?? '#64748b') : f.type === 'number' ? (cur ?? 0) : (cur ?? f.options?.[0]?.value ?? '');
    }
    return init;
  });
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, any> = {};
      for (const f of fields) {
        if (f.type === 'euro') {
          const c = parseEuro(String(v[f.key]));
          if (c === null) throw new Error(`${f.label}: ungültiger Betrag`);
          body[f.key] = c;
        } else if (f.type === 'number' || f.type === 'select') body[f.key] = Number(v[f.key]);
        else body[f.key] = v[f.key];
      }
      return row.id ? api.put(`/api/admin/${path}/${row.id}`, body) : api.post(`/api/admin/${path}`, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config'] });
      qc.invalidateQueries({ queryKey: ['floor'] });
      toast('Gespeichert');
      onClose();
    },
    onError,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`${title}: ${row.id ? 'bearbeiten' : 'neu'}`}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending}>
            Speichern
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {fields.map((f) =>
          f.type === 'bool' ? (
            <div key={f.key}>
              <Toggle checked={!!v[f.key]} onChange={(b) => setV({ ...v, [f.key]: b })} label={f.label} />
            </div>
          ) : (
            <Field key={f.key} label={f.label}>
              {f.type === 'select' ? (
                <select className="input" value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}>
                  {f.options!.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === 'color' ? (
                <input type="color" className="h-11 w-20 rounded-lg border border-white/20" value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
              ) : (
                <div className="relative">
                  <input
                    className="input"
                    type={f.type === 'number' ? 'number' : 'text'}
                    inputMode={f.type === 'euro' ? 'decimal' : undefined}
                    value={v[f.key] ?? ''}
                    onChange={(e) => setV({ ...v, [f.key]: e.target.value })}
                  />
                  {f.type === 'euro' && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">€</span>}
                </div>
              )}
            </Field>
          ),
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Rooms & tables

function TablesAdmin({ config }: { config: Config }) {
  const roomOptions = config.rooms.map((r) => ({ value: r.id, label: r.name }));
  const typeOptions = config.tableTypes.map((t) => ({ value: t.id, label: t.name }));
  return (
    <div className="space-y-5">
      <p className="rounded-xl bg-white/10 p-3 text-sm text-brand-200">
        Position, Drehung und Größe der Tische im Raumplan stellen Sie direkt auf der Seite <b>Tische</b> über <b>„Layout bearbeiten“</b> ein.
      </p>
      <Crud
        title="Tische"
        path="tables"
        rows={config.tables}
        fields={[
          { key: 'number', col: 'number', label: 'Nummer', type: 'number' },
          { key: 'roomId', col: 'room_id', label: 'Raum', type: 'select', options: roomOptions },
          { key: 'tableTypeId', col: 'table_type_id', label: 'Tischtyp', type: 'select', options: typeOptions },
          { key: 'note', col: 'note', label: 'Notiz', type: 'text' },
          { key: 'active', col: 'active', label: 'Aktiv (nicht gesperrt)', type: 'bool' },
        ]}
        hint="Neue Tische erscheinen in der Raummitte und können dann im Layout verschoben werden."
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Crud
          title="Räume"
          path="rooms"
          rows={config.rooms}
          fields={[
            { key: 'name', col: 'name', label: 'Name', type: 'text' },
            { key: 'sortOrder', col: 'sort_order', label: 'Reihenfolge', type: 'number' },
            { key: 'active', col: 'active', label: 'Aktiv', type: 'bool' },
          ]}
        />
        <Crud
          title="Tischtypen"
          path="table-types"
          rows={config.tableTypes}
          fields={[
            { key: 'name', col: 'name', label: 'Name', type: 'text' },
            { key: 'kind', col: 'kind', label: 'Darstellung', type: 'select', options: [{ value: 'pool', label: 'Pool-Billard' }, { value: 'snooker', label: 'Snooker' }] },
            { key: 'sortOrder', col: 'sort_order', label: 'Reihenfolge', type: 'number' },
            { key: 'active', col: 'active', label: 'Aktiv', type: 'bool' },
          ]}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Dart boards & tables to sit at

function PlacesAdmin({ config }: { config: Config }) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const count = (kind: ReservationKind) => config.places.filter((p) => p.kind === kind && p.active).length;
  const [n, setN] = useState({ dart: count('dart'), gastro: count('gastro') });
  const save = useMutation({
    mutationFn: () => api.put('/api/admin/places', n),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config'] });
      toast('Plätze gespeichert');
    },
    onError,
  });
  return (
    <section className="card max-w-3xl p-5">
      <h2 className="mb-1 text-lg font-bold">Dart & Gastro</h2>
      <p className="mb-4 text-sm text-slate-400">
        Diese Plätze können nur reserviert werden. Sie erscheinen im Reservierungskalender, aber nicht im Raumplan, bei den Tarifen oder in der Abrechnung.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {([['dart', 'Anzahl Dart-Plätze'], ['gastro', 'Anzahl Gastro-Tische']] as const).map(([kind, label]) => (
          <div key={kind} className="flex items-center gap-4 rounded-xl bg-white/5 p-3">
            <div className="w-32 shrink-0 overflow-hidden rounded-lg">
              <KindArt kind={kind} />
            </div>
            <div>
              <span className="label">{label}</span>
              <Stepper value={n[kind]} onChange={(v) => setN({ ...n, [kind]: v })} min={0} max={50} label={label} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="primary" icon={<Save className="h-5 w-5" />} loading={save.isPending} onClick={() => save.mutate()}>
          Speichern
        </Button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Tariffs matrix

function TariffsAdmin({ config }: { config: Config }) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const key = (c: number, t: number) => `${c}-${t}`;
  const [vals, setVals] = useState<Record<string, string>>({});
  const [monitored, setMonitored] = useState<number[]>([]);
  useEffect(() => {
    const v: Record<string, string> = {};
    for (const c of config.categories) for (const t of config.tableTypes) {
      const p = config.tariffs.find((x) => x.customer_category_id === c.id && x.table_type_id === t.id);
      v[key(c.id, t.id)] = p ? centsToInput(p.price_per_hour_cents) : '';
    }
    setVals(v);
    setMonitored(config.categories.filter((c) => c.monitored).map((c) => c.id));
  }, [config]);
  const save = useMutation({
    mutationFn: () => {
      const rows = [];
      for (const c of config.categories) for (const t of config.tableTypes) {
        const raw = vals[key(c.id, t.id)] ?? '';
        const cents = raw.trim() === '' ? null : parseEuro(raw);
        if (raw.trim() !== '' && cents === null) throw new Error(`Ungültiger Preis bei ${c.name} / ${t.name}`);
        rows.push({ categoryId: c.id, tableTypeId: t.id, priceCents: cents });
      }
      return api.put('/api/admin/tariffs', { prices: rows, monitored });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config'] });
      toast('Tarife gespeichert');
    },
    onError,
  });
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold">Tarife (Preis pro Stunde, brutto)</h2>
          <p className="text-sm text-slate-400">
            Abrechnung minutengenau{config.settings.billing.incrementMinutes > 1 ? `, aufgerundet auf ${config.settings.billing.incrementMinutes} Min.` : ''}. Leeres Feld = kein Tarif (Start nicht möglich). Änderungen gelten für neu gestartete Tische.
            <br />
            Überwachter Tarif: Stornierungen werden im Tagesabschluss unter „Stornierungen nach Tarif“ eigens zusammengefasst.
          </p>
        </div>
        <Button variant="primary" icon={<Save className="h-5 w-5" />} onClick={() => save.mutate()} loading={save.isPending}>
          Speichern
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="table-std">
          <thead>
            <tr>
              <th>Kundenkategorie</th>
              {config.tableTypes.map((t) => (
                <th key={t.id}>{t.name}</th>
              ))}
              <th>Überwachter Tarif</th>
            </tr>
          </thead>
          <tbody>
            {config.categories.map((c) => (
              <tr key={c.id} className={c.active ? undefined : 'opacity-50'}>
                <td className="font-semibold">
                  <span className="mr-2 inline-block h-3 w-3 rounded-full" style={{ background: c.color }} />
                  {c.name}
                </td>
                {config.tableTypes.map((t) => (
                  <td key={t.id}>
                    <div className="relative w-36">
                      <input
                        className="input pr-14 text-right"
                        inputMode="decimal"
                        value={vals[key(c.id, t.id)] ?? ''}
                        onChange={(e) => setVals({ ...vals, [key(c.id, t.id)]: e.target.value })}
                        aria-label={`Preis ${c.name} ${t.name}`}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">€/h</span>
                    </div>
                  </td>
                ))}
                <td>
                  <span className="flex h-11 items-center">
                    <Toggle
                      checked={monitored.includes(c.id)}
                      onChange={(v) => setMonitored(v ? [...monitored, c.id] : monitored.filter((id) => id !== c.id))}
                      label={<span className="sr-only">Überwachter Tarif {c.name}</span>}
                    />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Settings forms

function useSaveSetting(key: keyof Settings) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (value: unknown) => api.put(`/api/admin/settings/${key}`, value),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config'] });
      toast('Einstellungen gespeichert');
    },
    onError,
  });
}

function NumField({ label, value, onChange, hint, step }: { label: string; value: number; onChange: (v: number) => void; hint?: string; step?: number }) {
  return (
    <Field label={label} hint={hint}>
      <input className="input" type="number" step={step ?? 1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </Field>
  );
}

function BonusAdmin({ settings }: { settings: Settings }) {
  const [b, setB] = useState(settings.bonus);
  const save = useSaveSetting('bonus');
  return (
    <section className="card max-w-3xl p-5">
      <h2 className="mb-1 text-lg font-bold">Bonusprogramm</h2>
      <p className="mb-4 text-sm text-slate-400">
        Mitglieder in Kategorien mit „Sammelt Bonuspunkte“ erhalten Punkte für bezahlte Spielzeit. Ab der Schwelle können Punkte an der Kasse gegen Freiminuten eingelöst werden.
      </p>
      <div className="mb-4">
        <Toggle checked={b.enabled} onChange={(v) => setB({ ...b, enabled: v })} label="Bonusprogramm aktiv" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumField label="Punkte pro Spielstunde" value={b.pointsPerHour} step={0.5} onChange={(v) => setB({ ...b, pointsPerHour: v })} hint="anteilig, abgerundet" />
        <NumField label="Punkte pro Besuch (zusätzlich)" value={b.pointsPerSession} onChange={(v) => setB({ ...b, pointsPerSession: v })} />
        <NumField label="Punkte für eine Belohnung" value={b.redeemThresholdPoints} onChange={(v) => setB({ ...b, redeemThresholdPoints: v })} />
        <NumField label="Freiminuten pro Belohnung" value={b.redeemMinutes} onChange={(v) => setB({ ...b, redeemMinutes: v })} />
      </div>
      <p className="mt-4 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-200">
        Beispiel: 2 Std. spielen = {Math.floor(2 * b.pointsPerHour) + b.pointsPerSession} Punkte. Nach {b.redeemThresholdPoints} Punkten gibt es {b.redeemMinutes} Minuten gratis
        {b.pointsPerHour > 0 && ` (≈ alle ${Math.ceil(b.redeemThresholdPoints / b.pointsPerHour)} Spielstunden)`}.
      </p>
      <div className="mt-4 flex justify-end">
        <Button variant="primary" icon={<Save className="h-5 w-5" />} loading={save.isPending} onClick={() => save.mutate(b)}>
          Speichern
        </Button>
      </div>
    </section>
  );
}

function BusinessAdmin({ settings }: { settings: Settings }) {
  const [biz, setBiz] = useState(settings.business);
  const [bill, setBill] = useState(settings.billing);
  const saveBiz = useSaveSetting('business');
  const saveBill = useSaveSetting('billing');
  const t = (k: keyof typeof biz) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setBiz({ ...biz, [k]: e.target.value });
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="card p-5">
        <h2 className="mb-4 text-lg font-bold">Betriebsdaten (Belegkopf)</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><input className="input" value={biz.name} onChange={t('name')} /></Field>
          <Field label="Adresse" className="sm:col-span-2"><input className="input" value={biz.address} onChange={t('address')} /></Field>
          <Field label="Telefon"><input className="input" value={biz.phone} onChange={t('phone')} /></Field>
          <Field label="E-Mail"><input className="input" value={biz.email} onChange={t('email')} /></Field>
          <Field label="UID-Nummer"><input className="input" value={biz.uid} onChange={t('uid')} /></Field>
          <Field label="Belegfußzeile" className="sm:col-span-2"><textarea className="input" rows={2} value={biz.receiptFooter} onChange={t('receiptFooter')} /></Field>
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" icon={<Save className="h-5 w-5" />} loading={saveBiz.isPending} onClick={() => saveBiz.mutate(biz)}>Speichern</Button>
        </div>
      </section>
      <section className="card p-5">
        <h2 className="mb-4 text-lg font-bold">Abrechnung & Regeln</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <NumField label="Abrechnungstakt (Minuten)" value={bill.incrementMinutes} onChange={(v) => setBill({ ...bill, incrementMinutes: v })} hint="1 = minutengenau; 15 = auf ¼ Std. aufrunden" />
          <NumField label="Mindestspielzeit (Minuten)" value={bill.minimumMinutes} onChange={(v) => setBill({ ...bill, minimumMinutes: v })} />
          <NumField label="MwSt.-Satz (%)" value={bill.vatPercent} step={0.1} onChange={(v) => setBill({ ...bill, vatPercent: v })} />
          <NumField label="Max. Queues pro Tisch" value={bill.maxCues} onChange={(v) => setBill({ ...bill, maxCues: v })} />
          <NumField label="Kostenlose Stornofrist (Minuten)" value={bill.freeCancelMinutes} onChange={(v) => setBill({ ...bill, freeCancelMinutes: v })} />
          <NumField label="Tageswechsel um (Uhr)" value={bill.dayChangeHour} onChange={(v) => setBill({ ...bill, dayChangeHour: v })} hint="Buchungen vor dieser Uhrzeit zählen zum Vortag" />
          <NumField label="Reservierung vorher anzeigen (Min.)" value={bill.reservationLeadMinutes} onChange={(v) => setBill({ ...bill, reservationLeadMinutes: v })} />
          <NumField label="Standarddauer Reservierung (Min.)" value={bill.reservationDefaultMinutes} onChange={(v) => setBill({ ...bill, reservationDefaultMinutes: v })} />
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" icon={<Save className="h-5 w-5" />} loading={saveBill.isPending} onClick={() => saveBill.mutate(bill)}>Speichern</Button>
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- Users

const roleLabel = { admin: 'Administrator', desk: 'Theke', display: 'Kundenbildschirm' } as const;

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  role: keyof typeof roleLabel;
  active: boolean;
}

function UsersAdmin() {
  const { data } = useQuery({ queryKey: ['users'], queryFn: () => api.get<UserRow[]>('/api/admin/users') });
  const [edit, setEdit] = useState<UserRow | 'new' | null>(null);
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold">Benutzer</h2>
          <p className="text-sm text-slate-400">Theke: Tische starten, abrechnen, reservieren, Mitglieder erfassen. Administrator: zusätzlich Verwaltung und Statistik. Kundenbildschirm: zeigt Kunden nur Tarife und ihre Rechnung.</p>
        </div>
        <Button variant="primary" icon={<Plus className="h-5 w-5" />} onClick={() => setEdit('new')}>
          Neuer Benutzer
        </Button>
      </div>
      {!data ? (
        <Loading />
      ) : (
        <table className="table-std">
          <thead>
            <tr>
              <th>Benutzername</th>
              <th>Name</th>
              <th>Rolle</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((u) => (
              <tr key={u.id}>
                <td className="font-semibold">{u.username}</td>
                <td>{u.display_name}</td>
                <td><Badge color={u.role === 'admin' ? 'gold' : undefined}>{roleLabel[u.role]}</Badge></td>
                <td>{u.active ? <Badge color="green">aktiv</Badge> : <Badge color="red">gesperrt</Badge>}</td>
                <td className="text-right">
                  <Button size="sm" variant="ghost" onClick={() => setEdit(u)} aria-label="Bearbeiten">
                    <Pencil className="h-4 w-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && <UserForm user={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function UserForm({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const [f, setF] = useState({ username: user?.username ?? '', displayName: user?.display_name ?? '', role: user?.role ?? 'desk', active: user?.active ?? true, password: '' });
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, password: f.password || undefined };
      return user ? api.put(`/api/admin/users/${user.id}`, body) : api.post('/api/admin/users', body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      toast('Benutzer gespeichert');
      onClose();
    },
    onError,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={user ? 'Benutzer bearbeiten' : 'Neuer Benutzer'}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending}>
            Speichern
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Benutzername"><input className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
        <Field label="Anzeigename"><input className="input" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
        <Field label="Rolle">
          <select className="input" value={f.role} disabled={user?.role === 'display'} onChange={(e) => setF({ ...f, role: e.target.value as UserRow['role'] })}>
            <option value="desk">Theke</option>
            <option value="admin">Administrator</option>
            {(!user || user.role === 'display') && <option value="display">Kundenbildschirm</option>}
          </select>
        </Field>
        <Field label={user ? 'Neues Passwort (leer = unverändert)' : 'Passwort'}>
          <input className="input" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Aktiv" />
      </div>
    </Modal>
  );
}
