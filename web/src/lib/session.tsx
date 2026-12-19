import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppConfig, Me } from '../../../shared/types.ts';
import { api } from './api.ts';

interface Session {
  /** undefined while loading, null when logged out. */
  me: Me | null | undefined;
  config: AppConfig | undefined;
  refresh: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>();
  const [config, setConfig] = useState<AppConfig>();

  const refresh = useCallback(async () => {
    const result = await api<{ me: Me | null }>('/me').catch(() => ({ me: null }));
    setMe(result.me);
  }, []);

  useEffect(() => {
    void refresh();
    api<AppConfig>('/config').then(setConfig, () => undefined);
  }, [refresh]);

  return <SessionContext value={{ me, config, refresh }}>{children}</SessionContext>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside SessionProvider');
  return session;
}
