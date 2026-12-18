import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Keyboard, LayoutGrid, Maximize2, RotateCcw, RotateCw, Save, X } from 'lucide-react';
import { api } from '../lib/api';
import { setServerTime, useConfig, useIsAdmin, useNow } from '../lib/hooks';
import type { Floor } from '../lib/types';
import { FloorPlan, LayoutPos, tableStatus, useLayoutKeys } from '../components/FloorPlan';
import { TablePanel } from '../components/TablePanel';
import { Button, Field, Loading, useErrorToast, useToast } from '../components/ui';

const ROOM_KEY = 'tm-room';

export function FloorPage() {
  const isAdmin = useIsAdmin();
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const now = useNow(15_000);
  const { data: config } = useConfig();
  const { data: floor } = useQuery({
    queryKey: ['floor'],
    queryFn: async () => {
      const f = await api.get<Floor>('/api/floor');
      setServerTime(f.serverTime);
      return f;
    },
    refetchInterval: 60_000,
  });

  const [roomId, setRoomId] = useState<number | null>(() => Number(localStorage.getItem(ROOM_KEY)) || null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [layout, setLayout] = useState<Record<number, LayoutPos>>({});
  const [saving, setSaving] = useState(false);
  const [showKeys, setShowKeys] = useState(false);

  const rooms = floor?.rooms ?? [];
  const currentRoom = rooms.find((r) => r.id === roomId) ?? rooms[0];
  useEffect(() => {
    if (currentRoom) localStorage.setItem(ROOM_KEY, String(currentRoom.id));
  }, [currentRoom]);

  const roomTables = useMemo(
    () => (floor?.tables ?? []).filter((t) => (editMode ? (layout[t.id]?.room_id ?? t.room_id) : t.room_id) === currentRoom?.id),
    [floor, currentRoom, editMode, layout],
  );
  const selected = floor?.tables.find((t) => t.id === selectedId) ?? null;

  const switchRoom = useCallback(
    (dir: number) => {
      if (!rooms.length || !currentRoom) return;
      const i = rooms.findIndex((r) => r.id === currentRoom.id);
      setRoomId(rooms[(i + dir + rooms.length) % rooms.length].id);
    },
    [rooms, currentRoom],
  );

  // Keyboard: room switching, type a table number + Enter, Esc
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.querySelector('[role="dialog"]')) return;
      if (e.key === 'PageDown' || (e.ctrlKey && e.key === 'ArrowRight')) {
        e.preventDefault();
        switchRoom(1);
      } else if (e.key === 'PageUp' || (e.ctrlKey && e.key === 'ArrowLeft')) {
        e.preventDefault();
        switchRoom(-1);
      } else if (e.altKey && /^[1-9]$/.test(e.key)) {
        const r = rooms[Number(e.key) - 1];
        if (r) {
          e.preventDefault();
          setRoomId(r.id);
        }
      } else if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !editMode) {
        setTyped((t) => (t + e.key).slice(-4));
      } else if (e.key === 'Backspace' && typed) {
        setTyped((t) => t.slice(0, -1));
      } else if (e.key === 'Enter' && typed) {
        const t = floor?.tables.find((x) => x.number === Number(typed));
        if (t) {
          setRoomId(t.room_id);
          setSelectedId(t.id);
        } else toast(`Tisch ${typed} gibt es nicht`, 'error');
        setTyped('');
      } else if (e.key === 'Escape') {
        if (typed) setTyped('');
        else setSelectedId(null);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [switchRoom, rooms, typed, floor, editMode, toast]);

  useEffect(() => {
    if (!typed) return;
    const t = setTimeout(() => setTyped(''), 4000);
    return () => clearTimeout(t);
  }, [typed]);

  // ---- layout editor
  const startEdit = () => {
    const l: Record<number, LayoutPos> = {};
    for (const t of floor!.tables) l[t.id] = { pos_x: t.pos_x, pos_y: t.pos_y, rotation: t.rotation, scale: t.scale, room_id: t.room_id, number: t.number };
    setLayout(l);
    setEditMode(true);
    setSelectedId(null);
  };
  const updatePos = useCallback((id: number, patch: Partial<LayoutPos>) => setLayout((l) => ({ ...l, [id]: { ...l[id], ...patch } })), []);
  const nudge = useCallback(
    (dx: number, dy: number) => {
      if (selectedId === null) return;
      setLayout((l) => {
        const p = l[selectedId];
        return { ...l, [selectedId]: { ...p, pos_x: Math.min(100, Math.max(0, p.pos_x + dx)), pos_y: Math.min(100, Math.max(0, p.pos_y + dy)) } };
      });
    },
    [selectedId],
  );
  const rotate = useCallback(
    (deg: number) => {
      if (selectedId === null) return;
      setLayout((l) => ({ ...l, [selectedId]: { ...l[selectedId], rotation: (((l[selectedId].rotation + deg) % 360) + 360) % 360 } }));
    },
    [selectedId],
  );
  useLayoutKeys(editMode, selectedId, nudge, rotate);

  const saveLayout = async () => {
    const nums = Object.values(layout).map((p) => p.number);
    const dup = nums.find((n, i) => nums.indexOf(n) !== i);
    if (dup !== undefined) {
      toast(`Tischnummer ${dup} ist mehrfach vergeben`, 'error');
      return;
    }
    setSaving(true);
    try {
      await api.put(
        '/api/admin/layout',
        Object.entries(layout).map(([id, p]) => ({ id: Number(id), roomId: p.room_id, posX: p.pos_x, posY: p.pos_y, rotation: p.rotation, scale: p.scale, number: p.number })),
      );
      await qc.invalidateQueries({ queryKey: ['floor'] });
      setEditMode(false);
      setSelectedId(null);
      toast('Raumplan gespeichert');
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  };

  if (!floor || !config) return <Loading />;

  const counts = (roomIdFilter?: number) => {
    const list = floor.tables.filter((t) => t.active && (roomIdFilter === undefined || t.room_id === roomIdFilter));
    return { busy: list.filter((t) => t.session_id).length, total: list.length, reserved: list.filter((t) => tableStatus(t) === 'reserved').length };
  };
  const all = counts();
  const selLayout = selectedId !== null ? layout[selectedId] : null;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col p-3">

        {editMode && (
          <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl bg-gold-500/15 p-3 text-white ring-1 ring-gold-500/40">
            {selLayout && selectedId !== null ? (
              <>
                <label className="flex items-center gap-2 text-lg font-bold">
                  Tisch
                  <TableNumberInput
                    key={selectedId}
                    value={selLayout.number}
                    taken={Object.entries(layout).some(([id, p]) => Number(id) !== selectedId && p.number === selLayout.number)}
                    onChange={(n) => updatePos(selectedId, { number: n })}
                  />
                </label>
                <Button size="sm" icon={<RotateCcw className="h-4 w-4" />} onClick={() => rotate(-90)}>
                  −90°
                </Button>
                <Button size="sm" onClick={() => rotate(-15)}>−15°</Button>
                <Button size="sm" onClick={() => rotate(15)}>+15°</Button>
                <Button size="sm" icon={<RotateCw className="h-4 w-4" />} onClick={() => rotate(90)}>
                  +90°
                </Button>
                <label className="flex items-center gap-2 text-sm">
                  <Maximize2 className="h-4 w-4" /> Größe
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={selLayout.scale}
                    onChange={(e) => updatePos(selectedId, { scale: Number(e.target.value) })}
                    className="accent-gold-500"
                  />
                  <span className="num w-10">{Math.round(selLayout.scale * 100)}%</span>
                </label>
                <Field label={<span className="text-white/80">Raum</span>} className="w-40">
                  <select className="input py-1.5" value={selLayout.room_id} onChange={(e) => updatePos(selectedId, { room_id: Number(e.target.value) })}>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </Field>
              </>
            ) : (
              <span className="text-white/85">Tisch antippen und ziehen, um ihn zu verschieben. Ausgewählte Tische können gedreht, skaliert oder in einen anderen Raum verschoben werden.</span>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1">
          <FloorPlan
            tables={roomTables}
            now={now}
            selectedId={selectedId}
            onSelect={(id) => setSelectedId((cur) => (editMode ? id : cur === id ? null : id))}
            editMode={editMode}
            layout={editMode ? layout : undefined}
            onMove={(id, x, y) => updatePos(id, { pos_x: x, pos_y: y })}
          />
        </div>
        {showKeys && (
          <div className="mt-3 grid gap-x-6 gap-y-1 rounded-xl bg-black/30 p-3 text-sm text-white/85 sm:grid-cols-2 lg:grid-cols-3">
            <span><Key>Bild ↑</Key>/<Key>Bild ↓</Key> oder <Key>Alt</Key>+<Key>1</Key>… Raum wechseln</span>
            <span>Tischnummer tippen + <Key>↵</Key> Tisch öffnen</span>
            <span><Key>Esc</Key> Fenster schließen</span>
            <span><Key>A</Key> Abrechnen · <Key>Z</Key> Zwischenstand</span>
            <span><Key>W</Key> Tisch wechseln · <Key>Q</Key> Zubehör</span>
            {isAdmin && <span>Layout: Pfeiltasten verschieben, <Key>R</Key> drehen</span>}
          </div>
        )}
        {/* room tabs & status – at the bottom, within thumb reach on the touch screen */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-xl bg-black/25 p-1" role="tablist" aria-label="Räume">
            {rooms.map((r, i) => {
              const c = counts(r.id);
              const active = r.id === currentRoom?.id;
              return (
                <button
                  key={r.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRoomId(r.id)}
                  className={clsx(
                    'flex min-h-[48px] items-center gap-3 rounded-lg px-5 text-lg font-bold transition',
                    active ? 'bg-gold-500 text-brand-950 shadow' : 'text-white/80 hover:bg-white/10 hover:text-white',
                  )}
                  title={`Alt+${i + 1}`}
                >
                  {r.name}
                  <span className={clsx('rounded-full px-2 py-0.5 text-sm font-semibold', active ? 'bg-brand-950/15' : 'bg-white/10')}>
                    {c.busy}/{c.total}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="ml-2 flex flex-wrap items-center gap-4 text-sm text-white/80">
            <Legend color="bg-emerald-500" label={`frei ${all.total - all.busy}`} />
            <Legend color="bg-amber-500" label={`belegt ${all.busy}`} />
            <Legend color="bg-violet-400" label={`reserviert ${all.reserved}`} />
          </div>
          <div className="ml-auto flex items-center gap-2">
            {typed && (
              <div className="rounded-lg bg-gold-500 px-3 py-2 font-bold text-brand-950" aria-live="polite">
                Tisch {typed}… <span className="font-normal">↵</span>
              </div>
            )}
            <button onClick={() => setShowKeys((v) => !v)} className={clsx('btn-icon', showKeys && 'bg-white/10 text-gold-300')} aria-label="Tastenkürzel anzeigen" aria-pressed={showKeys}>
              <Keyboard className="h-5 w-5" />
            </button>
            {isAdmin &&
              (editMode ? (
                <>
                  <Button variant="ghost" className="text-white hover:bg-white/10" icon={<X className="h-5 w-5" />} onClick={() => { setEditMode(false); setSelectedId(null); }}>
                    Verwerfen
                  </Button>
                  <Button variant="gold" icon={<Save className="h-5 w-5" />} loading={saving} onClick={saveLayout}>
                    Raumplan speichern
                  </Button>
                </>
              ) : (
                <Button variant="ghost" className="text-white/80 hover:bg-white/10 hover:text-white" icon={<LayoutGrid className="h-5 w-5" />} onClick={startEdit}>
                  Layout bearbeiten
                </Button>
              ))}
          </div>
        </div>

      </div>

      {selected && !editMode && (
        <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[440px] xl:static xl:z-auto">
          <TablePanel key={selected.id} table={selected} tables={floor.tables} onClose={() => setSelectedId(null)} />
        </div>
      )}
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={clsx('h-3 w-3 rounded-full', color)} />
      {label}
    </span>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-white/30 bg-white/10 px-1.5 py-0.5 text-xs font-semibold">{children}</kbd>;
}

/** Table number field for the layout editor: only valid numbers reach the draft, an invalid entry is reset on blur */
function TableNumberInput({ value, taken, onChange }: { value: number; taken: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const valid = (v: string) => /^\d{1,4}$/.test(v) && Number(v) >= 1;
  return (
    <span className="relative flex items-center">
      <input
        className={clsx('input num w-24 py-1.5 text-center text-lg font-bold', (taken || !valid(text)) && 'border-red-500 ring-2 ring-red-400 focus:border-red-500 focus:ring-red-400')}
        inputMode="numeric"
        aria-label="Tischnummer"
        aria-invalid={taken || !valid(text)}
        value={text}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, '').slice(0, 4);
          setText(v);
          if (valid(v)) onChange(Number(v));
        }}
        onBlur={() => setText(String(value))}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {taken && <span className="ml-2 text-sm font-semibold text-red-300">bereits vergeben</span>}
    </span>
  );
}
