import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bot } from '../../../shared/types.ts';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T = { ok: true }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('Der er ikke forbindelse til serveren. Tjek dit net, og prøv igen.', 0);
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new ApiError(data?.error ?? 'Noget gik galt. Prøv igen om lidt.', response.status);
  return data;
}

export const isReading = (bot: Bot) => bot.status === 'pending' || bot.status === 'crawling';

const AWAY_AFTER_MS = 10 * 60_000;
let lastActive = Date.now();
const onReturn = new Set<() => void>();
const isAway = () => document.hidden || Date.now() - lastActive > AWAY_AFTER_MS;

function active() {
  if (document.hidden) return;
  const returned = Date.now() - lastActive > AWAY_AFTER_MS;
  lastActive = Date.now();
  if (returned) for (const reload of onReturn) reload();
}
for (const type of ['pointermove', 'pointerdown', 'keydown', 'scroll']) window.addEventListener(type, active, { passive: true, capture: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  lastActive = Date.now();
  for (const reload of onReturn) reload();
});

/**
 * Loads data for a page, and again when the user comes back to the tab. `poll` tells how often to
 * refetch in between, e.g. while a site is being read. It pauses while nobody is looking: each call
 * wakes the database, and a forgotten tab would keep it awake all day.
 */
export function useApi<T>(path: string, poll?: number | ((data: T) => number | false)) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const result = await api<T>(path);
      if (request === latest.current) {
        setData(result);
        setError(undefined);
      }
    } catch (e) {
      if (request === latest.current) setError((e as Error).message);
    }
  }, [path]);

  useEffect(() => {
    setData(undefined);
    void reload();
    return () => void latest.current++;
  }, [reload]);

  useEffect(() => {
    const again = () => void reload();
    onReturn.add(again);
    return () => void onReturn.delete(again);
  }, [reload]);

  const pollMs = typeof poll === 'function' ? data !== undefined && poll(data) : poll;
  useEffect(() => {
    if (!pollMs) return;
    const timer = setInterval(() => {
      if (!isAway()) void reload();
    }, pollMs);
    return () => clearInterval(timer);
  }, [pollMs, reload]);

  return { data, error, reload };
}

/** Runs an action from a button or a form and keeps track of "working" and "failed". */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run };
}
