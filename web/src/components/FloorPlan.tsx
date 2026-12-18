import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Users } from 'lucide-react';
import { TableGraphic, TableStatus, TABLE_DIMS, TABLE_WIDTH_PCT } from './TableGraphic';
import { fmtTime, minutesSince } from '../lib/format';
import type { FloorTable } from '../lib/types';

export const CANVAS_RATIO = 16 / 9;

export interface LayoutPos {
  pos_x: number;
  pos_y: number;
  rotation: number;
  scale: number;
  room_id: number;
  number: number;
}

export function tableStatus(t: FloorTable): TableStatus {
  if (!t.active) return 'inactive';
  if (t.session_id) return 'busy';
  if (t.res_id) return 'reserved';
  return 'free';
}

interface Props {
  tables: FloorTable[];
  now: number;
  selectedId: number | null;
  onSelect: (id: number) => void;
  editMode?: boolean;
  layout?: Record<number, LayoutPos>;
  onMove?: (id: number, x: number, y: number) => void;
}

/** Room canvas keeping a fixed aspect ratio, so positions in % stay true to the room layout */
export function FloorPlan({ tables, now, selectedId, onSelect, editMode, layout, onMove }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      const w = Math.min(width, height * CANVAS_RATIO);
      setSize({ w, h: w / CANVAS_RATIO });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={wrapRef} className="flex h-full w-full items-center justify-center">
      <div
        className={clsx('floor-carpet relative rounded-2xl ring-1 ring-white/10', editMode && 'editing outline-dashed outline-2 outline-offset-2 outline-gold-500')}
        style={{ width: size.w, height: size.h }}
      >
        {size.w > 0 &&
          tables.map((t) => (
            <TableTile
              key={t.id}
              table={layout?.[t.id] ? { ...t, number: layout[t.id].number } : t}
              pos={layout?.[t.id] ?? t}
              canvas={size}
              now={now}
              selected={selectedId === t.id}
              onSelect={onSelect}
              editMode={!!editMode}
              onMove={onMove}
            />
          ))}
      </div>
    </div>
  );
}

