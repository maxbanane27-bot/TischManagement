import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Banknote, CheckCircle2, CreditCard, MonitorSmartphone, Printer, Star, Users, X } from 'lucide-react';
import { api } from '../lib/api';
import { euro, fmtTime, paymentLabel } from '../lib/format';
import type { Config, SessionDetail } from '../lib/types';
import { BillView } from './BillView';
import { Button, Spinner, Stepper, Toggle, useErrorToast, useEscape } from './ui';
import { printReceipt } from './Receipt';
import { openCustomerDisplay, showOnCustomerDisplay } from '../lib/customerDisplay';

const AUTO_PRINT_KEY = 'tm-auto-print';

/** Separate full-screen window for the final bill: readable for cashier and customer */
export function CheckoutScreen({ sessionId, tableNumber, config, onClose }: { sessionId: number; tableNumber: number; config: Config; onClose: () => void }) {
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [rewards, setRewards] = useState(0);
  const [paid, setPaid] = useState<SessionDetail | null>(null);
  const [autoPrint, setAutoPrint] = useState(localStorage.getItem(AUTO_PRINT_KEY) === '1');
  const [cardStep, setCardStep] = useState(false);

  const { data: detail } = useQuery({
    queryKey: ['session', sessionId, 'checkout', rewards],
    queryFn: () => api.get<SessionDetail>(`/api/sessions/${sessionId}?bonusRewards=${rewards}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    enabled: !paid,
  });

  useEffect(() => {
    if (detail && !paid) showOnCustomerDisplay({ type: 'bill', title: `Tisch ${tableNumber}`, detail, interim: false });
  }, [detail, paid, tableNumber]);
  useEffect(() => () => showOnCustomerDisplay({ type: 'idle' }), []);

  const pay = useMutation({
    mutationFn: (paymentMethod: 'bar' | 'karte') => api.post<SessionDetail>(`/api/sessions/${sessionId}/checkout`, { paymentMethod, bonusRewards: rewards }),
    onSuccess: (d) => {
      setPaid(d);
      qc.invalidateQueries({ queryKey: ['floor'] });
      qc.invalidateQueries({ queryKey: ['recent'] });
      showOnCustomerDisplay({
        type: 'paid',
        title: `Tisch ${tableNumber}`,
        totalCents: d.bill.totalCents,
        method: d.session.payment_method ?? '',
        pointsEarned: d.session.bonus_points_earned ?? 0,
        balance: d.session.member_id ? d.bonus.balance : null,
      });
      if (autoPrint) printReceipt(d, config.settings.business, 'receipt');
    },
    onError,
  });

  useEscape(!pay.isPending, onClose);

  const s = (paid ?? detail)?.session;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-brand-950/95 text-white backdrop-blur" role="dialog" aria-modal="true" aria-label={`Abrechnung Tisch ${tableNumber}`}>
      <header className="flex items-center gap-4 border-b border-white/10 px-6 py-3">
        <img src="/logo.png" alt="Patricks" className="h-12 rounded" />
        <h1 className="flex-1 text-2xl font-bold">
          Abrechnung · Tisch {tableNumber}
          {s && s.status === 'running' && <span className="ml-3 text-base font-normal text-white/70">seit {fmtTime(s.started_at)} Uhr</span>}
        </h1>
        <Button variant="ghost" className="text-white hover:bg-white/10" icon={<MonitorSmartphone className="h-5 w-5" />} onClick={openCustomerDisplay}>
          Kundenanzeige
        </Button>
        <button onClick={onClose} className="rounded-lg p-2 hover:bg-white/10" aria-label="Schließen (Esc)" disabled={pay.isPending}>
          <X className="h-8 w-8" />
        </button>
      </header>

      {!detail && !paid ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="h-10 w-10 text-white" />
        </div>
      ) : paid ? (
        <PaidView detail={paid} config={config} onClose={onClose} />
      ) : (
        <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-[1fr_420px]">
          <section className="rounded-2xl bg-white p-6 text-slate-900 shadow-panel">
            <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-slate-600">
              <span className="text-lg font-semibold text-slate-900">{detail!.session.member_name ?? detail!.session.customer_name ?? 'Gast'}</span>
              <span>{detail!.session.category_name}</span>
              <span className="flex items-center gap-1">
                <Users className="h-4 w-4" /> {detail!.session.persons} Personen
              </span>
            </div>
            <BillView bill={detail!.bill} large running />
            {detail!.session.persons > 1 && (
              <p className="mt-4 text-right text-lg text-slate-600">
                pro Person ca. <b className="text-slate-900">{euro(Math.ceil(detail!.bill.totalCents / detail!.session.persons))}</b>
              </p>
            )}
          </section>

          <aside className="flex flex-col gap-4">
            {detail!.bonus.enabled && (
              <div className="rounded-2xl bg-white/10 p-5">
                <div className="mb-2 flex items-center gap-2 text-lg font-bold text-gold-300">
                  <Star className="h-5 w-5" /> Bonusprogramm
                </div>
                <div className="text-white/85">
                  Punktestand: <b className="text-white">{detail!.bonus.balance}</b>
                  {detail!.bonus.canEarn && (
                    <>
                      {' '}
                      · heute <b className="text-white">+{detail!.bonus.pointsPreview}</b>
                    </>
                  )}
                </div>
                {detail!.bonus.rewardsAvailable > 0 ? (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-white p-3 text-slate-900">
                    <div className="text-sm">
                      Freiminuten einlösen
                      <div className="text-xs text-slate-500">
                        je {detail!.bonus.redeemMinutes} Min. für {detail!.bonus.thresholdPoints} Punkte
                      </div>
                    </div>
                    <Stepper value={rewards} onChange={setRewards} max={detail!.bonus.rewardsAvailable} label="Belohnungen" />
                  </div>
                ) : (
                  <div className="mt-2 text-sm text-white/60">
                    Freispiel ab {detail!.bonus.thresholdPoints} Punkten ({detail!.bonus.redeemMinutes} Min.)
                  </div>
                )}
              </div>
            )}

            <div className="rounded-2xl bg-white/10 p-5 text-center">
              <div className="text-sm uppercase tracking-widest text-white/70">Zu bezahlen</div>
              <div className="num mt-1 text-6xl font-black text-gold-300">{euro(detail!.bill.totalCents)}</div>
            </div>

            {cardStep ? (
              <div className="rounded-2xl bg-white p-5 text-slate-900">
                <div className="mb-2 flex items-center gap-2 text-lg font-bold">
                  <CreditCard className="h-6 w-6" /> Kartenzahlung
                </div>
                <p className="mb-4 text-slate-600">
                  Bitte <b>{euro(detail!.bill.totalCents)}</b> am Kartenterminal eingeben und die erfolgreiche Zahlung hier bestätigen.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button size="lg" onClick={() => setCardStep(false)}>
                    Zurück
                  </Button>
                  <Button variant="success" size="lg" loading={pay.isPending} onClick={() => pay.mutate('karte')}>
                    Zahlung erfolgt
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Button variant="success" size="xl" className="min-h-[96px] flex-col text-xl" loading={pay.isPending} onClick={() => pay.mutate('bar')}>
                  <Banknote className="h-8 w-8" /> Bar
                </Button>
                <Button variant="gold" size="xl" className="min-h-[96px] flex-col text-xl" onClick={() => setCardStep(true)} disabled={pay.isPending}>
                  <CreditCard className="h-8 w-8" /> Karte
                </Button>
              </div>
            )}

            <div className="rounded-xl bg-white/5 p-3 [&_span]:text-white/85">
              <Toggle
                checked={autoPrint}
                onChange={(v) => {
                  setAutoPrint(v);
                  localStorage.setItem(AUTO_PRINT_KEY, v ? '1' : '0');
                }}
                label="Beleg nach Zahlung automatisch drucken"
              />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function PaidView({ detail, config, onClose }: { detail: SessionDetail; config: Config; onClose: () => void }) {
  const s = detail.session;
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-2xl bg-white p-8 text-center text-slate-900 shadow-panel">
        <CheckCircle2 className="mx-auto h-20 w-20 text-emerald-600" />
        <h2 className="mt-3 text-3xl font-black">Bezahlt</h2>
        <p className="num mt-2 text-4xl font-black">{euro(detail.bill.totalCents)}</p>
        <p className="mt-1 text-slate-600">
          {paymentLabel[s.payment_method ?? '']} · Beleg Nr. {s.receipt_no}
        </p>
        {s.member_id && (
          <p className={clsx('mt-4 rounded-xl bg-amber-50 p-3 text-amber-900')}>
            {s.bonus_points_earned ? `+${s.bonus_points_earned} Bonuspunkte · ` : ''}
            neuer Punktestand: <b>{detail.bonus.balance}</b>
          </p>
        )}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <Button size="xl" icon={<Printer className="h-6 w-6" />} onClick={() => printReceipt(detail, config.settings.business, 'receipt')}>
            Beleg drucken
          </Button>
          <Button variant="primary" size="xl" onClick={onClose} autoFocus>
            Fertig
          </Button>
        </div>
      </div>
    </div>
  );
}
