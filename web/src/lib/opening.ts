import { addDays } from './format';

/** Same day and month in another year (29 February becomes 1 March if that year has none) */
export const inYear = (date: string, year: number) => {
  const [, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1, d)).toISOString().slice(0, 10);
};

const yearOf = (date: string) => Number(date.slice(0, 4));

/**
 * The seasons that apply to a year, sorted: its own, otherwise those of the latest earlier year that has some.
 * Same rule as planFor() in server/src/opening.ts.
 */
export function planFor<S extends { startsOn: string }>(year: number, seasons: S[]): S[] {
  const years = seasons.map((s) => yearOf(s.startsOn));
  const earlier = years.filter((y) => y <= year);
  const planYear = earlier.length ? Math.max(...earlier) : Math.min(...years);
  return seasons.filter((s) => yearOf(s.startsOn) === planYear).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
}

export function seasonOn<S extends { startsOn: string }>(date: string, seasons: S[]): S | undefined {
  const year = yearOf(date);
  return planFor(year, seasons).filter((s) => s.startsOn.slice(5) <= date.slice(5)).at(-1) ?? planFor(year - 1, seasons).at(-1);
}

/** Last day of a season: the day before the next one starts, if need be in the following year */
export function seasonEnd<S extends { startsOn: string }>(season: S, seasons: S[]): string {
  const year = yearOf(season.startsOn);
  const next = planFor(year, seasons).find((s) => s.startsOn > season.startsOn)?.startsOn ?? inYear(planFor(year + 1, seasons)[0].startsOn, year + 1);
  return addDays(next, -1);
}

function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

/** Austrian public holidays plus Heiligabend and Silvester */
export function holidays(year: number): { day: string; name: string }[] {
  const easter = easterSunday(year);
  return [
    { day: `${year}-01-01`, name: 'Neujahr' },
    { day: `${year}-01-06`, name: 'Heilige Drei Könige' },
    { day: addDays(easter, 1), name: 'Ostermontag' },
    { day: `${year}-05-01`, name: 'Staatsfeiertag' },
    { day: addDays(easter, 39), name: 'Christi Himmelfahrt' },
    { day: addDays(easter, 50), name: 'Pfingstmontag' },
    { day: addDays(easter, 60), name: 'Fronleichnam' },
    { day: `${year}-08-15`, name: 'Mariä Himmelfahrt' },
    { day: `${year}-10-26`, name: 'Nationalfeiertag' },
    { day: `${year}-11-01`, name: 'Allerheiligen' },
    { day: `${year}-12-08`, name: 'Mariä Empfängnis' },
    { day: `${year}-12-24`, name: 'Heiligabend' },
    { day: `${year}-12-25`, name: 'Christtag' },
    { day: `${year}-12-26`, name: 'Stefanitag' },
    { day: `${year}-12-31`, name: 'Silvester' },
  ].sort((a, b) => a.day.localeCompare(b.day));
}
