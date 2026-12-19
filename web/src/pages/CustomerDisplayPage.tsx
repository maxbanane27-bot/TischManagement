import { CSSProperties, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, Clock, LogOut, Maximize, Star } from 'lucide-react';
import { api, qs } from '../lib/api';
import { deskId } from '../lib/customerDisplay';
import { euro, fmtTime, paymentLabel } from '../lib/format';
import { useAuth, useNow } from '../lib/hooks';
import type { CustomerDisplay, DisplayPromo, DisplayView } from '../lib/types';
import { Button, Loading, Modal } from '../components/ui';

/**
 * Customer-facing screen: the bill while a desk is taking a payment, otherwise the tariffs.
 * The login "FrontBildschirm" sees nothing but this page and follows all desks; opened by a desk user
 * (/kundenanzeige on a second monitor) it follows only the desk on the same PC.
 */
export function CustomerDisplayPage() {
  const { user } = useAuth();
  const front = user?.role === 'display';
  const { data } = useQuery({
    queryKey: ['display'],
    queryFn: () => api.get<CustomerDisplay>(`/api/display${front ? '' : qs({ desk: deskId() })}`),
    refetchInterval: 10_000, // safety net if the live connection is down
    refetchIntervalInBackground: true,
  });

  return (
    <div className="cd">
      {!data ? <Loading /> : !data.view ? <Promo promo={data.promo} /> : data.view.kind === 'paid' ? <Paid view={data.view} /> : <BillScreen view={data.view} />}
      <Controls front={front} />
    </div>
  );
}

// ---------------------------------------------------------------- Tariffs

