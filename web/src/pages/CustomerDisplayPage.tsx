import { useEffect, useState } from 'react';
import { CheckCircle2, Maximize } from 'lucide-react';
import { DisplayMessage, onCustomerDisplay } from '../lib/customerDisplay';
import { euro, paymentLabel } from '../lib/format';
import { BillView } from '../components/BillView';

/** Customer-facing second screen. Open via "Kundenanzeige" in the checkout and move it to the second monitor. */
export function CustomerDisplayPage() {
  const [msg, setMsg] = useState<DisplayMessage>({ type: 'idle' });
  useEffect(() => onCustomerDisplay(setMsg), []);
  useEffect(() => {
    if (msg.type !== 'paid') return;
    const t = setTimeout(() => setMsg({ type: 'idle' }), 15_000);
    return () => clearTimeout(t);
  }, [msg]);

  return (
    <div className="flex h-full flex-col bg-brand-950 text-white">
      <header className="flex items-center justify-between px-8 py-4">
        <img src="/logo.png" alt="Patricks Rankweil" className="h-16 rounded-lg" />
        <button
          className="rounded-lg p-2 text-white/40 hover:bg-white/10 hover:text-white"
          onClick={() => document.documentElement.requestFullscreen?.()}
          aria-label="Vollbild"
        >
          <Maximize className="h-6 w-6" />
        </button>
      </header>
      <main className="flex flex-1 items-center justify-center p-8">
        {msg.type === 'idle' && (
          <div className="text-center">
            <img src="/logo.png" alt="" className="mx-auto mb-8 w-80 rounded-2xl" />
            <p className="text-4xl font-light text-white/85">Willkommen bei Patricks!</p>
          </div>
        )}
        {msg.type === 'bill' && (
          <div className="w-full max-w-3xl rounded-3xl bg-brand-800 p-10 text-white shadow-panel">
            <h1 className="mb-6 text-3xl font-black">
              {msg.title}
              {!msg.interim && <span className="ml-3 text-xl font-semibold text-slate-400">Ihre Rechnung</span>}
            </h1>
            <BillView bill={msg.detail.bill} large running={msg.detail.session.status === 'running'} />
            {msg.detail.bonus.enabled && (
              <p className="mt-6 rounded-xl bg-amber-500/10 p-4 text-xl text-amber-200">
                Ihr Punktestand: <b>{msg.detail.bonus.balance}</b>
                {msg.detail.bonus.canEarn && msg.detail.bonus.pointsPreview > 0 && <> · heute +{msg.detail.bonus.pointsPreview} Punkte</>}
              </p>
            )}
          </div>
        )}
        {msg.type === 'paid' && (
          <div className="text-center">
            <CheckCircle2 className="mx-auto h-32 w-32 text-emerald-400" />
            <p className="mt-6 text-5xl font-black">Vielen Dank!</p>
            <p className="num mt-4 text-3xl text-white/85">
              {euro(msg.totalCents)} · {paymentLabel[msg.method] ?? ''}
            </p>
            {msg.balance !== null && (
              <p className="mt-6 text-2xl text-gold-300">
                {msg.pointsEarned > 0 && `+${msg.pointsEarned} Bonuspunkte · `}Punktestand {msg.balance}
              </p>
            )}
            <p className="mt-10 text-2xl text-white/60">Bis zum nächsten Mal!</p>
          </div>
        )}
      </main>
    </div>
  );
}
