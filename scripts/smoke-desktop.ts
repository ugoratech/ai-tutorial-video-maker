import { _electron as electron, expect } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, readFile, stat, chmod, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import os from 'node:os';
import { appHTML, fixtureWalkthrough } from './fixtures';
import { createWave } from '../src/shared/sound';
import { getVideoMetadata } from '@remotion/renderer';
import { blankPatch } from '../src/shared/revisions';
const portProbe = createServer();
await new Promise<void>((resolve) => portProbe.listen(0, '127.0.0.1', resolve));
const port = (portProbe.address() as import('node:net').AddressInfo).port;
await new Promise<void>((resolve) => portProbe.close(() => resolve()));
const root = await mkdtemp(path.join(os.tmpdir(), 'studio-desktop-walkthrough-'));
const folder = path.join(root, 'project-hub');
await mkdir(folder);
const output = path.join(root, 'walkthrough.mp4'),
  documentFile = path.join(root, 'tutorial.json'),
  logo = path.join(root, 'logo.png'),
  audio = path.join(root, 'studio-sound.wav'),
  cli = path.join(root, 'codex');
await writeFile(
  path.join(folder, 'package.json'),
  JSON.stringify({ name: 'project-hub', scripts: { dev: 'node server.cjs' } }),
);
await writeFile(
  path.join(folder, 'README.md'),
  '# Project Hub\nRun npm run dev. Create a project then invite a teammate.',
);
await writeFile(
  path.join(folder, 'server.cjs'),
  `const http=require('node:http');http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(${JSON.stringify(appHTML.replace('</script>', `document.addEventListener('submit',()=>{localStorage.setItem('project',document.querySelector('#project-title').textContent);localStorage.setItem('confirmation',document.querySelector('#result').textContent);});if(localStorage.getItem('project')){document.querySelector('#create').hidden=true;document.querySelector('#workspace').hidden=false;document.querySelector('#project-title').textContent=localStorage.getItem('project');document.querySelector('#result').textContent=localStorage.getItem('confirmation')||'';}</script>`))});}).listen(Number(process.env.PORT),'127.0.0.1',()=>console.log('http://127.0.0.1:'+process.env.PORT));`,
);
const editPatch = {
  ...blankPatch('Made the selected explanation clearer.'),
  scenes: [
    {
      id: 'walk-0',
      title: null,
      narration: 'Choose a project name and select Create project to continue.',
      duration: null,
    },
  ],
};
const extraWalkthrough = {
  ...fixtureWalkthrough,
  chapters: [
    {
      title: 'Check the invitation confirmation',
      narration: 'Check the confirmation to see that your teammate has been invited.',
      duration: 4,
      actions: [
        {
          type: 'assert',
          by: 'text',
          target: 'Invitation sent to alex@example.test',
          role: '',
          value: '',
          seconds: 0,
        },
      ],
    },
  ],
};
const recipe = {
  framework: 'web',
  target: 'web',
  reason: 'Run the existing local app entry point.',
  url: `http://127.0.0.1:${port}`,
  appId: '',
  preparation: [],
  launch: { program: 'node', args: ['server.cjs'], cwd: '.' },
  filesRead: ['package.json', 'README.md', 'server.cjs'],
};
await writeFile(
  cli,
  `#!/usr/bin/env node\nconst fs=require('node:fs'),args=process.argv.slice(2);if(args.includes('--version')){console.log('codex-cli fixture');process.exit(0);}if(args[0]==='login'){console.log('Logged in using ChatGPT');process.exit(0);}let input='';process.stdin.on('data',chunk=>input+=chunk);process.stdin.on('end',()=>{const output=input.includes('PHASE: EDIT_TUTORIAL')?${JSON.stringify(editPatch)}:input.includes('PHASE: DISCOVER_LAUNCH')?${JSON.stringify(recipe)}:input.includes('FOLLOW-UP RECORDING ONLY')?${JSON.stringify(extraWalkthrough)}:${JSON.stringify(fixtureWalkthrough)};fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(output));});`,
);
await chmod(cli, 0o700);
const env = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
);
delete env.ELECTRON_RUN_AS_NODE;
env.CODEX_CLI_PATH = cli;
env.STUDIO_HEADLESS = '1';
const app = await electron.launch({
  args: ['.', `--user-data-dir=${path.join(root, 'user-data')}`],
  env,
  timeout: 30000,
});
try {
  await writeFile(
    audio,
    createWave(2, (time) => Math.sin(time * 2 * Math.PI * 330) * 0.2),
  );
  await app.evaluate(
    ({ dialog }, { folder, output, documentFile, logo, audio }) => {
      dialog.showOpenDialog = (async (_window: any, options: any) => ({
        canceled: false,
        filePaths: [
          options.title === 'Choose a video logo'
            ? logo
            : options.title === 'Choose an audio file'
              ? audio
              : options.properties.includes('openDirectory')
                ? folder
                : documentFile,
        ],
      })) as typeof dialog.showOpenDialog;
      dialog.showSaveDialog = (async (_window: any, options: any) => ({
        canceled: false,
        filePath: options.filters[0].extensions.includes('mp4') ? output : documentFile,
      })) as typeof dialog.showSaveDialog;
    },
    { folder, output, documentFile, logo, audio },
  );
  const page = await app.firstWindow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await expect(page.getByRole('heading', { name: 'Your app. A clear walkthrough.' })).toBeVisible();
  await expect(page.getByLabel('Video background color')).toHaveValue('#f1f7fc');
  await expect(page.getByLabel('Video text color')).toHaveValue('#102b46');
  await expect(page.getByLabel('Custom accent color')).toHaveValue('#4da6ff');
  const logoData = await page.evaluate(() => {
    const canvas = window.document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#517c35';
    ctx.fillRect(0, 0, 240, 96);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ACME', 120, 50);
    return canvas.toDataURL().split(',')[1];
  });
  await writeFile(logo, Buffer.from(logoData, 'base64'));
  await page.getByRole('button', { name: /Add your logo/ }).click();
  await expect(page.getByAltText('Video brand logo')).toBeVisible();
  await page.getByRole('button', { name: /Studio dark/ }).click();
  await expect(page.getByLabel('Video background color')).toHaveValue('#101713');
  await page.getByRole('button', { name: 'Apply Modern walkthrough' }).click();
  await expect(page.getByLabel('Video background color')).toHaveValue('#f1f7fc');
  await expect(page.getByAltText('Video brand logo')).toBeVisible();
  await page.getByRole('button', { name: /Choose your project/ }).click();
  await expect(page.getByRole('button', { name: /project-hub.*source files/ })).toBeVisible();
  await page
    .getByLabel('What do you want to teach?')
    .fill('Create a project called Launch demo and invite alex@example.test.');
  await expect(page.getByRole('checkbox', { name: /AI walkthrough/ })).toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Include source code in the video' }),
  ).not.toBeChecked();
  await page.getByLabel('Walkthrough pace').selectOption('quick');
  await page.getByRole('button', { name: 'Generate walkthrough', exact: true }).click();
  await expect(page.locator('.scene-card')).toHaveCount(4, { timeout: 90000 });
  await expect(page.locator('.scene-type').filter({ hasText: 'CODE WALKTHROUGH' })).toHaveCount(0);
  await page.getByLabel('Action', { exact: true }).selectOption('record');
  await page
    .getByLabel('What would you like to change?')
    .fill('Add a chapter reviewing the invitation confirmation.');
  await page.getByRole('button', { name: 'Record additional steps', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Update tutorial', exact: true })).toBeVisible({
    timeout: 90000,
  });
  await expect(page.locator('.scene-card')).toHaveCount(4);
  await page.getByRole('button', { name: 'Update tutorial', exact: true }).click();
  await expect(page.locator('.scene-card')).toHaveCount(5);
  await page.getByLabel('Action', { exact: true }).selectOption('edit');
  await page.getByLabel('Walkthrough presentation').selectOption('editorial');
  await expect(page.getByLabel('Instruction text size')).toBeVisible();
  await page.getByRole('button', { name: 'Import music', exact: true }).click();
  await expect(page.locator('#music-track')).toHaveValue('custom');
  await page.getByLabel('Chapter transition sound').selectOption('soft');
  await page.getByRole('button', { name: 'Add sound effect', exact: true }).click();
  await expect(page.locator('.sound-cue')).toHaveCount(1);
  await page.getByLabel('Start at (seconds)').fill('0.5');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await expect
    .poll(
      async () => {
        try {
          const document = JSON.parse(await readFile(documentFile, 'utf8'));
          return document.plan.scenes.filter((scene: { video?: unknown }) => scene.video).length;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return -1;
          throw error;
        }
      },
      { timeout: 15000 },
    )
    .toBe(3);
  const saved = JSON.parse(await readFile(documentFile, 'utf8'));
  if (saved.plan.scenes.some((s: any) => s.kind === 'code'))
    throw new Error('Unexpected source code in walkthrough.');
  if (!saved.style.logo) throw new Error('Logo missing from saved tutorial.');
  if (saved.style.walkthroughLayout !== 'editorial') throw new Error('Editorial layout missing.');
  if (!saved.style.sound.music || saved.style.sound.cues.length !== 1)
    throw new Error('Sound mix missing from saved tutorial.');
  if (saved.style.sound.music.src || saved.style.sound.cues[0].audio.src)
    throw new Error('Portable audio must not contain temporary URLs.');
  const mediaCache = path.join(root, 'user-data', 'recordings');
  await rm(mediaCache, { recursive: true, force: true });
  await mkdir(mediaCache);
  await page.getByRole('button', { name: 'Open tutorial project' }).click();
  await expect(
    page.getByText('Tutorial opened. Select the source folder again if you want to regenerate.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.scene-card')).toHaveCount(5);
  await page.getByLabel('What would you like to change?').fill('Hide captions');
  await page.getByRole('button', { name: 'Send follow-up', exact: true }).click();
  await expect(page.getByText('LOCAL EDIT · NO AI CALL', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Update tutorial', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Walkthrough captions/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Walkthrough captions/ })).toBeChecked();
  await page.getByLabel('Apply to', { exact: true }).selectOption('walk-0');
  await page
    .getByLabel('What would you like to change?')
    .fill('Explain this step in simpler words.');
  await page.getByRole('button', { name: 'Send follow-up', exact: true }).click();
  await expect(page.getByText('AI EDIT · FOOTAGE REUSED', { exact: true })).toBeVisible({
    timeout: 30000,
  });
  await page.getByRole('button', { name: 'Update tutorial', exact: true }).click();
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await expect
    .poll(async () => JSON.parse(await readFile(documentFile, 'utf8')).plan.scenes[1].narration)
    .toBe(editPatch.scenes[0].narration);
  const revised = JSON.parse(await readFile(documentFile, 'utf8'));
  if (revised.plan.scenes[1].video.assetId !== saved.plan.scenes[1].video.assetId)
    throw new Error('Caption revision replaced footage.');
  if (revised.plan.scenes[2].narration !== saved.plan.scenes[2].narration)
    throw new Error('An unselected chapter was changed.');
  await expect(page.locator('#music-track')).toHaveValue('custom');
  await expect(page.locator('.sound-cue')).toHaveCount(1);
  await page.getByRole('button', { name: /Preview scene 2/ }).click();
  await expect
    .poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.readyState))
    .toBeGreaterThan(1);
  await page.screenshot({ path: '/tmp/tutorial-studio-walkthrough.png', fullPage: true });
  await page.getByRole('button', { name: 'Export video', exact: true }).first().click();
  await page.getByRole('button', { name: 'Render video', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your video is ready.' })).toBeVisible({
    timeout: 180000,
  });
  if ((await stat(output)).size < 10000) throw new Error('MP4 output is too small.');
  if (!(await getVideoMetadata(output)).audioCodec)
    throw new Error('Exported MP4 has no mixed audio track.');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(
    'Desktop passed: initial app recording → targeted follow-up in restored browser state → preview/apply → local edit and undo → scoped AI caption edit without a source folder → unchanged footage → portable audio/video save/load → MP4 with mixed audio.',
  );
} finally {
  await app.close();
  await rm(root, { recursive: true, force: true });
}
