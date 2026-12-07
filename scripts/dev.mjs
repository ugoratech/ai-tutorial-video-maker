import { spawn } from 'node:child_process';
import { context } from 'esbuild';
import { createServer } from 'vite';
const server = await createServer(
  process.env.STUDIO_DEV_PORT !== undefined
    ? { server: { port: Number(process.env.STUDIO_DEV_PORT), strictPort: true } }
    : {},
);
await server.listen();
const address = server.httpServer.address();
const devUrl = `http://127.0.0.1:${address.port}`;
const { default: electron } = await import('electron');
let child;
let restartRequested = false;
let closing = false;
let buildContext;
async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  if (child && child.exitCode === null) child.kill('SIGTERM');
  await Promise.allSettled([server.close(), buildContext?.dispose()]);
  process.exit(code);
}
function launch() {
  if (closing) return;
  const args = ['.'];
  if (process.env.STUDIO_DEV_USER_DATA_DIR)
    args.push(
      `--user-data-dir=${process.env.STUDIO_DEV_USER_DATA_DIR}`,
      '--remote-debugging-port=0',
    );
  const electronEnv = { ...process.env, VITE_DEV_SERVER_URL: devUrl };
  delete electronEnv.ELECTRON_RUN_AS_NODE;
  const running = spawn(electron, args, {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: electronEnv,
  });
  child = running;
  running.on('error', (error) => {
    console.error(error);
    void shutdown(1);
  });
  running.on('exit', (code) => {
    if (child !== running) return;
    child = undefined;
    if (restartRequested && !closing) {
      restartRequested = false;
      console.log('Desktop backend updated. Reopening Tutorial Studio…');
      launch();
    } else void shutdown(code ?? 0);
  });
}
buildContext = await context({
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
  plugins: [
    {
      name: 'reload-desktop',
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length || closing) return;
          if (!child) {
            launch();
            return;
          }
          if (restartRequested) return;
          restartRequested = true;
          console.log(
            'Desktop code changed. Waiting for active work or review to finish before restarting…',
          );
          child.send({ type: 'studio:reload' });
        });
      },
    },
  ],
});
await buildContext.watch();
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void shutdown());
