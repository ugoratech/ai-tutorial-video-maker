import { build } from 'esbuild';
await build({
  entryPoints: [
    'electron/main.ts',
    'electron/preload.ts',
    'electron/render-worker.ts',
    'electron/voice-worker.ts',
  ],
  outdir: 'dist/electron',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  sourcemap: true,
});
