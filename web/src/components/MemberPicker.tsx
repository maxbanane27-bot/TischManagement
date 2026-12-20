import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Search, Star } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import type { Member } from '../lib/types';
import { Spinner } from './ui';

export function MemberAvatar({ member, size = 48, className }: { member: Pick<Member, 'id' | 'first_name' | 'last_name' | 'has_photo'>; size?: number; className?: string }) {
  const initials = `${member.first_name[0] ?? ''}${member.last_name[0] ?? ''}`.toUpperCase();
  if (member.has_photo) {
    return (
      <img
        src={`/api/members/${member.id}/photo`}
        alt={`${member.first_name} ${member.last_name}`}
        className={clsx('shrink-0 rounded-xl bg-white/15 object-cover', className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className={clsx('flex shrink-0 items-center justify-center rounded-xl bg-brand-600 font-bold text-brand-100', className)}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}

export function MemberPicker({ onSelect, autoFocus }: { onSelect: (m: Member) => void; autoFocus?: boolean }) {
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search.trim());
  const { data, isFetching } = useQuery({
    queryKey: ['members', 'search', debounced],
    queryFn: () => api.get<Member[]>(`/api/members${qs({ search: debounced })}`),
    enabled: debounced.length >= 2,
  });

  return (
    <div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
        <input
          className="input pl-10"
          placeholder="Mitglied suchen: Name, Nummer, Club …"
          value={search}
          autoFocus={autoFocus}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && data?.length === 1) {
              e.preventDefault();
              onSelect(data[0]);
            }
          }}
        />
        {isFetching && <Spinner className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2" />}
      </div>
      {debounced.length >= 2 && data && (
        <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-white/10">
          {data.length === 0 && <div className="p-3 text-sm text-slate-400">Kein Mitglied gefunden.</div>}
          {data.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelect(m)}
              className="flex w-full items-center gap-3 border-b border-white/5 p-2 text-left last:border-0 hover:bg-white/10"
            >
              <MemberAvatar member={m} size={52} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-white">
                  {m.first_name} {m.last_name} {m.member_no && <span className="font-normal text-slate-400">· {m.member_no}</span>}
                </div>
                <div className="truncate text-sm text-slate-400">
                  {m.category_name}
                  {m.club_name && ` · ${m.club_name}`}
                </div>
                <div className="truncate text-sm text-slate-400">{m.email || 'keine E-Mail'}</div>
              </div>
              <div className="flex items-center gap-1 text-sm font-semibold text-amber-300">
                <Star className="h-4 w-4" /> {m.bonus_points}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
