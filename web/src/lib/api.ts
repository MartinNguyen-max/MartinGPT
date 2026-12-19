import { useCallback, useEffect, useRef, useState } from 'react';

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

/** Loads data for a page. `pollMs` refetches while it is set, e.g. while a site is being read. */
export function useApi<T>(path: string, pollMs?: number) {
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
    if (!pollMs) return;
    const timer = setInterval(() => void reload(), pollMs);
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
