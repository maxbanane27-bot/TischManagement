import { useState } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import {
  BarChart3, CalendarDays, FileText, KeyRound, LayoutDashboard, LogOut, Receipt, Settings, Shield, Trophy, UsersRound, Wifi, WifiOff,
} from 'lucide-react';
import { useAuth, useLiveUpdates, useNow } from './lib/hooks';
import { api } from './lib/api';
import { Button, Field, Loading, Modal, useErrorToast, useToast } from './components/ui';
import { LoginPage } from './pages/LoginPage';
import { FloorPage } from './pages/FloorPage';
import { ReservationsPage } from './pages/ReservationsPage';
import { MembersPage } from './pages/MembersPage';
import { ClubsPage } from './pages/ClubsPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { DailyReportPage } from './pages/DailyReportPage';
import { StatsPage } from './pages/StatsPage';
import { AdminPage } from './pages/AdminPage';
import { CustomerDisplayPage } from './pages/CustomerDisplayPage';
import { fmtTime } from './lib/format';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="*" element={<Authenticated />} />
      </Routes>
    </BrowserRouter>
  );
}

function Authenticated() {
  const { user, loading } = useAuth();
  const connected = useLiveUpdates(!!user);
  const { pathname } = useLocation();
  if (loading) return <Loading />;
  if (!user) return <LoginPage />;
  if (user.role === 'display' || pathname === '/kundenanzeige') return <CustomerDisplayPage />;
  const admin = user.role === 'admin';
  return (
    <div className="flex h-full flex-col">
      <Header connected={connected} />
      <main className="min-h-0 flex-1">
        <Routes>
          <Route path="/" element={<FloorPage />} />
          <Route path="/reservierungen" element={<Scroll><ReservationsPage /></Scroll>} />
          <Route path="/mitglieder" element={<Scroll><MembersPage /></Scroll>} />
          <Route path="/clubs" element={<Scroll><ClubsPage /></Scroll>} />
          <Route path="/belege" element={<Scroll><ReceiptsPage /></Scroll>} />
          <Route path="/tagesabschluss" element={<Scroll><DailyReportPage /></Scroll>} />
          {admin && <Route path="/statistik" element={<Scroll><StatsPage /></Scroll>} />}
          {admin && <Route path="/verwaltung" element={<Scroll><AdminPage /></Scroll>} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function Scroll({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1500px] p-4 md:p-6">{children}</div>
    </div>
  );
}

function Header({ connected }: { connected: boolean }) {
  const { user, logout } = useAuth();
  const admin = user?.role === 'admin';
  const now = useNow(15_000);
  const location = useLocation();
  const [pwOpen, setPwOpen] = useState(false);
  const links = [
    { to: '/', label: 'Tische', icon: LayoutDashboard },
    { to: '/reservierungen', label: 'Reservierungen', icon: CalendarDays },
    { to: '/mitglieder', label: 'Mitglieder', icon: UsersRound },
    { to: '/clubs', label: 'Clubs', icon: Trophy },
    { to: '/belege', label: 'Belege', icon: Receipt },
    { to: '/tagesabschluss', label: 'Tagesabschluss', icon: FileText },
    ...(admin
      ? [
          { to: '/statistik', label: 'Statistik', icon: BarChart3 },
          { to: '/verwaltung', label: 'Verwaltung', icon: Settings },
        ]
      : []),
  ];
  return (
    <header className="app-header z-10 flex items-center gap-2 px-3 text-white">
      <NavLink to="/" className="my-1.5 mr-2 shrink-0 overflow-hidden rounded-lg bg-brand-400" aria-label="Startseite">
        <img src="/logo-hd.png" alt="Patricks Rankweil" className="h-11 px-1" />
      </NavLink>
      <nav className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto" aria-label="Hauptnavigation">
        {links.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            title={label}
            aria-label={label}
            className={({ isActive }) =>
              clsx(
                'flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-3 text-[15px] font-semibold transition',
                isActive ? 'nav-active text-gold-300' : 'text-white/75 hover:bg-white/10 hover:text-white',
              )
            }
          >
            <Icon className="h-5 w-5" />
            <span className={clsx(location.pathname === to ? 'inline' : 'hidden 2xl:inline')}>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="flex shrink-0 items-center gap-3">
        <span className={clsx('hidden items-center gap-1 text-xs sm:flex', connected ? 'text-emerald-300' : 'text-red-300')} title={connected ? 'Live-Verbindung aktiv' : 'Verbindung unterbrochen'}>
          {connected ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
        </span>
        <span className="num hidden text-xl font-bold text-white/90 md:block">{fmtTime(new Date(now))}</span>
        <div className="flex items-center gap-1 border-l border-white/15 pl-3">
          <button onClick={() => setPwOpen(true)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/10" title="Passwort ändern">
            {admin ? <Shield className="h-5 w-5 text-gold-400" /> : <KeyRound className="h-5 w-5 text-white/60" />}
            <span className="hidden leading-tight xl:block">
              <span className="block text-sm font-semibold">{user?.display_name}</span>
              <span className="block text-xs text-white/60">{admin ? 'Administrator' : 'Theke'}</span>
            </span>
          </button>
          <button onClick={logout} className="btn-icon" aria-label="Abmelden" title="Abmelden">
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </div>
      {pwOpen && <PasswordDialog onClose={() => setPwOpen(false)} />}
    </header>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const onError = useErrorToast();
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/api/auth/password', { current, next });
      toast('Passwort geändert');
      onClose();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Eigenes Passwort ändern"
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!current || next.length < 4}>
            Speichern
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Aktuelles Passwort">
          <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
        </Field>
        <Field label="Neues Passwort" hint="Mindestens 4 Zeichen">
          <input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
