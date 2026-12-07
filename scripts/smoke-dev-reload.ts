import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium, expect } from '@playwright/test';
import { defaultStyle } from '../src/shared/types';
const root = await mkdtemp(path.join(os.tmpdir(), 'studio-dev-reload-'));
const preload = path.resolve('electron/preload.ts');
const original = await readFile(preload, 'utf8');
const child = spawn(process.execPath, ['scripts/dev.mjs'], {
  env: { ...process.env, STUDIO_DEV_PORT: '0', STUDIO_DEV_USER_DATA_DIR: root },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (data) => (log += String(data)));
child.stderr.on('data', (data) => (log += String(data)));
const endpoints = () =>
  [...log.matchAll(/DevTools listening on (ws:\/\/[^\s]+)/g)].map((match) => match[1]);
async function until(predicate: () => boolean, ms = 45000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (predicate()) return;
    if (child.exitCode !== null) throw new Error('Dev launcher stopped: ' + log.slice(-1500));
    await delay(100);
  }
  throw new Error('Timed out waiting for dev reload: ' + log.slice(-1500));
}
let browser: Awaited<ReturnType<typeof chromium.connectOverCDP>> | undefined;
try {
  await until(() => endpoints().length >= 1);
  browser = await chromium.connectOverCDP(endpoints()[0]);
  let page = browser.contexts()[0].pages()[0];
  await page.waitForFunction(() => !!window.studio);
  const doc = {
    version: 1,
    prompt: 'Show the app',
    projectName: 'Dev reload check',
    style: defaultStyle,
    plan: {
      title: 'A tutorial',
      summary: 'Demo',
      scenes: [
        {
          id: 'intro',
          kind: 'intro',
          title: 'Welcome',
          narration: 'Begin here.',
          file: '',
          code: '',
          duration: 4,
        },
        {
          id: 'end',
          kind: 'outro',
          title: 'Done',
          narration: 'Ready.',
          file: '',
          code: '',
          duration: 4,
        },
      ],
    },
  };
  await page.evaluate(
    (doc) => localStorage.setItem('tutorial-studio-document-v1', JSON.stringify(doc)),
    doc,
  );
  await page.reload();
  await page.getByLabel('What would you like to change?').fill('Hide captions');
  await writeFile(preload, original + '\n// Backend reload regression probe.\n');
  await until(() => endpoints().length >= 2);
  browser = await chromium.connectOverCDP(endpoints().at(-1)!);
  page = browser.contexts()[0].pages()[0];
  await expect(page.getByLabel('What would you like to change?')).toHaveValue('Hide captions');
  await page.getByRole('button', { name: 'Send follow-up', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Update tutorial', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Update tutorial', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Walkthrough captions/ })).not.toBeChecked();
  await page.getByLabel('What would you like to change?').fill('Show captions');
  await page.getByRole('button', { name: 'Send follow-up', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Update tutorial', exact: true })).toBeVisible();
  const changesBefore = (log.match(/Desktop code changed/g) || []).length;
  await writeFile(preload, original + '\n// Deferred-review reload regression probe.\n');
  await until(() => (log.match(/Desktop code changed/g) || []).length > changesBefore);
  await delay(2000);
  if (endpoints().length !== 2)
    throw new Error('A desktop update interrupted an active follow-up review.');
  await page.getByRole('button', { name: 'Update tutorial', exact: true }).click();
  await until(() => endpoints().length >= 3);
  browser = await chromium.connectOverCDP(endpoints().at(-1)!);
  page = browser.contexts()[0].pages()[0];
  await expect(page.getByRole('checkbox', { name: /Walkthrough captions/ })).toBeChecked();
  console.log(
    'Dev reload passed: rebuilt main + preload, preserved drafts, sent/applied through IPC, deferred another restart during review, and restored the applied update.',
  );
} finally {
  child.kill('SIGTERM');
  await Promise.race([new Promise((resolve) => child.once('exit', resolve)), delay(8000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
  await writeFile(preload, original);
  await rm(root, { recursive: true, force: true });
}
