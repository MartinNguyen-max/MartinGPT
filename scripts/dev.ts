/** Runs the API, the frontend and the widget build together. Ctrl+C stops all three. */
import { spawn } from 'node:child_process';
import { context } from 'esbuild';
import { createServer } from 'vite';
import { widgetOptions } from './build-widget.ts';

await (await context({ ...widgetOptions, minify: false })).watch();

const api = spawn(process.execPath, ['--watch', 'server/index.ts'], { stdio: 'inherit' });
process.on('exit', () => api.kill());

const vite = await createServer({ configFile: 'vite.config.ts' });
await vite.listen();
vite.printUrls();
