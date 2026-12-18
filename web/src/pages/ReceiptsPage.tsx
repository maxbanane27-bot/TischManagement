import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, Search } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import { addDays, euro, fmtDate, fmtTime, isoDate, paymentLabel, statusLabel } from '../lib/format';
import { Badge, Button, Field, Loading, PageHeader, SortState, SortTh, useErrorToast } from '../components/ui';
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

type SortKey = 'receipt' | 'date' | 'time' | 'table' | 'customer' | 'minutes' | 'amount' | 'payment';

/** Minutes since midnight of the business day (Vienna time), so 00:30 after a late evening sorts after 23:59. */
const timeOfDay = (r: ReceiptRow) => {
  const [h, m] = fmtTime(r.started_at).split(':').map(Number);
  return h * 60 + m + (isoDate(new Date(r.started_at)) > r.business_date ? 1440 : 0);
};
const customerOf = (r: ReceiptRow) => r.member_name ?? r.customer_name ?? '';
const paymentOf = (r: ReceiptRow) => (r.status === 'cancelled' ? statusLabel[r.status] : paymentLabel[r.payment_method ?? ''] ?? '');

/** Compare values of one column; empty values (no receipt number, no name) always go last. */
const SORTERS: Record<SortKey, (a: ReceiptRow, b: ReceiptRow) => number> = {
  receipt: (a, b) => (a.receipt_no ?? 0) - (b.receipt_no ?? 0),
  date: (a, b) => a.business_date.localeCompare(b.business_date) || a.started_at.localeCompare(b.started_at),
  time: (a, b) => timeOfDay(a) - timeOfDay(b),
  table: (a, b) => parseInt(a.tables, 10) - parseInt(b.tables, 10) || a.tables.localeCompare(b.tables, 'de', { numeric: true }),
  customer: (a, b) =>
    customerOf(a).localeCompare(customerOf(b), 'de', { sensitivity: 'base' }) || a.category_name.localeCompare(b.category_name, 'de'),
  minutes: (a, b) => a.billed_minutes - b.billed_minutes,
  amount: (a, b) => a.total_cents - b.total_cents,
  payment: (a, b) => paymentOf(a).localeCompare(paymentOf(b), 'de'),
};
const isEmpty: Partial<Record<SortKey, (r: ReceiptRow) => boolean>> = {
  receipt: (r) => r.receipt_no == null,
  customer: (r) => !customerOf(r),
};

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
  const [sort, setSort] = useState<SortState<SortKey> | null>(null);
  const rows = useMemo(() => {
    if (!data || !sort) return data; // default: newest first, as delivered by the server
    const cmp = SORTERS[sort.key];
    const empty = isEmpty[sort.key];
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...data].sort((a, b) => {
      if (empty) {
        const ea = empty(a), eb = empty(b);
        if (ea !== eb) return ea ? 1 : -1;
      }
      return sign * cmp(a, b);
    });
  }, [data, sort]);
  const th = (label: string, key: SortKey, align?: 'right') => <SortTh label={label} sortKey={key} sort={sort} onSort={setSort} align={align} />;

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
            <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
            <input className="input pl-10" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </Field>
        <Field label="Tischnummer">
          <input className="input" inputMode="numeric" value={table} onChange={(e) => setTable(e.target.value.replace(/\D/g, ''))} />
        </Field>
      </div>
      {!rows ? (
        <Loading />
      ) : (
        /* own scroll area limited to the screen height, so the column headers (sort buttons) stay visible */
        <div className="card overflow-auto" style={{ maxHeight: 'max(24rem, calc(100dvh - 19rem))' }}>
          <table className="table-std table-sticky">
            <thead>
              <tr>
                {th('Beleg', 'receipt')}
                {th('Datum', 'date')}
                {th('Zeit', 'time')}
                {th('Tisch', 'table')}
                {th('Kunde', 'customer')}
                {th('Dauer', 'minutes')}
                {th('Betrag', 'amount', 'right')}
                {th('Zahlung', 'payment')}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-slate-400">
                    Keine Belege gefunden.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="num font-bold">{r.receipt_no ?? '–'}</td>
                  <td>{fmtDate(r.business_date)}</td>
                  <td className="num whitespace-nowrap">
                    {fmtTime(r.started_at)}–{fmtTime(r.ended_at)}
                  </td>
                  <td>{r.tables}</td>
                  <td>
                    {r.member_name ?? r.customer_name ?? '–'} <span className="text-slate-400">· {r.category_name}</span>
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
