import type { Config } from '../lib/types';
import { ChoiceGrid } from './ui';

export const activeStaff = (config: Config) => config.staff.filter((s) => s.active);

/** "Wer storniert?" - nobody is preselected, so a name is always a deliberate choice */
export function StaffChoice({ config, value, onChange }: { config: Config; value: number | null; onChange: (id: number) => void }) {
  const team = activeStaff(config);
  return (
    <div>
      <h3 className="label">Wer storniert?</h3>
      {team.length === 0 ? (
        <p className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-200">
          Es sind noch keine Namen angelegt, die Stornierung wird ohne Namen gespeichert. Namen anlegen: Verwaltung → Theken-Team.
        </p>
      ) : (
        <ChoiceGrid columns={3} value={value} onChange={onChange} options={team.map((s) => ({ value: s.id, label: s.name }))} />
      )}
    </div>
  );
}
