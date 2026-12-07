import { _electron as electron, expect } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, readFile, chmod, rm, cp, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { defaultStyle } from '../src/shared/types';
import { getVideoMetadata, getSilentParts } from '@remotion/renderer';
const root = await mkdtemp(path.join(os.tmpdir(), 'studio-narration-'));
const folder = path.join(root, 'sample-app'),
  userdata = path.join(root, 'user-data');
await mkdir(folder);
await mkdir(userdata);
const research = {
  understanding: 'A shipment application with tracking investigations.',
  refinedPrompt: 'Show a client how to create a tracking request.',
  features: [
    {
      id: 'tracking',
      title: 'Tracking request',
      relevance: 'Investigates an overdue tracking update.',
      steps: ['Open View all', 'Choose Tracking request'],
      files: ['app.ts'],
    },
  ],
  prerequisites: ['A signed-in client account.'],
  questions: [],
};
await writeFile(path.join(folder, 'app.ts'), 'export const trackingRequest = true;');
const cli = path.join(root, 'codex');
await writeFile(
  cli,
  `#!/usr/bin/env node\nconst fs=require('node:fs');const args=process.argv.slice(2);if(args.includes('--version')){console.log('codex fixture');process.exit(0);}if(args[0]==='login'){console.log('Logged in using ChatGPT');process.exit(0);}process.stdin.resume();process.stdin.on('end',()=>fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(${JSON.stringify(research)})));`,
);
await chmod(cli, 0o700);
await cp(path.resolve('artifacts/voiceover/models'), path.join(userdata, 'voice-models'), {
  recursive: true,
});
const output = path.resolve('artifacts/voiceover/narrated-tutorial.mp4'),
  saved = path.join(root, 'tutorial.json');
