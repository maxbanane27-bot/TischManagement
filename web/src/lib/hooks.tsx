import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { Config, User } from './types';

// ---------------------------------------------------------------- Auth

interface AuthState {
  user: User | null;
  loading: boolean;
  setUser: (u: User | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    api
      .get<User>('/api/auth/me')
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
    const onUnauthorized = () => setUser(null);
    window.addEventListener('tm:unauthorized', onUnauthorized);
    return () => window.removeEventListener('tm:unauthorized', onUnauthorized);
  }, []);

  const logout = async () => {
    await api.post('/api/auth/logout').catch(() => undefined);
    qc.clear();
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, loading, setUser, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
export const useIsAdmin = () => useAuth().user?.role === 'admin';

// ---------------------------------------------------------------- Live updates (Server-Sent Events)

const topicQueries: Record<string, string[]> = {
  floor: ['floor', 'session', 'recent', 'display'],
  sessions: ['receipts', 'daily', 'stats', 'recent', 'member'],
  reservations: ['reservations', 'floor'],
  members: ['members', 'member', 'clubs', 'club'],
  clubs: ['clubs', 'club', 'config'],
  config: ['config', 'floor', 'opening', 'display'],
  display: ['display'],
};

export function useLiveUpdates(enabled: boolean) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    let es: EventSource | null = null;
    const open = () => {
      if (es) return;
      es = new EventSource('/api/events');
      es.onopen = () => {
        setConnected(true);
        qc.invalidateQueries(); // catch up on anything missed while disconnected
      };
      es.onerror = () => setConnected(false);
      es.addEventListener('change', (e) => {
        const { topics } = JSON.parse((e as MessageEvent).data) as { topics: string[] };
        const keys = new Set(topics.flatMap((t) => topicQueries[t] ?? []));
        keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      });
    };
    const close = () => {
      es?.close();
      es = null;
    };
    open();
    // Browsers keep a left page alive in the back/forward cache, including this connection. They allow only
    // 6 connections per server, so after a few reloads nothing would load any more.
    window.addEventListener('pagehide', close);
    window.addEventListener('pageshow', open);
    return () => {
      window.removeEventListener('pagehide', close);
      window.removeEventListener('pageshow', open);
      close();
    };
  }, [enabled, qc]);
  return connected;
}

// ---------------------------------------------------------------- Data

export function useConfig() {
  return useQuery({ queryKey: ['config'], queryFn: () => api.get<Config>('/api/config'), staleTime: 60_000 });
}

/** Ticking clock, aligned with the server time to avoid wrong minutes on PCs with a wrong clock */
let serverOffset = 0;
export function setServerTime(iso: string) {
  serverOffset = new Date(iso).getTime() - Date.now();
}
export const serverNow = () => Date.now() + serverOffset;

export function useNow(intervalMs = 10_000) {
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
