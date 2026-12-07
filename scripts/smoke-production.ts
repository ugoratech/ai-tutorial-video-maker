import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm, stat, readFile } from 'node:fs/promises';
import { fork } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { appHTML, fixtureWalkthrough } from './fixtures';
import {
  BrowserWalkthrough,
  assembleWalkthrough,
  defaultWalkthroughOptions,
} from '../electron/walkthrough-recorder';
import { MediaStore, mediaReferences } from '../electron/media';
import { VoiceService } from '../electron/voice';
import { produceNarration } from '../electron/production';
import { defaultProduction, qualityReview } from '../src/shared/production';
import {
  defaultStyle,
  defaultSound,
  type TutorialDocument,
  type RenderStatus,
} from '../src/shared/types';
import { getVideoMetadata } from '@remotion/renderer';
const root = await mkdtemp(path.join(os.tmpdir(), 'studio-production-'));
const destination = path.resolve('artifacts/production');
await mkdir(destination, { recursive: true });
const server = createServer((_request, response) => {
  response.setHeader('Content-Type', 'text/html');
  response.end(appHTML);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as import('node:net').AddressInfo).port;
const browser = new BrowserWalkthrough();
const media = new MediaStore(path.join(root, 'media'));
await media.start();
const voices = new VoiceService(
  media,
  path.resolve('dist/electron/voice-worker.cjs'),
  path.resolve('artifacts/voiceover/models'),
);
try {
  await browser.open(`http://127.0.0.1:${port}`);
  const clips = await browser.record(
    fixtureWalkthrough,
    media,
    defaultWalkthroughOptions,
    () => {},
  );
  await browser.close();
  const recorded = assembleWalkthrough(fixtureWalkthrough, clips);
  const production = {
    ...defaultProduction,
    narration: 'ai' as const,
    preset: 'quick' as const,
    targetSeconds: 30,
  };
  const produced = await produceNarration(
    recorded,
    production,
    (input) => voices.generate(input),
    (message) => console.log(message),
  );
  if (produced.warnings.length) throw new Error(produced.warnings.join('\n'));
  if (produced.plan.scenes.some((s) => !s.voiceover))
    throw new Error('Every scene must have narration.');
  const doc: TutorialDocument = {
    version: 1,
    production,
    prompt: 'Create a professional tutorial on creating a project and inviting a teammate.',
    projectName: 'Project Hub',
    plan: produced.plan,
    style: {
      ...defaultStyle,
      format: 'landscape',
      walkthroughLayout: 'editorial',
      sound: { ...defaultSound, musicPreset: 'ambient', musicVolume: 0.12 },
    },
  };
  const review = qualityReview(doc);
  if (review.some((issue) => issue.level === 'error')) throw new Error(JSON.stringify(review));
  const saved = path.join(destination, 'professional-tutorial.tutorial.json');
  await media.saveAssets(doc, saved);
  const portable = structuredClone(doc);
  for (const ref of mediaReferences(portable)) delete ref.src;
  await writeFile(saved, JSON.stringify(portable, null, 2));
  const output = path.join(destination, 'professional-tutorial.mp4');
  const worker = fork(path.resolve('dist/electron/render-worker.cjs'), [], {
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.kill();
      reject(new Error('Production render timed out'));
    }, 300000);
    let finished = false;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      error ? reject(error) : resolve();
    };
    worker.on('message', (status: RenderStatus) => {
      if (status.phase === 'complete') finish();
      if (status.phase === 'error') finish(new Error(status.message));
    });
    worker.on('error', (error) => finish(error));
    worker.on('exit', () => {
      if (!finished) finish(new Error('Render worker exited early'));
    });
    worker.send({ type: 'start', document: doc, output, appRoot: process.cwd() });
  });
  const metadata = await getVideoMetadata(output);
  const captions = await readFile(output.replace(/\.mp4$/, '.srt'), 'utf8');
  if ((await stat(output)).size < 10000 || !captions.includes('-->'))
    throw new Error('Expected MP4 and SRT output.');
  console.log(
    `Production passed: actual browser walkthrough, ${doc.plan.scenes.length} local neural voice tracks, fitted pacing, editorial presentation, MP4 ${metadata.width}×${metadata.height} (${metadata.durationInSeconds}s) and SRT subtitles. Review items: ${review.length}.`,
  );
} finally {
  voices.cancel();
  await browser.close();
  media.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
}
