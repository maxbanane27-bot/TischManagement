import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, Save, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { addDays, isoDate } from '../lib/format';
import { holidays, inYear, planFor, seasonEnd, seasonOn } from '../lib/opening';
import { Badge, Button, Field, Loading, Toggle, useErrorToast, useToast } from './ui';

interface SeasonForm {
  name: string;
  startsOn: string;
  hours: { weekday: number; openTime: string | null; closeTime: string | null; closed: boolean }[];
}
interface ExceptionForm {
  day: string;
  openTime: string | null;
  closeTime: string | null;
  closed: boolean;
  note: string | null;
}
const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7; // 1 = Monday
const short = (day: string) => `${WEEKDAYS[weekday(day) - 1].slice(0, 2)} ${day.slice(8)}.${day.slice(5, 7)}.`;
const long = (day: string) => `${short(day)}${day.slice(0, 4)}`;

/** Opening hours: seasons and special days, edited one year at a time, saved together */
export function OpeningAdmin() {
  const toast = useToast();
  const onError = useErrorToast();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['opening'],
    queryFn: () =>
      api.get<{
        seasons: { name: string; starts_on: string; hours: { weekday: number; open_time: string | null; close_time: string | null; closed: boolean }[] }[];
        exceptions: { day: string; open_time: string | null; close_time: string | null; closed: boolean; note: string | null }[];
      }>('/api/admin/opening'),
  });
  const thisYear = Number(isoDate().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [seasons, setSeasons] = useState<SeasonForm[] | null>(null);
  const [exceptions, setExceptions] = useState<ExceptionForm[]>([]);
  useEffect(() => {
    if (!data) return;
    setSeasons(
      data.seasons.map((s) => ({
        name: s.name,
        startsOn: s.starts_on,
        hours: WEEKDAYS.map((_, i) => {
          const h = s.hours.find((x) => x.weekday === i + 1);
          return { weekday: i + 1, openTime: h?.open_time ?? '17:00', closeTime: h?.close_time ?? '00:00', closed: h?.closed ?? false };
        }),
      })),
    );
    setExceptions(data.exceptions.map((e) => ({ day: e.day, openTime: e.open_time, closeTime: e.close_time, closed: e.closed, note: e.note })));
  }, [data]);

  const save = useMutation({
    mutationFn: () => api.put('/api/admin/opening', { seasons, exceptions }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opening'] });
      toast('Öffnungszeiten gespeichert');
    },
    onError,
  });

  if (!seasons) return <Loading />;
  const ofYear = (day: string) => day.startsWith(`${year}-`);
  const updSeason = (i: number, patch: Partial<SeasonForm>) => setSeasons(seasons.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const updHour = (i: number, wd: number, patch: Partial<SeasonForm['hours'][0]>) =>
    updSeason(i, { hours: seasons[i].hours.map((h) => (h.weekday === wd ? { ...h, ...patch } : h)) });
  const updEx = (i: number, patch: Partial<ExceptionForm>) => setExceptions(exceptions.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  /** New special day, starting with the hours that would apply anyway */
  const addEx = (day: string, note: string) => {
    const h = seasonOn(day, seasons)?.hours.find((x) => x.weekday === weekday(day));
    setExceptions([...exceptions, { day, openTime: h?.openTime ?? '17:00', closeTime: h?.closeTime ?? '00:00', closed: h?.closed ?? false, note }]);
  };
  const freeDay = () => {
    let day = year === thisYear ? isoDate() : `${year}-01-01`;
    while (exceptions.some((e) => e.day === day) && ofYear(addDays(day, 1))) day = addDays(day, 1);
    return day;
  };

  const plan = planFor(year, seasons);
  const planYear = Number(plan[0].startsOn.slice(0, 4));
  const own = planYear === year;
  const carried = own && plan[0].startsOn > `${year}-01-01` ? seasonOn(`${year}-01-01`, seasons) : undefined;
  const missingHolidays = holidays(year).filter((h) => !exceptions.some((e) => e.day === h.day));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/10 p-3 text-sm text-brand-200">
        <span className="min-w-[260px] flex-1">
          Öffnungszeiten werden für die <b>Auslastung in %</b> und den Kundenbildschirm verwendet. Jede Saison gilt ab ihrem Startdatum bis zur nächsten. Schließzeit vor der Öffnungszeit = nach Mitternacht.
        </span>
        <Button variant="primary" icon={<Save className="h-5 w-5" />} loading={save.isPending} onClick={() => save.mutate()}>
          Alles speichern
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => setYear(year - 1)} disabled={year <= 2000} aria-label="Vorheriges Jahr">
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <span className="num w-20 text-center text-3xl font-black" aria-label="Jahr">{year}</span>
        <Button onClick={() => setYear(year + 1)} disabled={year >= 2100} aria-label="Nächstes Jahr">
          <ChevronRight className="h-5 w-5" />
        </Button>
        <Badge color={own ? 'green' : 'amber'}>{own ? 'eigene Zeiten' : `wie ${planYear}`}</Badge>
      </div>

      {!own && (
        <section className="card flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="min-w-[260px] flex-1">
            <p className="font-semibold">Für {year} sind noch keine eigenen Saisonen festgelegt.</p>
            <p className="text-sm text-slate-400">
              Bis dahin gelten die Saisonen aus {planYear} zu denselben Kalendertagen: {plan.map((s) => `${s.name} ab ${short(inYear(s.startsOn, year))}`).join(', ')}
            </p>
          </div>
          <Button
            variant="primary"
            icon={<Plus className="h-5 w-5" />}
            onClick={() => setSeasons([...seasons, ...plan.map((s) => ({ ...s, startsOn: inYear(s.startsOn, year) }))])}
          >
            Saisonen für {year} festlegen
          </Button>
        </section>
      )}
      {carried && (
        <p className="text-sm text-slate-400">
          Von 01.01. bis {long(addDays(plan[0].startsOn, -1))} gilt weiter <b className="text-slate-200">{carried.name}</b> aus dem Vorjahr.
        </p>
      )}
      {own && (
        <>
          <div className="grid gap-5 xl:grid-cols-2">
            {seasons.map(
              (s, i) =>
                ofYear(s.startsOn) && (
                  <section key={i} className="card min-w-0 overflow-x-auto p-4">
                    <div className="mb-3 flex flex-wrap items-end gap-2">
                      <Field label="Saison" className="min-w-[160px] flex-1">
                        <input className="input" value={s.name} onChange={(e) => updSeason(i, { name: e.target.value })} />
                      </Field>
                      <Field label="Beginnt am" className="w-44">
                        <input
                          className="input"
                          type="date"
                          min={`${year}-01-01`}
                          max={`${year}-12-31`}
                          value={s.startsOn}
                          onChange={(e) => e.target.value && updSeason(i, { startsOn: inYear(e.target.value, year) })}
                        />
                      </Field>
                      <Button variant="ghost" className="text-red-400" onClick={() => setSeasons(seasons.filter((_, j) => j !== i))} aria-label="Saison löschen" disabled={seasons.length <= 1}>
                        <Trash2 className="h-5 w-5" />
                      </Button>
                    </div>
                    <p className="mb-2 text-sm font-semibold text-amber-200">
                      {long(s.startsOn)} – {long(seasonEnd(s, seasons))}
                    </p>
                    <table className="w-full text-sm">
                      <tbody>
                        {s.hours.map((h) => (
                          <tr key={h.weekday} className="border-t border-white/5">
                            <td className="py-1.5 pr-2 font-medium">{WEEKDAYS[h.weekday - 1]}</td>
                            <td className="py-1.5">
                              <input type="time" className="input py-1.5" disabled={h.closed} value={h.openTime ?? ''} onChange={(e) => updHour(i, h.weekday, { openTime: e.target.value })} aria-label="Öffnet" />
                            </td>
                            <td className="px-1 text-slate-500">–</td>
                            <td className="py-1.5">
                              <input type="time" className="input py-1.5" disabled={h.closed} value={h.closeTime ?? ''} onChange={(e) => updHour(i, h.weekday, { closeTime: e.target.value })} aria-label="Schließt" />
                            </td>
                            <td className="py-1.5 pl-3">
                              <Toggle checked={h.closed} onChange={(v) => updHour(i, h.weekday, { closed: v })} label="Ruhetag" />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                ),
            )}
          </div>
          <Button
            icon={<Plus className="h-5 w-5" />}
            onClick={() =>
              setSeasons([...seasons, { name: 'Neue Saison', startsOn: `${year}-01-01`, hours: WEEKDAYS.map((_, i) => ({ weekday: i + 1, openTime: '17:00', closeTime: '00:00', closed: false })) }])
            }
          >
            Saison hinzufügen
          </Button>
        </>
      )}

      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">Sondertage {year} (Feiertage, Events)</h2>
          <Button icon={<Plus className="h-5 w-5" />} onClick={() => addEx(freeDay(), '')}>
            Sondertag
          </Button>
        </div>
        {missingHolidays.length > 0 && (
          <div className="mb-4">
            <p className="mb-2 text-sm text-slate-400">Feiertage {year} mit normalen Öffnungszeiten – antippen, um eigene Zeiten festzulegen:</p>
            <div className="flex flex-wrap gap-2">
              {missingHolidays.map((h) => (
                <button
                  key={h.day}
                  type="button"
                  onClick={() => addEx(h.day, h.name)}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-sm hover:border-white/30"
                >
                  <Plus className="h-4 w-4 text-slate-400" />
                  <span className="num font-semibold">{short(h.day)}</span> {h.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="table-std">
            <thead>
              <tr>
                <th>Tag</th>
                <th>Datum</th>
                <th>Öffnet</th>
                <th>Schließt</th>
                <th>Geschlossen</th>
                <th>Notiz</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {!exceptions.some((e) => ofYear(e.day)) && (
                <tr>
                  <td colSpan={7} className="py-4 text-center text-slate-400">Keine Sondertage für {year}.</td>
                </tr>
              )}
              {exceptions.map(
                (e, i) =>
                  ofYear(e.day) && (
                    <tr key={i}>
                      <td className="font-semibold">{WEEKDAYS[weekday(e.day) - 1]}</td>
                      <td>
                        <input
                          type="date"
                          className="input py-1.5"
                          min={`${year}-01-01`}
                          max={`${year}-12-31`}
                          value={e.day}
                          onChange={(ev) => ev.target.value && updEx(i, { day: inYear(ev.target.value, year) })}
                          aria-label="Datum"
                        />
                      </td>
                      <td><input type="time" className="input py-1.5" disabled={e.closed} value={e.openTime ?? ''} onChange={(ev) => updEx(i, { openTime: ev.target.value })} aria-label="Öffnet" /></td>
                      <td><input type="time" className="input py-1.5" disabled={e.closed} value={e.closeTime ?? ''} onChange={(ev) => updEx(i, { closeTime: ev.target.value })} aria-label="Schließt" /></td>
                      <td><Toggle checked={e.closed} onChange={(v) => updEx(i, { closed: v })} label="" /></td>
                      <td><input className="input py-1.5" value={e.note ?? ''} onChange={(ev) => updEx(i, { note: ev.target.value })} aria-label="Notiz" /></td>
                      <td>
                        <Button size="sm" variant="ghost" className="text-red-400" onClick={() => setExceptions(exceptions.filter((_, j) => j !== i))} aria-label="Sondertag löschen">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ),
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