function Promo({ promo }: { promo: DisplayPromo }) {
  const now = useNow(15_000);
  const { bonus, today } = promo;
  return (
    <div className="cd-promo">
      <header className="cd-top">
        <img src="/logo-hd.png" alt={promo.business.name} />
        <div className="min-w-0 flex-1">
          <h1>Ran an den Tisch!</h1>
          <p>Preise pro Tisch und Stunde{promo.perMinute && ', minutengenau abgerechnet'}</p>
        </div>
        <div className="cd-hours num">
          <strong>{fmtTime(new Date(now))}</strong>
          <span>{today ? `Heute ${today.open} – ${today.close === '00:00' ? '24:00' : today.close} Uhr` : 'Heute geschlossen'}</span>
        </div>
      </header>

      <main className="cd-cloths">
        {promo.types.map((t) => {
          const main = t.prices.find((p) => p.isDefault) ?? t.prices[0];
          const others = t.prices.filter((p) => p !== main);
          return (
            <section key={t.id} className={clsx('cd-cloth', t.kind === 'snooker' ? 'cd-snooker' : 'cd-pool', others.length > 3 && 'cd-many')}>
              <h2>{t.name}</h2>
              <p className="cd-price num">
                {euro(main.pricePerHourCents)}
                <span>{main.name}</span>
              </p>
              {others.length > 0 && (
                <ul className="cd-balls">
                  {others.map((p, i) => (
                    <li key={p.categoryId} style={{ '--i': i } as CSSProperties}>
                      <span className={`cd-ball cd-ball-${i % 6} num`}>
                        <b>{euro(p.pricePerHourCents).replace(/^€\s*/, '')}</b>
                      </span>
                      {p.name}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </main>

      <footer className="cd-offers">
        {bonus.enabled && (
          <div className="cd-bonus">
            <Star aria-hidden />
            <div>
              <strong>
                {bonus.thresholdPoints} Punkte = {bonus.redeemMinutes} Minuten gratis
              </strong>
              <span>
                {bonus.pointsPerHour} Punkte pro Stunde für: {bonus.categories.join(', ')}
              </span>
            </div>
          </div>
        )}
        {promo.accessories.length > 0 && (
          <ul className="cd-extras num">
            {promo.accessories.slice(0, 4).map((a) => (
              <li key={a.name}>
                {a.name} <b>{euro(a.priceCents)}</b>
              </li>
            ))}
          </ul>
        )}
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- Bill

function BillScreen({ view }: { view: DisplayView }) {
  const { bill, bonus } = view;
  // customers cannot scroll: a long bill gets smaller rows instead
  const rows = bill.segments.length + bill.items.length + (bill.discountCents > 0 ? 1 : 0);
  const compact = rows + bill.segments.length * 0.4 > 4.9;
  return (
    <div className="cd-bill">
      <section className={clsx('cd-cloth cd-table', view.tableKind === 'snooker' ? 'cd-snooker' : 'cd-pool')}>
        <p className="cd-kicker">Ihr Tisch</p>
        <span className="cd-ball cd-ball-table num">
          <b>{view.tableNumber}</b>
        </span>
        <h2>{view.tableTypeName}</h2>
        <p className="cd-since num">
          <Clock aria-hidden /> seit {fmtTime(view.startedAt)} Uhr · {bill.billedMinutes} Min.
        </p>
      </section>

      <section className="cd-sheet num">
        <h1>{view.kind === 'interim' ? 'Zwischenstand' : 'Ihre Rechnung'}</h1>
        <ul className={clsx(compact && 'cd-compact')} style={{ '--rows': rows } as CSSProperties}>
          {bill.segments.map((s) => (
            <li key={s.id}>
              <div>
                <b>
                  Tisch {s.tableNumber} · {s.tableTypeName}
                </b>
                <small>
                  {s.billedMinutes} Min. à {euro(s.pricePerHourCents)}/Std.
                </small>
              </div>
              <b>{euro(s.costCents)}</b>
            </li>
          ))}
          {bill.items.map((i) => (
            <li key={`i${i.id}`}>
              <div>
                <b>
                  {i.quantity} × {i.name}
                </b>
              </div>
              <b>{euro(i.totalCents)}</b>
            </li>
          ))}
          {bill.discountCents > 0 && (
            <li className="cd-discount">
              <div>
                <b>Bonus: {bill.bonusMinutes} Freiminuten</b>
              </div>
              <b>−{euro(bill.discountCents)}</b>
            </li>
          )}
        </ul>
        <div className="cd-total">
          <span>{view.kind === 'interim' ? 'Bisher' : 'Zu bezahlen'}</span>
          <strong>{euro(bill.totalCents)}</strong>
        </div>
        <p className="cd-fine">
          inkl. {bill.vatPercent.toLocaleString('de-AT')} % MwSt. {euro(bill.vatCents)}
          {view.persons > 1 && ` · pro Person ca. ${euro(Math.ceil(bill.totalCents / view.persons))}`}
        </p>
        {bonus.enabled && (
          <p className="cd-points">
            <Star aria-hidden /> Ihr Punktestand: <b>{bonus.balance}</b>
            {bonus.points > 0 && ` · heute +${bonus.points}`}
          </p>
        )}
      </section>
    </div>
  );
}

function Paid({ view }: { view: DisplayView }) {
  return (
    <div className="cd-paid num">
      <CheckCircle2 aria-hidden />
      <h1>Vielen Dank!</h1>
      <p>
        {euro(view.bill.totalCents)} · {paymentLabel[view.paymentMethod ?? ''] ?? 'bezahlt'}
      </p>
      {view.bonus.enabled && (
        <p className="cd-points">
          <Star aria-hidden />
          {view.bonus.points > 0 && `+${view.bonus.points} Bonuspunkte · `}Punktestand <b>{view.bonus.balance}</b>
        </p>
      )}
      <p className="cd-bye">Bis zum nächsten Mal!</p>
    </div>
  );
}

// ---------------------------------------------------------------- Full screen / log out (for staff, deliberately unobtrusive)

function Controls({ front }: { front: boolean }) {
  const { logout } = useAuth();
  const [ask, setAsk] = useState(false);
  return (
    <>
      <div className="cd-controls">
        <button className="btn-icon" onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)} aria-label="Vollbild" title="Vollbild">
          <Maximize className="h-5 w-5" />
        </button>
        {front && (
          <button className="btn-icon" onClick={() => setAsk(true)} aria-label="Abmelden" title="Abmelden">
            <LogOut className="h-5 w-5" />
          </button>
        )}
      </div>
      <Modal
        open={ask}
        onClose={() => setAsk(false)}
        title="Kundenbildschirm abmelden?"
        size="sm"
        footer={
          <>
            <Button onClick={() => setAsk(false)}>Abbrechen</Button>
            <Button variant="primary" onClick={logout}>
              Abmelden
            </Button>
          </>
        }
      >
        Danach ist wieder eine Anmeldung nötig, um Tarife und Rechnungen anzuzeigen.
      </Modal>
    </>
  );
}
