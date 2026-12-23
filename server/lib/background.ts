import { waitUntil } from '@vercel/functions';

/**
 * Work that goes on after the reply is sent, such as mails. On Vercel an instance is frozen as soon
 * as it has replied, unless it is told to wait. On our own server this only logs errors.
 */
export function background(work: Promise<unknown>, what: string): void {
  waitUntil(work.catch((error: unknown) => console.error(`${what} failed`, error)));
}
