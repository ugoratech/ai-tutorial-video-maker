import { fork } from 'node:child_process';
import { mkdtemp, stat, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { examplePlan } from '../src/shared/example';
import { defaultStyle, type RenderStatus } from '../src/shared/types';
const dir = await mkdtemp(path.join(os.tmpdir(), 'tutorial-smoke-'));
const output = path.join(dir, 'smoke.mp4');
const child = fork('dist/electron/render-worker.cjs');
try {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('Render timed out'));
    }, 240000);
    child.on('message', (status: RenderStatus) => {
      if (status.phase === 'complete') {
        clearTimeout(timeout);
        resolve();
      }
      if (status.phase === 'error') {
        clearTimeout(timeout);
        reject(new Error(status.message));
      }
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      clearTimeout(timeout);
      if (code) reject(new Error(`Worker exit ${code}`));
    });
    child.send({
      type: 'start',
      output,
      appRoot: process.cwd(),
      document: {
        version: 1,
        prompt: 'Smoke test',
        projectName: 'sample',
        plan: {
          ...examplePlan,
          scenes: examplePlan.scenes.slice(0, 2).map((s) => ({ ...s, duration: 4 })),
        },
        style: { ...defaultStyle, fps: 24 },
      },
    });
  });
  const file = await stat(output);
  if (file.size < 10000) throw new Error('MP4 output is unexpectedly small');
  console.log(`Rendered real H.264 MP4: ${file.size} bytes`);
} finally {
  child.kill();
  await rm(dir, { recursive: true, force: true });
}