const env: Record<string, string> = Object.fromEntries(
  Object.entries({ ...process.env, CODEX_CLI_PATH: cli }).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  ),
);
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '.',
    `--user-data-dir=${userdata}`,
  ],
  env,
});
try {
  await app.evaluate(
    ({ dialog, session }, { folder, output, saved }) => {
      session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
        callback(true),
      );
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [folder],
      })) as typeof dialog.showOpenDialog;
      dialog.showSaveDialog = (async (_window: any, options: any) => ({
        canceled: false,
        filePath: options.filters[0].name === 'MP4 video' ? output : saved,
      })) as typeof dialog.showSaveDialog;
    },
    { folder, output, saved },
  );
  const page = await app.firstWindow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('Renderer:', message.text());
  });
  await page.evaluate((style) => {
    const doc = {
      version: 1,
      prompt: 'Teach a client how to create a tracking request.',
      projectName: 'Shipment demo',
      style: { ...style, format: 'landscape', fps: 24 },
      plan: {
        title: 'Getting started',
        summary: 'A narration test',
        scenes: [
          {
            id: 'intro',
            kind: 'intro',
            title: 'Welcome',
            narration: 'Welcome to Tutorial Studio. Follow each step on screen to get started.',
            file: '',
            code: '',
            duration: 4,
          },
          {
            id: 'outro',
            kind: 'outro',
            title: 'Ready',
            narration: 'You are ready to get started.',
            file: '',
            code: '',
            duration: 4,
          },
        ],
      },
    };
    localStorage.setItem('tutorial-studio-document-v1', JSON.stringify(doc));
  }, defaultStyle);
  await page.reload();
  await page.getByRole('button', { name: 'Choose a folder', exact: true }).click();
  await page.getByLabel('Tutorial approach', { exact: true }).selectOption('quick');
  await page.getByLabel('Audience', { exact: true }).fill('New shipment clients');
  await page.getByLabel('Audience', { exact: true }).blur();
  await page.getByRole('button', { name: 'Apply studio presentation', exact: true }).click();
  await expect(page.getByLabel('Music track', { exact: true })).toHaveValue('ambient');
  await page.getByLabel('Music track', { exact: true }).selectOption('none');
  await page.getByRole('button', { name: 'Research & suggest', exact: true }).click();
  await expect(page.getByText(research.understanding, { exact: true })).toBeVisible({
    timeout: 30000,
  });
  await page.getByRole('button', { name: 'Use selected suggestions', exact: true }).click();
  await expect(page.getByLabel('What do you want to teach?')).toHaveValue(/Open View all/);
  await page.getByRole('button', { name: 'Generate scene voice', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use this take', exact: true })).toBeVisible({
    timeout: 120000,
  });
  await page.getByRole('button', { name: 'Use this take', exact: true }).click();
  await expect(page.locator('#voiceover').getByText(/Narration exceeds the scene/)).toBeVisible();
  await page.getByRole('button', { name: 'Fit scene to voice', exact: true }).click();
  await expect(page.locator('#voiceover').getByText(/Narration exceeds the scene/)).toHaveCount(0);
  const voiceId = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tutorial-studio-document-v1') || '{}').plan?.scenes[0]
        ?.voiceover?.audio.assetId,
  );
  await page.getByLabel('Scene', { exact: true }).selectOption('outro');
  // Feed synthetic speech-like PCM through the actual browser recording pipeline.
  // Physical macOS microphone approval remains an interactive OS action.
  await page.evaluate(() => {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    oscillator.frequency.value = 220;
    const gain = context.createGain();
    gain.gain.value = 0.15;
    const destination = context.createMediaStreamDestination();
    oscillator.connect(gain).connect(destination);
    oscillator.start();
    navigator.mediaDevices.getUserMedia = async () => {
      await context.resume();
      return destination.stream;
    };
  });
  await page.getByRole('button', { name: 'Record a take', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop recording', exact: true })).toBeVisible({
    timeout: 20000,
  });
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use this take', exact: true })).toBeVisible({
    timeout: 10000,
  });
  await page.getByRole('button', { name: 'Use this take', exact: true }).click();
  await expect(page.getByText('Current take · Microphone', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await expect
    .poll(async () => {
      try {
        return (await stat(saved)).size;
      } catch {
        return 0;
      }
    })
    .toBeGreaterThan(0);
  const doc = JSON.parse(await readFile(saved, 'utf8'));
  if (doc.production?.preset !== 'quick' || doc.production?.audience !== 'New shipment clients')
    throw new Error('Production brief was not persisted.');
  if (!doc.plan.scenes.every((s: any) => s.voiceover?.audio.assetId))
    throw new Error('Narration did not save.');
  if (doc.plan.scenes.some((s: any) => s.voiceover.audio.src))
    throw new Error('Saved audio URLs were not made portable.');
  for (const s of doc.plan.scenes)
    await stat(path.join(saved + '.assets', s.voiceover.audio.assetId + '.wav'));
  await page.locator('#voiceover').screenshot({ path: 'artifacts/voiceover/narration-studio.png' });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem('tutorial-studio-document-v1') || '{}',
          ).plan?.scenes.filter((s: any) => !!s.voiceover).length,
      ),
    )
    .toBe(2);
  await page.reload();
  await expect(page.getByLabel('Current scene narration')).toBeVisible();
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  // Export dialog has a separate render action.
  await page.getByRole('button', { name: 'Render video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show in folder', exact: true })).toBeVisible({
    timeout: 240000,
  });
  const captions = await readFile(output.replace(/\.mp4$/i, '.srt'), 'utf8');
  if (!captions.includes('-->') || !captions.includes('Welcome to Tutorial Studio.'))
    throw new Error('Expected editable SRT subtitles beside the MP4.');
  const meta = await getVideoMetadata(output);
  const audibility = await getSilentParts({
    src: output,
    minDurationInSeconds: 0.2,
    noiseThresholdInDecibels: -40,
  });
  if (
    !audibility.audibleParts.some((part) => part.startInSeconds < 5) ||
    !audibility.audibleParts.some((part) => part.endInSeconds > 6.2)
  )
    throw new Error('Both neural narration and microphone audio must be audible in the export.');
  if (!meta.durationInSeconds) throw new Error('No rendered output.');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(
    `Narration desktop passed: code-backed research, real neural voice, fake-device microphone PCM, staged review, fit timing, portable save, restored audio H.264 export and SRT subtitles (${meta.durationInSeconds}s). ${voiceId || ''}`,
  );
} finally {
  await app.close();
  await rm(root, { recursive: true, force: true });
}
