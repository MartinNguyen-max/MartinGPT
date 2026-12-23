import { dangerouslyDeleteByTag } from '@vercel/functions';
import type { Context } from 'hono';
import { background } from './background.ts';

const HOUR = 3600;
const tag = (userId: string) => `ejer-${userId}`;

/**
 * Lets Vercel's CDN answer for the widget. Otherwise every page view on every customer's site would
 * query the database, and Neon could never go to sleep. Only Vercel's CDN reads these headers.
 * The CORS middleware adds Vary: Origin, so each site gets its own copy.
 */
export function cacheWidget(c: Context, userId: string): void {
  c.header('vercel-cdn-cache-control', `max-age=${HOUR}`);
  c.header('vercel-cache-tag', tag(userId));
}

/** Call after a change that visitors should see at once. Does nothing outside Vercel. */
export function refreshWidgets(userId: string | null): void {
  if (userId) background(dangerouslyDeleteByTag(tag(userId)), 'Emptying the widget cache');
}
