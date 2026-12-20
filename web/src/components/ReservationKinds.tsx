import { memo, ReactNode } from 'react';
import clsx from 'clsx';
import type { Config, ReservationKind } from '../lib/types';
import { CLOTH } from './TableGraphic';

/** Everything that can be reserved, in the order of the selection buttons. Colours [light, dark] are used for calendar bars. */
export const KINDS: { kind: ReservationKind; label: string; plural: string; text: string; color: readonly [string, string] }[] = [
  { kind: 'pool', label: 'Pool', plural: 'Pool', text: 'text-sky-300', color: CLOTH.pool },
  { kind: 'snooker', label: 'Snooker', plural: 'Snooker', text: 'text-emerald-300', color: CLOTH.snooker },
  { kind: 'gastro', label: 'Gastro-Tisch', plural: 'Gastro-Tische', text: 'text-amber-300', color: ['#b9782a', '#7f4c14'] },
  { kind: 'dart', label: 'Dart', plural: 'Dart', text: 'text-pink-300', color: ['#c2477a', '#86284f'] },
];
export const kindInfo = (kind: ReservationKind) => KINDS.find((k) => k.kind === kind)!;
export const isPlace = (kind: ReservationKind): kind is 'dart' | 'gastro' => kind === 'dart' || kind === 'gastro';

export interface Bookable {
  id: number;
  number: number;
  active: boolean;
  roomId: number | null;
  typeName: string;
}

/** Tables or places of one kind, including inactive ones */
export function bookables(config: Config, kind: ReservationKind): Bookable[] {
  if (isPlace(kind)) {
    return config.places
      .filter((p) => p.kind === kind)
      .map((p) => ({ id: p.id, number: p.number, active: p.active, roomId: null, typeName: kind === 'dart' ? 'Dart' : 'Gastro' }));
  }
  return config.tables.filter((t) => t.kind === kind).map((t) => ({ id: t.id, number: t.number, active: t.active, roomId: t.room_id, typeName: t.type_name }));
}

// ---------------------------------------------------------------- Selection buttons

export function KindPicker({ value, onChange, disabled, available }: {
  value: ReservationKind;
  onChange: (k: ReservationKind) => void;
  disabled?: boolean;
  available: (k: ReservationKind) => boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label="Was wird reserviert?">
      {KINDS.map((k) => (
        <KindButton
          key={k.kind}
          art={<KindArt kind={k.kind} />}
          label={k.label}
          selected={value === k.kind}
          disabled={disabled || !available(k.kind)}
          title={available(k.kind) ? undefined : NO_PLACES}
          onClick={() => onChange(k.kind)}
        />
      ))}
    </div>
  );
}

export type KindFilterValue = ReservationKind | 'all';

/** The same picture buttons, smaller and with "Alle", to filter the overview; children (an action tile) go to the right end of the row */
export function KindFilter({ value, onChange, available, children }: {
  value: KindFilterValue;
  onChange: (k: KindFilterValue) => void;
  available: (k: ReservationKind) => boolean;
  children?: ReactNode;
}) {
  return (
    <div className="grid auto-rows-fr grid-cols-3 gap-3 sm:grid-cols-7 sm:gap-2 md:gap-3 lg:flex lg:gap-x-4 xl:gap-x-8">
      <div className="contents [&_button]:lg:w-32" role="radiogroup" aria-label="Welche Reservierungen anzeigen?">
        <KindButton
          small
          art={
            <span className="grid grid-cols-2">
              {KINDS.map((k) => (
                <KindArt key={k.kind} kind={k.kind} />
              ))}
            </span>
          }
          label="Alle"
          selected={value === 'all'}
          onClick={() => onChange('all')}
        />
        {KINDS.map((k) => (
          <KindButton
            key={k.kind}
            small
            art={<KindArt kind={k.kind} />}
            label={k.label}
            selected={value === k.kind}
            disabled={!available(k.kind)}
            title={available(k.kind) ? undefined : NO_PLACES}
            onClick={() => onChange(k.kind)}
          />
        ))}
      </div>
      {children}
    </div>
  );
}

