import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import { z } from 'zod';
import { config } from '../config.ts';
import { UserError } from './errors.ts';

export function clientIp(c: Context): string {
  if (config.trustProxy) {
    // The last entry is the one our own proxy added; earlier ones can be forged by the client.
    const forwarded = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const json: unknown = await c.req.json().catch(() => null);
  const result = schema.safeParse(json);
  if (!result.success) throw new UserError(result.error.issues[0]?.message ?? 'Noget mangler i det, du sendte.');
  return result.data;
}

export const emailField = z
  .string({ error: 'Skriv din e-mail.' })
  .trim()
  .toLowerCase()
  .max(200, 'Den e-mail er for lang.')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'E-mailen ser ikke rigtig ud. Tjek den igen.');
