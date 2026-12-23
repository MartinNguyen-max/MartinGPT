/** Cloudflare Workers AI over its OpenAI-compatible API. Free up to 10,000 neurons a day, UTC. */
export interface CloudflareAccount {
  accountId: string;
  token: string;
  /** Only the tests change this. */
  baseURL?: string;
}

export class CloudflareError extends Error {
  /** The free allowance for today is used up; it returns at midnight UTC. */
  quotaUsed: boolean;

  constructor(status: number, body: string) {
    super(`Cloudflare answered ${status}: ${body.slice(0, 300)}`);
    // 429 also means "too busy right now", which passes, so the code decides.
    this.quotaUsed = status === 429 && /\b(3036|4006)\b|daily free allocation/i.test(body);
  }
}

export async function cloudflare(account: CloudflareAccount, path: string, body: unknown, signal: AbortSignal): Promise<Response> {
  const base = account.baseURL ?? `https://api.cloudflare.com/client/v4/accounts/${account.accountId}/ai/v1`;
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${account.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw new CloudflareError(response.status, await response.text().catch(() => ''));
  return response;
}