/** Action tile for the filter row: as high as the filter buttons and twice as wide */
export function NewReservationTile({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="col-span-3 flex flex-col overflow-hidden rounded-xl border-2 border-gold-500 bg-gold-500 text-center shadow transition hover:border-gold-400 hover:bg-gold-400 active:scale-[.98] sm:col-span-2 lg:ml-auto lg:w-64"
    >
      <span className="relative block w-full flex-1 overflow-hidden">
        <NewReservationArt />
      </span>
      <span className="block w-full py-1 text-sm font-bold text-brand-950 sm:text-xs md:text-sm">Neue Reservierung</span>
    </button>
  );
}

const NO_PLACES = 'Keine Plätze angelegt (Verwaltung → Dart & Gastro)';

function KindButton({ art, label, selected, small, ...rest }: {
  art: ReactNode;
  label: string;
  selected: boolean;
  small?: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={clsx(
        'overflow-hidden rounded-xl border-2 text-center transition active:scale-[.98] disabled:cursor-not-allowed',
        selected ? 'border-gold-500 bg-gold-500/15 ring-2 ring-gold-500/60' : 'border-white/10 bg-white/5 hover:border-white/30 disabled:opacity-40',
      )}
      {...rest}
    >
      {art}
      <span className={clsx('block font-bold', small ? 'py-1 text-sm sm:text-xs md:text-sm' : 'py-1.5 text-base', selected ? 'text-white' : 'text-slate-200')}>{label}</span>
    </button>
  );
}

// ---------------------------------------------------------------- Illustrations (160 x 100)

const ART_DEFS = (
  <defs>
    <radialGradient id="ka-shine" cx="34%" cy="28%" r="75%">
      <stop offset="0%" stopColor="#fff" stopOpacity=".85" />
      <stop offset="22%" stopColor="#fff" stopOpacity=".15" />
      <stop offset="60%" stopColor="#000" stopOpacity="0" />
      <stop offset="100%" stopColor="#000" stopOpacity=".5" />
    </radialGradient>
    <linearGradient id="ka-wood" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor="#9a6135" />
      <stop offset="100%" stopColor="#4f2d14" />
    </linearGradient>
    <linearGradient id="ka-beer" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stopColor="#f7b52c" />
      <stop offset="100%" stopColor="#d98a0f" />
    </linearGradient>
  </defs>
);

export const KindArt = memo(function KindArt({ kind }: { kind: ReservationKind }) {
  return (
    <svg viewBox="0 3 160 94" className="block w-full" aria-hidden="true">
      {ART_DEFS}
      {ART[kind]}
    </svg>
  );
});

function Ball({ x, y, r, color, n, striped }: { x: number; y: number; r: number; color: string; n?: number; striped?: boolean }) {
  const clip = `ka-c${x}-${y}`.replace(/\./g, '_');
  return (
    <g>
      <ellipse cx={x + r * 0.25} cy={y + r * 0.45} rx={r * 1.05} ry={r * 0.9} fill="rgba(0,0,0,.35)" />
      <circle cx={x} cy={y} r={r} fill={striped ? '#fbf7ea' : color} />
      {striped && (
        <>
          <clipPath id={clip}>
            <circle cx={x} cy={y} r={r} />
          </clipPath>
          <rect x={x - r} y={y - r * 0.58} width={r * 2} height={r * 1.16} fill={color} clipPath={`url(#${clip})`} />
        </>
      )}
      {n !== undefined && (
        <>
          <circle cx={x} cy={y} r={r * 0.48} fill="#fff" />
          <text x={x} y={y + r * 0.27} textAnchor="middle" fontSize={r * 0.78} fontWeight={800} fill="#111">
            {n}
          </text>
        </>
      )}
      <circle cx={x} cy={y} r={r} fill="url(#ka-shine)" />
    </g>
  );
}

/** Cloth seen from above with the wooden rail and two pockets at the top */
function Cloth({ kind, children }: { kind: 'pool' | 'snooker'; children: ReactNode }) {
  const [light, dark] = CLOTH[kind];
  return (
    <>
      <radialGradient id={`ka-cloth-${kind}`} cx="50%" cy="55%" r="75%">
        <stop offset="0%" stopColor={light} />
        <stop offset="100%" stopColor={dark} />
      </radialGradient>
      <rect width="160" height="100" fill={`url(#ka-cloth-${kind})`} />
      <rect width="160" height="11" fill="url(#ka-wood)" />
      <rect y="11" width="160" height="4" fill={dark} />
      {[0, 160].map((x) => (
        <circle key={x} cx={x} cy="11" r="11" fill="#0b0b0b" stroke="#2a1a0c" strokeWidth="2" />
      ))}
      {children}
    </>
  );
}

