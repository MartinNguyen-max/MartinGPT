import { getRequestListener } from '@hono/node-server';
import { lazyDb } from './db/client.ts';
import { createRuntime } from './runtime.ts';

/**
 * The entry on Vercel; scripts/build-vercel.ts bundles it into one function. An instance can start
 * or close at any time, so nothing here runs in the background: see server/lib/background.ts.
 */
const { app } = createRuntime(lazyDb());

export default getRequestListener(app.fetch);
