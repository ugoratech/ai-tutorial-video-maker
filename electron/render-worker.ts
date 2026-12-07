import path from 'node:path';
import { existsSync } from 'node:fs';
import { rm, rename, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { bundle } from '@remotion/bundler';
import { selectComposition, renderMedia, makeCancelSignal } from '@remotion/renderer';
import { defaultProduction, qualityReview, subtitlesSrt } from '../src/shared/production';
import { documentSchema, type RenderStatus } from '../src/shared/types';
const { cancel, cancelSignal } = makeCancelSignal();
let cancelled = false;
process.on('message', (message: any) => {
  if (message.type === 'cancel') {
    cancelled = true;
    cancel();
  }
  if (message.type === 'start') void run(message);
});
const send = (status: RenderStatus) => {
  if (process.connected) process.send?.(status, () => {});
};
async function run(message: {
  document: unknown;
  output: string;
  appRoot: string;
  development?: boolean;
}) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'tutorial-render-'));
  const output = path.join(temp, 'video.mp4');
  try {
    const doc = documentSchema.parse(message.document);
    const invalid = qualityReview(doc).find((issue) => issue.level === 'error');
    if (invalid) throw new Error(`${invalid.title}: ${invalid.detail}`);
    send({ phase: 'preparing', progress: 0, message: 'Preparing the Remotion composition…' });
    const prebuilt = path.join(message.appRoot, 'dist/video');
    const serveUrl =
      !message.development && existsSync(path.join(prebuilt, 'index.html'))
        ? prebuilt
        : await bundle({
            entryPoint: path.join(message.appRoot, 'src/video/index.tsx'),
            outDir: path.join(temp, 'bundle'),
            onProgress: (p) =>
              send({
                phase: 'preparing',
                progress: (p / 100) * 0.1,
                message: 'Bundling the video composition…',
              }),
          });
    if (cancelled) throw new Error('Cancelled');
    const inputProps = { plan: doc.plan, style: doc.style };
    const composition = await selectComposition({ serveUrl, id: 'Tutorial', inputProps });
    if (cancelled) throw new Error('Cancelled');
    await renderMedia({
      serveUrl,
      composition,
      inputProps,
      codec: 'h264',
      crf: 18,
      pixelFormat: 'yuv420p',
      outputLocation: output,
      concurrency: doc.plan.scenes.some((scene) => scene.video) ? 1 : 2,
      offthreadVideoCacheSizeInBytes: 128 * 1024 * 1024,
      mediaCacheSizeInBytes: 64 * 1024 * 1024,
      cancelSignal,
      onProgress: ({ progress }) =>
        send({
          phase: 'rendering',
          progress: 0.1 + progress * 0.89,
          message: 'Rendering your tutorial…',
        }),
    });
    if (cancelled) throw new Error('Cancelled');
    // Copy to the destination filesystem before an atomic rename; preserve old output on failure.
    const { copyFile } = await import('node:fs/promises');
    const staging = message.output + `.${process.pid}.partial`;
    try {
      await copyFile(output, staging);
      await rename(staging, message.output);
    } finally {
      await rm(staging, { force: true });
    }
    let subtitleMessage = '';
    if ((doc.production || defaultProduction).subtitles) {
      const captionPath = message.output.replace(/\.mp4$/i, '') + '.srt';
      const captionStaging = captionPath + `.${process.pid}.partial`;
      try {
        await writeFile(captionStaging, subtitlesSrt(doc.plan));
        await rename(captionStaging, captionPath);
        subtitleMessage = ' Subtitles saved alongside the MP4.';
      } catch {
        subtitleMessage = ' The MP4 is ready, but subtitles could not be saved beside it.';
      } finally {
        await rm(captionStaging, { force: true }).catch(() => {});
      }
    }
    send({
      phase: 'complete',
      progress: 1,
      message: 'Your video is ready.' + subtitleMessage,
      output: message.output,
    });
  } catch (error) {
    send({
      phase: cancelled ? 'cancelled' : 'error',
      progress: 0,
      message: cancelled
        ? 'Export cancelled.'
        : error instanceof Error
          ? error.message
          : 'Export failed.',
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
    process.disconnect?.();
  }
}
