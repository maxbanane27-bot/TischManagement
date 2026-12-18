import { FormEvent, useState } from 'react';
import { LogIn } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/hooks';
import type { User } from '../lib/types';
import { Button, Field } from '../components/ui';

export function LoginPage() {
  const { setUser } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setUser(await api.post<User>('/api/auth/login', { username, password }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm overflow-hidden rounded-2xl bg-brand-800 shadow-panel ring-1 ring-white/10">
        <div className="flex flex-col items-center bg-brand-400 px-6 py-5">
          <img src="/logo-hd.png" alt="Patricks Rankweil" className="w-52" />
        </div>
        <div className="space-y-4 p-6">
          <h1 className="text-center text-xl font-bold text-white">Tischverwaltung</h1>
          <Field label="Benutzername">
            <input className="input" autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
          </Field>
          <Field label="Passwort">
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && <div className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700" role="alert">{error}</div>}
          <Button type="submit" variant="gold" size="lg" className="w-full" loading={busy} icon={<LogIn className="h-5 w-5" />}>
            Anmelden
          </Button>
        </div>
      </form>
    </div>
  );
}
