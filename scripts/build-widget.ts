import { build, type BuildOptions } from 'esbuild';

export const widgetOptions: BuildOptions = {
  entryPoints: ['widget/embed.ts'],
  outfile: 'dist/widget.js',
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2021',
  legalComments: 'none',
};

if (import.meta.main) {
  const result = await build({ ...widgetOptions, metafile: true });
  const bytes = Object.values(result.metafile.outputs)[0]!.bytes;
  console.info(`dist/widget.js ${(bytes / 1024).toFixed(1)} KB`);
}
