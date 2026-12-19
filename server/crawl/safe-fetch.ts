import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Agent, fetch } from 'undici';

/**
 * Visitors type the URLs we fetch, so every request must be kept away from our own network.
 * The address check runs inside the socket's DNS lookup. The address we check is therefore the one
 * we connect to, which also stops DNS rebinding, and redirects get the same treatment.
 */

export const USER_AGENT = 'MartinGPTBot/0.1';

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
// Only 2000::/3 is public unicast; these ranges inside it embed or hide other addresses.
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
for (const [net, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return publicV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

export class FetchError extends Error {
  code: 'blocked' | 'invalid' | 'network' | 'timeout' | 'too-large' | 'redirects';

  constructor(code: FetchError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

export interface FetchedPage {
  url: string;
  status: number;
  contentType: string;
  headers: Record<string, string>;
  body: Buffer;
}

export interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: Buffer | undefined;
  timeoutMs?: number;
  maxBytes?: number;
  signal?: AbortSignal | undefined;
}

export type SafeFetch = (url: string, options?: FetchOptions) => Promise<FetchedPage>;

const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    const safe = addresses.filter((a) => isPublicAddress(a.address));
    const first = safe[0];
    if (!first) {
      return callback(new FetchError('blocked', `${hostname} is not a public address`), '', 0);
    }
    if (options.all) {
      // Node's types only describe the single-address form of this callback.
      (callback as unknown as (e: null, list: typeof safe) => void)(null, safe);
    } else {
      callback(null, first.address, first.family);
    }
  });
};

/** `allowPrivate` exists for tests and the eval, which serve fixture sites from localhost. */
export function createSafeFetch({ allowPrivate = false } = {}): SafeFetch {
  const agent = new Agent({
    connect: { timeout: 8000, ...(allowPrivate ? {} : { lookup: publicLookup }) },
    headersTimeout: 12_000,
    bodyTimeout: 12_000,
  });

  const assertAllowed = (url: URL) => {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new FetchError('invalid', 'Only http and https are allowed');
    }
    if (url.username || url.password) throw new FetchError('invalid', 'Credentials in URL');
    if (allowPrivate) return;
    if (url.port && url.port !== '80' && url.port !== '443') {
      throw new FetchError('blocked', 'Only ports 80 and 443 are allowed');
    }
    // IP literals never reach the DNS lookup, so they are checked here.
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && !isPublicAddress(host)) {
      throw new FetchError('blocked', `${host} is not a public address`);
    }
  };

  return async (input, options = {}) => {
    const { maxBytes = 3_000_000, timeoutMs = 12_000 } = options;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
    let url = new URL(input);

    try {
      for (let hop = 0; hop <= 5; hop++) {
        assertAllowed(url);
        const response = await fetch(url, {
          method: options.method ?? 'GET',
          headers: {
            'user-agent': USER_AGENT,
            accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5',
            'accept-language': 'da,en;q=0.5',
            ...options.headers,
          },
          body: options.body ?? null,
          redirect: 'manual',
          dispatcher: agent,
          signal,
        });

        const location = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && location) {
          await response.body?.cancel();
          url = new URL(location, url);
          continue;
        }

        const parts: Uint8Array[] = [];
        let size = 0;
        for await (const part of response.body ?? []) {
          size += part.byteLength;
          if (size > maxBytes) throw new FetchError('too-large', `${url} is too large`);
          parts.push(part);
        }
        return {
          url: url.href,
          status: response.status,
          contentType: response.headers.get('content-type') ?? '',
          headers: Object.fromEntries(response.headers),
          body: Buffer.concat(parts),
        };
      }
      throw new FetchError('redirects', 'Too many redirects');
    } catch (error) {
      if (error instanceof FetchError) throw error;
      const cause = (error as Error).cause;
      if (cause instanceof FetchError) throw cause;
      if (timeout.aborted) throw new FetchError('timeout', `${url} timed out`);
      throw new FetchError('network', `${url}: ${(cause as Error)?.message ?? (error as Error).message}`);
    }
  };
}

/** Decodes with the charset from the header or the document; older Danish sites use ISO-8859-1. */
export function decodeBody(page: FetchedPage): string {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(page.contentType)?.[1];
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(page.body.subarray(0, 2048).toString('latin1'))?.[1];
  try {
    return new TextDecoder(fromHeader ?? fromMeta ?? 'utf-8').decode(page.body);
  } catch {
    return page.body.toString('utf8');
  }
}
