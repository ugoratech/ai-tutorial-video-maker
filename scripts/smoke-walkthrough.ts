import { createServer } from 'node:http';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { MediaStore } from '../electron/media';
import {
  BrowserWalkthrough,
  assembleWalkthrough,
  defaultWalkthroughOptions,
} from '../electron/walkthrough-recorder';
import { defaultStyle, type RenderStatus } from '../src/shared/types';
import type { Walkthrough, WalkthroughAction } from '../src/shared/walkthrough';
const root = await mkdtemp(path.join(os.tmpdir(), 'tutorial-real-walkthrough-'));
const html = `<!doctype html><html><head><title>Project Hub</title><style>body{font:20px Arial;background:#edf2e8;color:#263d2b;padding:70px}main{max-width:900px;margin:auto;background:white;border-radius:20px;padding:45px}input,button{font:inherit;padding:15px;margin:15px 0;border-radius:7px;border:1px solid #b9c7af}button{background:#c2ef94;color:#253d20;cursor:pointer}label{display:block}</style></head><body><main><h1>Welcome to Project Hub</h1><form id="create"><label>Project name <input name="name" required></label><button>Create project</button></form><section id="workspace" hidden><h2 id="project-title"></h2><button id="invite">Invite teammate</button><form id="invitation" hidden><label>Teammate email <input type="email" name="email" required></label><button>Send invitation</button></form><p id="result" role="status"></p></section></main><script>let project='';document.querySelector('#create').onsubmit=e=>{e.preventDefault();project=new FormData(e.target).get('name');e.target.hidden=true;document.querySelector('#workspace').hidden=false;document.querySelector('#project-title').textContent='Project created: '+project};document.querySelector('#invite').onclick=()=>document.querySelector('#invitation').hidden=false;document.querySelector('#invitation').onsubmit=e=>{e.preventDefault();document.querySelector('#result').textContent='Invitation sent to '+new FormData(e.target).get('email');e.target.hidden=true};</script></body></html>`;
const server = createServer((_req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.end(html);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
const media = new MediaStore(path.join(root, 'media'));
await media.start();
const browser = new BrowserWalkthrough();
const action = (
  type: WalkthroughAction['type'],
  by: WalkthroughAction['by'],
  target: string,
  value = '',
  role = '',
): WalkthroughAction => ({ type, by, target, value, role, seconds: 0 });
const draft: Walkthrough = {
  title: 'Create a project and invite a teammate',
  summary: 'A recorded user journey in the running application.',
  intro: 'Create your first project, then bring a teammate into the workspace.',
  outro: 'Your project is ready and your teammate has been invited.',
  codeScenes: [],
  chapters: [
    {
      title: 'Create your first project',
      narration: 'Enter a clear project name, then choose Create project to open the workspace.',
      duration: 4,
      actions: [
        action('fill', 'label', 'Project name', 'Launch demo'),
        action('click', 'role', 'Create project', '', 'button'),
        action('assert', 'text', 'Project created: Launch demo'),
      ],
    },
    {
      title: 'Invite a teammate',
      narration: 'Open Invite teammate, enter their email address, and send the invitation.',
      duration: 4,
      actions: [
        action('click', 'role', 'Invite teammate', '', 'button'),
        action('fill', 'label', 'Teammate email', 'alex@example.test'),
        action('click', 'role', 'Send invitation', '', 'button'),
        action('assert', 'text', 'Invitation sent to alex@example.test'),
      ],
    },
  ],
};
try {
  const observation = await browser.open(url, true);
  assert.match(observation.accessibility, /Create project/);
  const scenes = await browser.record(
    draft,
    media,
    { ...defaultWalkthroughOptions, pace: 'quick' },
    () => {},
  );
  assert.equal(scenes.length, 2);
  assert.ok(scenes.every((s) => s.video && s.video.duration > 0));
  assert.ok(scenes[1].video!.start > scenes[0].video!.start);
  assert.ok(scenes.every((s) => s.kind !== 'code'));
  await browser.close();
  const range = await fetch(scenes[0].video!.src!, { headers: { Range: 'bytes=0-99' } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 100);
  const plan = assembleWalkthrough(draft, scenes);
  plan.scenes[0].duration = 4;
  plan.scenes.at(-1)!.duration = 4;
  const doc = {
    version: 1 as const,
    prompt: 'Create a project and invite a teammate',
    projectName: 'Project Hub',
    plan,
    style: { ...defaultStyle, fps: 24 as const, walkthroughLayout: 'spotlight' as const },
  };
  await media.saveAssets(doc, path.join(root, 'tutorial.json'));
  const output = path.join(root, 'walkthrough.mp4');
  const child = fork('dist/electron/render-worker.cjs');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Render timed out'));
    }, 180000);
    child.on('message', (status: RenderStatus) => {
      if (status.phase === 'complete') {
        clearTimeout(timer);
        resolve();
      }
      if (status.phase === 'error') {
        clearTimeout(timer);
        reject(new Error(status.message));
      }
    });
    child.on('error', reject);
    child.send({ type: 'start', document: doc, output, appRoot: process.cwd() });
  });
  assert.ok((await stat(output)).size > 10000);
  console.log(
    'Passed: real Playwright typing, clicks, stateful navigation and outcome assertions → recorded WebM → media range streaming → Remotion MP4.',
  );
  console.log(`Rendered walkthrough: ${(await stat(output)).size} bytes`);
} finally {
  await browser.close();
  media.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
}
