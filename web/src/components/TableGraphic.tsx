import { memo } from 'react';

export type TableStatus = 'free' | 'busy' | 'reserved' | 'inactive';

/** Real proportions (cm): outer frame incl. rails */
export const TABLE_DIMS = {
  pool: { w: 284, h: 157, rail: 15 }, // 9 ft pool table, playing field 254 x 127
  snooker: { w: 387, h: 208, rail: 15 }, // 12 ft snooker table, playing field 357 x 178
} as const;

/** Width of a table on the floor plan in percent of the canvas width */
export const TABLE_WIDTH_PCT = { pool: 10.5, snooker: 10.5 * (387 / 284) } as const;

/** Cloth colours [light, dark]; also used for reservation bars so a table kind looks the same everywhere */
export const CLOTH = { pool: ['#2f7fd0', '#1b5598'], snooker: ['#2a9a52', '#17673a'] } as const;
const RING = { free: null, busy: '#f59e0b', reserved: '#a78bfa', inactive: null } as const;

function TableGraphicImpl({ kind, status, selected, id }: { kind: 'pool' | 'snooker'; status: TableStatus; selected?: boolean; id: string | number }) {
  const { w, h, rail } = TABLE_DIMS[kind];
  const fw = w - 2 * rail; // field width
  const fh = h - 2 * rail;
  const [clothLight, clothDark] = CLOTH[kind];
  const pocketR = kind === 'pool' ? 7.5 : 6.5;
  const gid = `t${id}`;
  const ring = RING[status];

  // Diamonds/sights on the rails
  const sights: [number, number][] = [];
  for (let i = 1; i < 8; i++) {
    if (i === 4) continue;
    const x = rail + (fw * i) / 8;
    sights.push([x, rail / 2], [x, h - rail / 2]);
  }
  for (let i = 1; i < 4; i++) {
    const y = rail + (fh * i) / 4;
    sights.push([rail / 2, y], [w - rail / 2, y]);
  }

  return (
    <svg viewBox={`-6 -6 ${w + 12} ${h + 12}`} className="h-full w-full overflow-visible" aria-hidden="true">
      <defs>
        <radialGradient id={`${gid}-cloth`} cx="50%" cy="50%" r="65%">
          <stop offset="0%" stopColor={clothLight} />
          <stop offset="100%" stopColor={clothDark} />
        </radialGradient>
        <linearGradient id={`${gid}-wood`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7a4a26" />
          <stop offset="50%" stopColor="#5a3418" />
          <stop offset="100%" stopColor="#3f230f" />
        </linearGradient>
      </defs>

      {/* status ring */}
      {ring && <rect x={-5} y={-5} width={w + 10} height={h + 10} rx={16} fill="none" stroke={ring} strokeWidth={6} className="pulse-ring" />}
      {selected && <rect x={-5} y={-5} width={w + 10} height={h + 10} rx={16} fill="none" stroke="#fff" strokeWidth={4} strokeDasharray="10 6" />}

      {/* frame */}
      <rect x={0} y={0} width={w} height={h} rx={11} fill={`url(#${gid}-wood)`} />
      <rect x={2.5} y={2.5} width={w - 5} height={h - 5} rx={9} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth={1.5} />
      {/* cushions */}
      <rect x={rail - 4} y={rail - 4} width={fw + 8} height={fh + 8} rx={3} fill={clothDark} />
      {/* playing field */}
      <rect x={rail} y={rail} width={fw} height={fh} fill={`url(#${gid}-cloth)`} />

      {kind === 'snooker' ? (
        <g stroke="rgba(255,255,255,.55)" strokeWidth={1} fill="none">
          {/* baulk line and D on the left end */}
          <line x1={rail + fw * 0.2065} y1={rail} x2={rail + fw * 0.2065} y2={rail + fh} />
          <path d={`M ${rail + fw * 0.2065} ${rail + fh / 2 - fh * 0.164} A ${fh * 0.164} ${fh * 0.164} 0 0 0 ${rail + fw * 0.2065} ${rail + fh / 2 + fh * 0.164}`} />
          {/* spots: blue (centre), pink, black */}
          <circle cx={rail + fw / 2} cy={rail + fh / 2} r={1.6} fill="rgba(255,255,255,.7)" stroke="none" />
          <circle cx={rail + fw * 0.75} cy={rail + fh / 2} r={1.6} fill="rgba(255,255,255,.7)" stroke="none" />
          <circle cx={rail + fw * 0.909} cy={rail + fh / 2} r={1.6} fill="rgba(255,255,255,.7)" stroke="none" />
        </g>
      ) : (
        <g fill="rgba(255,255,255,.55)">
          {/* head string and spots */}
          <line x1={rail + fw * 0.25} y1={rail} x2={rail + fw * 0.25} y2={rail + fh} stroke="rgba(255,255,255,.22)" strokeWidth={0.8} />
          <circle cx={rail + fw * 0.25} cy={rail + fh / 2} r={1.8} />
          <circle cx={rail + fw * 0.75} cy={rail + fh / 2} r={1.8} />
        </g>
      )}

      {/* sights */}
      {sights.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={1.8} fill="#e8dcc0" />
      ))}

      {/* pockets */}
      {[
        [rail - 2, rail - 2],
        [w / 2, rail - 4.5],
        [w - rail + 2, rail - 2],
        [rail - 2, h - rail + 2],
        [w / 2, h - rail + 4.5],
        [w - rail + 2, h - rail + 2],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={pocketR} fill="#0b0b0b" stroke="#2a1a0c" strokeWidth={1.5} />
      ))}

      {status === 'inactive' && <rect x={0} y={0} width={w} height={h} rx={11} fill="rgba(20,20,20,.65)" />}
    </svg>
  );
}

export const TableGraphic = memo(TableGraphicImpl);
