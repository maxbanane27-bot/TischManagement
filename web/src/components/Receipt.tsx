import { euro, fmtDateTime, fmtTime, paymentLabel } from '../lib/format';
import { printElement, receiptCss } from '../lib/print';
import { api } from '../lib/api';
import type { Settings, SessionDetail } from '../lib/types';

type Kind = 'receipt' | 'interim' | 'copy';

/** Printable customer receipt (80 mm). Plain markup, rendered to HTML for printing. */
export function Receipt({ detail, business, kind }: { detail: SessionDetail; business: Settings['business']; kind: Kind }) {
  const { session: s, bill } = detail;
  const cancelled = s.status === 'cancelled';
  return (
    <div>
      <div className="head">
        <img className="logo" src={`${window.location.origin}/logo.png`} alt="" />
        <h1>{business.name}</h1>
        <div>{business.address}</div>
        {business.phone && <div>Tel. {business.phone}</div>}
        {business.uid && <div>UID: {business.uid}</div>}
      </div>
      <hr />
      {kind === 'interim' ? (
        <div className="stamp">ZWISCHENSTAND – keine Rechnung</div>
      ) : (
        <table>
          <tbody>
            <tr>
              <td className="b">{cancelled ? 'Storno-Beleg' : 'Beleg'} Nr.</td>
              <td className="r b">{s.receipt_no ?? '–'}</td>
            </tr>
            <tr>
              <td>Datum</td>
              <td className="r">{fmtDateTime(s.ended_at)}</td>
            </tr>
          </tbody>
        </table>
      )}
      {kind === 'copy' && <div className="stamp">DUPLIKAT</div>}
      <table>
        <tbody>
          <tr>
            <td>Beginn</td>
            <td className="r">{fmtDateTime(s.started_at)}</td>
          </tr>
          <tr>
            <td>Personen</td>
            <td className="r">{s.persons}</td>
          </tr>
          <tr>
            <td>Tarif</td>
            <td className="r">{s.category_name}</td>
          </tr>
          {s.member_name && (
            <tr>
              <td>Mitglied</td>
              <td className="r">
                {s.member_name}
                {s.member_no ? ` (${s.member_no})` : ''}
              </td>
            </tr>
          )}
          {!s.member_name && s.customer_name && (
            <tr>
              <td>Kunde</td>
              <td className="r">{s.customer_name}</td>
            </tr>
          )}
        </tbody>
      </table>
      <hr />
      <table className="num">
        <tbody>
          {bill.segments.map((sg, i) => (
            <tr key={i}>
              <td>
                Tisch {sg.tableNumber} {sg.tableTypeName}
                <br />
                <span className="muted">
                  {fmtTime(sg.startedAt)}–{fmtTime(sg.endedAt ?? new Date())} · {sg.billedMinutes} Min. à {euro(sg.pricePerHourCents)}/h
                </span>
              </td>
              <td className="r">{euro(sg.costCents)}</td>
            </tr>
          ))}
          {bill.items.map((it, i) => (
            <tr key={`i${i}`}>
              <td>
                {it.quantity} × {it.name}
              </td>
              <td className="r">{euro(it.totalCents)}</td>
            </tr>
          ))}
          {bill.discountCents > 0 && (
            <tr>
              <td>Bonus {bill.bonusMinutes} Freiminuten</td>
              <td className="r">−{euro(bill.discountCents)}</td>
            </tr>
          )}
          {cancelled && bill.totalCents === 0 && (
            <tr>
              <td colSpan={2}>Storniert – keine Kosten ({s.cancel_reason})</td>
            </tr>
          )}
          <tr className="total">
            <td>{kind === 'interim' ? 'Stand' : 'Summe'} EUR</td>
            <td className="r">{euro(bill.totalCents)}</td>
          </tr>
          <tr>
            <td className="muted">
              inkl. {bill.vatPercent} % MwSt. (Netto {euro(bill.netCents)})
            </td>
            <td className="r muted">{euro(bill.vatCents)}</td>
          </tr>
          {kind !== 'interim' && s.payment_method && (
            <tr>
              <td>Bezahlt</td>
              <td className="r">{paymentLabel[s.payment_method]}</td>
            </tr>
          )}
        </tbody>
      </table>
      {s.member_id && kind !== 'interim' && (s.bonus_points_earned || s.bonus_points_redeemed) ? (
        <>
          <hr />
          <table>
            <tbody>
              {!!s.bonus_points_redeemed && (
                <tr>
                  <td>Bonuspunkte eingelöst</td>
                  <td className="r">−{s.bonus_points_redeemed}</td>
                </tr>
              )}
              {!!s.bonus_points_earned && (
                <tr>
                  <td>Bonuspunkte gutgeschrieben</td>
                  <td className="r">+{s.bonus_points_earned}</td>
                </tr>
              )}
              <tr>
                <td className="b">Punktestand</td>
                <td className="r b">{detail.bonus.balance}</td>
              </tr>
            </tbody>
          </table>
        </>
      ) : null}
      <hr />
      {kind === 'interim' && <div className="c muted">Stand: {fmtDateTime(new Date())}</div>}
      {business.receiptFooter && <div className="note">{business.receiptFooter}</div>}
    </div>
  );
}

export function printReceipt(detail: SessionDetail, business: Settings['business'], kind: Kind) {
  printElement(<Receipt detail={detail} business={business} kind={kind} />, receiptCss, kind === 'interim' ? 'Zwischenstand' : `Beleg ${detail.session.receipt_no ?? ''}`);
}

/** Load a finished booking and print it as duplicate */
export async function reprintReceipt(sessionId: number) {
  const data = await api.get<SessionDetail & { business: Settings['business'] }>(`/api/receipts/${sessionId}`);
  printReceipt(data, data.business, 'copy');
}