function Cue({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const mix = (t: number) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t] as const;
  const [fx, fy] = mix(0.07);
  const [gx, gy] = mix(0.6);
  return (
    <g strokeLinecap="butt">
      <line x1={x1 + 1.5} y1={y1 + 3} x2={x2 + 1.5} y2={y2 + 3} stroke="rgba(0,0,0,.3)" strokeWidth="4" />
      <line x1={fx} y1={fy} x2={gx} y2={gy} stroke="#e9c98f" strokeWidth="3.4" />
      <line x1={gx} y1={gy} x2={x2} y2={y2} stroke="#3a1d0c" strokeWidth="4.6" />
      <line x1={x1} y1={y1} x2={fx} y2={fy} stroke="#f6f2e6" strokeWidth="3.4" />
    </g>
  );
}

/** Balls of a rack, tip pointing down to the cue ball */
const rack = (rows: number, x: number, y: number, r: number) =>
  Array.from({ length: rows }, (_, row) => Array.from({ length: rows - row }, (_, i) => [x + (i - (rows - row - 1) / 2) * r * 2.04, y + row * r * 1.77] as const)).flat();

const POOL_BALLS: [string, number, boolean?][] = [
  ['#1f4fc4', 2], ['#7b2fb5', 12, true], ['#e0641c', 5], ['#c8202f', 11, true],
  ['#f2b705', 9, true], ['#141414', 8], ['#12813f', 6],
  ['#8c1c2c', 7], ['#1f4fc4', 10, true],
  ['#f2b705', 1],
];

