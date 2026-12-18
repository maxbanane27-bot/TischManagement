import clsx from 'clsx';
import { euro, fmtTime } from '../lib/format';
import type { Bill } from '../lib/types';

export function BillView({ bill, large, running }: { bill: Bill; large?: boolean; running?: boolean }) {
  return (
    <div className={clsx('num', large ? 'text-lg' : 'text-[15px]')}>
      <table className="w-full">
        <tbody>
          {bill.segments.map((s, i) => (
            <tr key={s.id ?? i} className="border-b border-slate-100">
              <td className="py-2 pr-2">
                <div className="font-semibold text-slate-900">
                  Tisch {s.tableNumber} <span className="font-normal text-slate-500">· {s.tableTypeName}</span>
                </div>
                <div className={clsx('text-slate-500', large ? 'text-base' : 'text-sm')}>
                  {fmtTime(s.startedAt)} – {s.endedAt ? fmtTime(s.endedAt) : running ? 'läuft' : '–'} · {s.billedMinutes} Min. à {euro(s.pricePerHourCents)}/Std.
                  {s.billedMinutes !== s.minutes && <span> (inkl. {s.billedMinutes - s.minutes} Min. Rundung)</span>}
                </div>
              </td>
              <td className="py-2 text-right font-semibold">{euro(s.costCents)}</td>
            </tr>
          ))}
          {bill.items.map((it, i) => (
            <tr key={it.id ?? `i${i}`} className="border-b border-slate-100">
              <td className="py-2 pr-2">
                {it.quantity} × {it.name} <span className="text-slate-500">à {euro(it.unitPriceCents)}</span>
              </td>
              <td className="py-2 text-right font-semibold">{euro(it.totalCents)}</td>
            </tr>
          ))}
          {bill.discountCents > 0 && (
            <tr className="border-b border-slate-100 text-emerald-700">
              <td className="py-2 pr-2">Bonus: {bill.bonusMinutes} Freiminuten</td>
              <td className="py-2 text-right font-semibold">−{euro(bill.discountCents)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td className={clsx('pt-3 font-bold', large ? 'text-2xl' : 'text-xl')}>Gesamt</td>
            <td className={clsx('pt-3 text-right font-black', large ? 'text-4xl' : 'text-2xl')}>{euro(bill.totalCents)}</td>
          </tr>
          <tr>
            <td colSpan={2} className="pt-1 text-right text-sm text-slate-500">
              {bill.billedMinutes} Min. Spielzeit · inkl. {bill.vatPercent.toLocaleString('de-AT')} % MwSt. {euro(bill.vatCents)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
