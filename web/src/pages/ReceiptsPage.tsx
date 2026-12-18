import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, Search } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import { addDays, euro, fmtDate, fmtTime, isoDate, paymentLabel, statusLabel } from '../lib/format';
import { Badge, Button, Field, Loading, PageHeader, useErrorToast } from '../components/ui';
import { reprintReceipt } from '../components/Receipt';

interface ReceiptRow {
  id: number;
  status: string;
  receipt_no: number | null;
  business_date: string;
  started_at: string;
  ended_at: string;
  total_cents: number;
  payment_method: string | null;
  persons: number;
  billed_minutes: number;
  customer_name: string | null;
  category_name: string;
  member_name: string | null;
  tables: string;
}

export function ReceiptsPage() {
  const onError = useErrorToast();
  const [from, setFrom] = useState(addDays(isoDate(), -7));
  const [to, setTo] = useState(isoDate());
  const [search, setSearch] = useState('');
  const [table, setTable] = useState('');
  const s = useDebounced(search.trim());
  const t = useDebounced(table.trim());
  const { data } = useQuery({
    queryKey: ['receipts', from, to, s, t],
    queryFn: () => api.get<ReceiptRow[]>(`/api/receipts${qs({ from, to, search: s, tableNumber: t || undefined })}`),
  });

  return (
    <>
      <PageHeader title="Belege">Abgeschlossene Buchungen suchen und Belege erneut drucken (Duplikat).</PageHeader>
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Von">
          <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Bis">
          <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Suche (Name, Mitglied, Beleg-Nr.)">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input className="input pl-10" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </Field>
        <Field label="Tischnummer">
          <input className="input" inputMode="numeric" value={table} onChange={(e) => setTable(e.target.value.replace(/\D/g, ''))} />
        </Field>
      </div>
      {!data ? (
        <Loading />
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-std">
            <thead>
              <tr>
                <th>Beleg</th>
                <th>Datum</th>
                <th>Zeit</th>
                <th>Tisch</th>
                <th>Kunde</th>
                <th>Dauer</th>
                <th className="text-right">Betrag</th>
                <th>Zahlung</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-slate-500">
                    Keine Belege gefunden.
                  </td>
                </tr>
              )}
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="num font-bold">{r.receipt_no ?? '–'}</td>
                  <td>{fmtDate(r.business_date)}</td>
                  <td className="num whitespace-nowrap">
                    {fmtTime(r.started_at)}–{fmtTime(r.ended_at)}
                  </td>
                  <td>{r.tables}</td>
                  <td>
                    {r.member_name ?? r.customer_name ?? '–'} <span className="text-slate-500">· {r.category_name}</span>
                  </td>
                  <td>{r.billed_minutes} Min.</td>
                  <td className="num text-right font-semibold">{euro(r.total_cents)}</td>
                  <td>{r.status === 'cancelled' ? <Badge color="red">{statusLabel[r.status]}</Badge> : paymentLabel[r.payment_method ?? '']}</td>
                  <td className="text-right">
                    {r.receipt_no && (
                      <Button size="sm" icon={<Printer className="h-4 w-4" />} onClick={() => reprintReceipt(r.id).catch(onError)}>
                        Drucken
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