// dart board: 20 fields of 18 degrees
const polar = (r: number, deg: number) => `${(80 + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(50 - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
const ringPiece = (r1: number, r2: number, i: number) => {
  const a = i * 18 - 9;
  return `M ${polar(r2, a)} A ${r2} ${r2} 0 0 1 ${polar(r2, a + 18)} L ${polar(r1, a + 18)} A ${r1} ${r1} 0 0 0 ${polar(r1, a)} Z`;
};
const DART_NUMBERS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/** centre 80/50, radius 46 */
const DART_BOARD = (
  <>
    <circle cx="82" cy="53" r="46" fill="rgba(0,0,0,.4)" />
    <circle cx="80" cy="50" r="46" fill="#151515" stroke="#3a3a3a" strokeWidth="1" />
    {DART_NUMBERS.map((n, i) => (
      <g key={n}>
        <path d={ringPiece(5, 35, i)} fill={i % 2 ? '#f2e4c2' : '#1b1b1b'} />
        <path d={ringPiece(20, 23.5, i)} fill={i % 2 ? '#15833f' : '#d21f2f'} />
        <path d={ringPiece(33.5, 37, i)} fill={i % 2 ? '#15833f' : '#d21f2f'} />
        <text
          x={80 + 41.2 * Math.sin((i * 18 * Math.PI) / 180)}
          y={50 - 41.2 * Math.cos((i * 18 * Math.PI) / 180) + 2}
          textAnchor="middle"
          fontSize="5.6"
          fontWeight="700"
          fill="#f5f5f5"
        >
          {n}
        </text>
      </g>
    ))}
    <circle cx="80" cy="50" r="5.4" fill="#15833f" stroke="#c9c9c9" strokeWidth=".5" />
    <circle cx="80" cy="50" r="2.5" fill="#d21f2f" />
  </>
);

/** x 44-70, y 23-56 */
const BEER = (
  <>
    <path d="M62 35 H67 Q70 35 70 39 V45 Q70 49 67 49 H62" fill="none" stroke="#f4f1e6" strokeWidth="3" />
    <rect x="46" y="31" width="17" height="25" rx="2.5" fill="url(#ka-beer)" stroke="#f9e6b8" strokeWidth="1.4" />
    <path d="M51 37 V51 M56.5 37 V51" stroke="#ffe08a" strokeWidth="1.6" opacity=".8" />
    <path d="M44 33 Q43 27 49 27.5 Q52 23 57 26 Q64 24 65 30 Q65 34 61 34 H47 Q44 35 44 33 Z" fill="#fffdf4" />
  </>
);

const ART: Record<ReservationKind, ReactNode> = {
  pool: (
    <Cloth kind="pool">
      {rack(4, 64, 28, 9).map(([x, y], i) => (
        <Ball key={i} x={x} y={y} r={9} color={POOL_BALLS[i][0]} n={POOL_BALLS[i][1]} striped={POOL_BALLS[i][2]} />
      ))}
      <Cue x1={116} y1={64} x2={172} y2={22} />
      <Ball x={106} y={74} r={9} color="#fbf7ea" />
    </Cloth>
  ),
  snooker: (
    <Cloth kind="snooker">
      <Ball x={60} y={24} r={6.5} color="#141414" />
      {rack(4, 60, 42, 6.5).map(([x, y], i) => (
        <Ball key={i} x={x} y={y} r={6.5} color="#c3121f" />
      ))}
      <Ball x={60} y={91} r={6.5} color="#f08aa8" />
      <Ball x={110} y={36} r={6.5} color="#1c57c9" />
      <Ball x={139} y={34} r={6.5} color="#f2c40d" />
      <Cue x1={114} y1={76} x2={172} y2={60} />
      <Ball x={102} y={79} r={6.5} color="#fbf7ea" />
    </Cloth>
  ),
  gastro: (
    <>
      <radialGradient id="ka-room" cx="50%" cy="22%" r="85%">
        <stop offset="0%" stopColor="#f0b860" />
        <stop offset="45%" stopColor="#9a5526" />
        <stop offset="100%" stopColor="#43210f" />
      </radialGradient>
      <rect width="160" height="100" fill="url(#ka-room)" />
      <rect y="88" width="160" height="12" fill="#2b150a" />
      {/* lamp */}
      <path d="M80 0 V9" stroke="#1c0f08" strokeWidth="2" />
      <path d="M66 20 Q68 9 80 9 Q92 9 94 20 Z" fill="#23292b" />
      <ellipse cx="80" cy="20" rx="14" ry="2.6" fill="#ffe9a8" />
      {/* chairs */}
      {[1, -1].map((s) => (
        <g key={s} transform={s === 1 ? undefined : 'translate(160 0) scale(-1 1)'} stroke="#1d0e06" strokeWidth="4.5" strokeLinecap="round" fill="none">
          <path d="M17 36 L21 68 H43 M21 68 L18 93 M42 68 L44 93" />
          <path d="M18 46 H23" strokeWidth="3" />
        </g>
      ))}
      {/* table */}
      <path d="M80 62 V90" stroke="#3b2010" strokeWidth="8" />
      <path d="M60 93 Q80 84 100 93 Z" fill="#3b2010" />
      <rect x="35" y="56" width="90" height="8" rx="3" fill="url(#ka-wood)" />
      <rect x="35" y="56" width="90" height="2" rx="1" fill="#d39a62" />
      {/* beer */}
      {BEER}
      {/* plate with burger */}
      <ellipse cx="85" cy="55" rx="15" ry="2.4" fill="#f6f3ea" />
      <path d="M75 45 Q75 36 85 36 Q95 36 95 45 Z" fill="#dd9540" />
      <path d="M74 46 Q77 49 80 46.5 Q83 49 86 46.5 Q89 49 92 46.5 Q95 48.5 96 46 V45 H74 Z" fill="#58a83a" />
      <rect x="75" y="47.5" width="20" height="3" rx="1.5" fill="#5b2c14" />
      <rect x="75.5" y="50.5" width="19" height="4" rx="2" fill="#dd9540" />
      <path d="M81 39.5 h1.6 M86 38.6 h1.6 M89.5 41 h1.6" stroke="#fff3d6" strokeWidth="1.2" strokeLinecap="round" />
      {/* wine */}
      <path d="M106 31 H118 Q119 43 112 43.5 Q105 43 106 31 Z" fill="rgba(255,255,255,.35)" stroke="#fff" strokeWidth="1" />
      <path d="M106 36 H118 Q117.5 42.5 112 42.7 Q106.5 42.5 106 36 Z" fill="#9c1330" />
      <path d="M112 43.5 V54.5 M107.5 55 H116.5" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  dart: (
    <>
      <radialGradient id="ka-wall" cx="50%" cy="45%" r="75%">
        <stop offset="0%" stopColor="#a04a6d" />
        <stop offset="100%" stopColor="#3a1425" />
      </radialGradient>
      <rect width="160" height="100" fill="url(#ka-wall)" />
      {DART_BOARD}
      {/* dart in the bull's eye */}
      <g transform="translate(81 49) rotate(-35)">
        <path d="M2 4 H46" stroke="rgba(0,0,0,.35)" strokeWidth="4" strokeLinecap="round" />
        <path d="M0 0 H12" stroke="#e8e8e8" strokeWidth="1.6" />
        <rect x="11" y="-2.6" width="19" height="5.2" rx="2.2" fill="#e6b422" />
        <path d="M15 -2.6 V2.6 M18.5 -2.6 V2.6 M22 -2.6 V2.6 M25.5 -2.6 V2.6" stroke="#8c6708" strokeWidth="1" />
        <path d="M30 0 H47" stroke="#242424" strokeWidth="2.8" />
        <path d="M44 0 L50 -8.5 H62 L57 0 L62 8.5 H50 Z" fill="#2f9bff" stroke="#0d4d8f" strokeWidth=".8" />
        <path d="M44 0 H57" stroke="#0d4d8f" strokeWidth="1" />
      </g>
    </>
  ),
};

/** Calendar with a plus, surrounded by everything that can be reserved. Always shown whole; the background runs on to the edges. */
const NewReservationArt = memo(function NewReservationArt() {
  const days = [CLOTH.pool[0], '#e2e8f0', CLOTH.snooker[0], '#e2e8f0', '#f0a02c', '#e2e8f0', '#d94f8a', '#e2e8f0', CLOTH.pool[0], '#f0a02c', '#e2e8f0', CLOTH.snooker[0]];
  return (
    <svg viewBox="0 0 300 92" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
      {ART_DEFS}
      <defs>
        <linearGradient id="ka-new" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="300" y2="0">
          <stop offset="0%" stopColor="#0e8fc4" />
          <stop offset="38%" stopColor="#5a4fd0" />
          <stop offset="70%" stopColor="#c23a86" />
          <stop offset="100%" stopColor="#f08a2c" />
        </linearGradient>
        <radialGradient id="ka-new-glow">
          <stop offset="0%" stopColor="#fff" stopOpacity=".55" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="-300" y="-100" width="900" height="292" fill="url(#ka-new)" />
      <circle cx="150" cy="46" r="85" fill="url(#ka-new-glow)" />
      {/* pool and snooker */}
      <Cue x1={84} y1={17} x2={-12} y2={43} />
      <Ball x={25.5} y={65.5} r={17} color="#f2b705" n={9} striped />
      <Ball x={62.5} y={63.5} r={17} color="#141414" n={8} />
      <Ball x={91.5} y={74.5} r={9} color="#c3121f" />
      {/* dart and gastro */}
      <g transform="translate(163 9) scale(.74)">{DART_BOARD}</g>
      <g transform="translate(212 -5) scale(1.12 1.6)">{BEER}</g>
      {/* calendar */}
      <rect x="117" y="13" width="70" height="74" rx="7" fill="rgba(0,0,0,.3)" />
      <rect x="114" y="10" width="70" height="74" rx="7" fill="#fff" />
      <path d="M114 28 V17 Q114 10 121 10 H177 Q184 10 184 17 V28 Z" fill="#dc2638" />
      {[130, 168].map((x) => (
        <rect key={x} x={x - 2.5} y="4" width="5" height="14" rx="2.5" fill="#f1f5f9" stroke="#475569" strokeWidth="1" />
      ))}
      {days.map((c, i) => (
        <rect key={i} x={120 + (i % 4) * 15} y={34 + Math.floor(i / 4) * 16} width="12" height="12" rx="2.5" fill={c} />
      ))}
      {/* plus */}
      <circle cx="184" cy="72" r="16" fill="#16a34a" stroke="#fff" strokeWidth="3" />
      <path d="M184 63.5 V80.5 M175.5 72 H192.5" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
});