function TableTile({
  table: t,
  pos,
  canvas,
  now,
  selected,
  onSelect,
  editMode,
  onMove,
}: {
  table: FloorTable;
  pos: Pick<LayoutPos, 'pos_x' | 'pos_y' | 'rotation' | 'scale'>;
  canvas: { w: number; h: number };
  now: number;
  selected: boolean;
  onSelect: (id: number) => void;
  editMode: boolean;
  onMove?: (id: number, x: number, y: number) => void;
}) {
  const dims = TABLE_DIMS[t.kind];
  const w = (canvas.w * TABLE_WIDTH_PCT[t.kind] * pos.scale) / 100;
  const h = w * (dims.h / dims.w);
  const rad = (pos.rotation * Math.PI) / 180;
  const boxW = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
  const boxH = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
  const short = Math.min(boxW, boxH);
  const status = tableStatus(t);
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);

  const minutes = t.session_started_at ? minutesSince(t.session_started_at, now) : 0;

  const onPointerDown = (e: React.PointerEvent) => {
    if (!editMode) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, px: pos.pos_x, py: pos.pos_y, moved: false };
    onSelect(t.id);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !onMove) return;
    const dx = ((e.clientX - d.x) / canvas.w) * 100;
    const dy = ((e.clientY - d.y) / canvas.h) * 100;
    if (Math.abs(dx) + Math.abs(dy) > 0.2) d.moved = true;
    const snap = (v: number) => Math.round(v * 2) / 2;
    onMove(t.id, Math.min(100, Math.max(0, snap(d.px + dx))), Math.min(100, Math.max(0, snap(d.py + dy))));
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const label = `Tisch ${t.number}, ${t.type_name}, ${
    status === 'busy' ? `belegt seit ${minutes} Minuten` : status === 'reserved' ? `reserviert ab ${fmtTime(t.res_starts_at)}` : status === 'inactive' ? 'gesperrt' : 'frei'
  }`;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => !editMode && onSelect(t.id)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className={clsx(
        'absolute select-none rounded-xl outline-none transition-[filter] focus-visible:ring-4 focus-visible:ring-gold-400',
        editMode ? 'cursor-move touch-none' : 'cursor-pointer hover:brightness-110',
      )}
      style={{
        left: `${pos.pos_x}%`,
        top: `${pos.pos_y}%`,
        width: boxW,
        height: boxH,
        transform: 'translate(-50%, -50%)',
        zIndex: selected ? 5 : 1,
      }}
    >
      <div className="pointer-events-none absolute left-1/2 top-1/2" style={{ width: w, height: h, transform: `translate(-50%, -50%) rotate(${pos.rotation}deg)` }}>
        <TableGraphic kind={t.kind} status={status} selected={selected} id={t.id} />
      </div>

      {/* upright information layer */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-white" style={{ textShadow: '0 1px 3px rgba(0,0,0,.8)' }}>
        {status === 'busy' ? (
          <>
            <div className={clsx('flex items-center', boxW >= boxH * 1.2 ? 'flex-row gap-[0.35em]' : 'flex-col gap-0')} style={{ fontSize: Math.max(14, short * 0.36) }}>
              <span className="num font-black leading-none">{t.number}</span>
              <span className={clsx('self-stretch bg-white/40', boxW >= boxH * 1.2 ? 'w-[2px]' : 'mx-auto my-[0.12em] h-[2px] w-[60%]')} />
              <span className="flex flex-col items-center leading-none">
                <span className="num font-black text-amber-300">{minutes}</span>
                <span className="mt-[0.1em] font-semibold text-amber-100" style={{ fontSize: '0.36em' }}>
                  Min.
                </span>
              </span>
            </div>
            {short > 60 && (
              <span className="mt-[3%] flex items-center gap-1 font-medium text-white/90" style={{ fontSize: Math.max(9, short * 0.12) }}>
                <Users style={{ width: '1.1em', height: '1.1em' }} /> {t.persons}
                {t.cues > 0 && <span className="ml-1">· {t.cues} Q</span>}
              </span>
            )}
            {t.res_id && (
              <span className="absolute right-[4%] top-[4%] rounded bg-violet-500/90 px-1 font-bold" style={{ fontSize: Math.max(9, short * 0.12) }}>
                R {fmtTime(t.res_starts_at)}
              </span>
            )}
          </>
        ) : (
          <>
            <span className="num font-black leading-none" style={{ fontSize: Math.max(16, short * 0.42) }}>
              {t.number}
            </span>
            <span
              className={clsx(
                'mt-[3%] rounded-full px-[0.6em] py-[0.1em] font-bold uppercase tracking-wide',
                status === 'free' && 'bg-emerald-500/90 text-white',
                status === 'reserved' && 'bg-violet-500/95 text-white',
                status === 'inactive' && 'bg-slate-600 text-slate-200',
              )}
              style={{ fontSize: Math.max(9, short * 0.13), textShadow: 'none' }}
            >
              {status === 'free' ? 'frei' : status === 'reserved' ? `Res. ${fmtTime(t.res_starts_at)}` : 'gesperrt'}
            </span>
          </>
        )}
      </div>
    </button>
  );
}

/** Keyboard support for the layout editor: arrow keys move, R rotates */
export function useLayoutKeys(active: boolean, selectedId: number | null, nudge: (dx: number, dy: number) => void, rotate: (deg: number) => void) {
  useEffect(() => {
    if (!active || selectedId === null) return;
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const step = e.shiftKey ? 2 : 0.5;
      const map: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (map[e.key]) {
        e.preventDefault();
        nudge(...map[e.key]);
      } else if (e.key === 'r' || e.key === 'R') {
        rotate(e.shiftKey ? -90 : 90);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [active, selectedId, nudge, rotate]);
}
