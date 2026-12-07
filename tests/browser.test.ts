import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BrowserWalkthrough, defaultWalkthroughOptions } from '../electron/walkthrough-recorder';
import { MediaStore } from '../electron/media';
import type { Walkthrough, WalkthroughAction } from '../src/shared/walkthrough';
const password = 'fixture-password';
const action = (
  type: WalkthroughAction['type'],
  target: string,
  value = '',
  role = '',
): WalkthroughAction => ({ type, target, value, role, by: role ? 'role' : 'label', seconds: 0 });
const draft: Walkthrough = {
  title: 'Sign in',
  summary: 'Reach your dashboard',
  intro: 'Sign in to begin.',
  outro: 'You are signed in.',
  codeScenes: [],
  chapters: [
    {
      title: 'Sign in and reach your dashboard',
      narration: 'Enter your details and sign in.',
      duration: 4,
      actions: [
        action('fill', 'Phone number', '0123456789'),
        action('fill', 'Password', password),
        action('click', 'Sign in', '', 'button'),
        action('assert', 'Dashboard', '', 'heading'),
      ],
    },
  ],
};
for (const mode of ['rejected', 'slow-success'] as const) {
  test(`browser sign-in: ${mode} reports the real outcome`, { timeout: 45000 }, async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'studio-login-test-'));
    const browser = new BrowserWalkthrough();
    const media = new MediaStore(path.join(root, 'media'));
    const server = createServer((req, res) => {
      if (req.method === 'POST') {
        req.resume();
        const respond = () => {
          res.writeHead(mode === 'rejected' ? 400 : 200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              message: mode === 'rejected' ? `Login rejected (${password})` : 'Signed in',
            }),
          );
        };
        if (mode === 'slow-success') setTimeout(respond, 11000);
        else respond();
        return;
      }
      res.setHeader('Content-Type', 'text/html');
      res.end(
        `<!doctype html><h1>Sign in</h1><form><label>Phone number<input name="phone"></label><label>Password<input name="password" type="password"></label><button>Sign in</button></form><p role="alert"></p><script>document.querySelector('form').onsubmit=async e=>{e.preventDefault();const response=await fetch('/auth/agent/sessions',{method:'POST',body:new URLSearchParams(new FormData(e.target))});const data=await response.json();if(response.ok){document.body.innerHTML='<h1>Dashboard</h1><p>Welcome back</p>';}else document.querySelector('[role=alert]').textContent=data.message;};</script>`,
      );
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      await media.start();
      await browser.open(
        `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`,
        true,
      );
      const recording = browser.record(
        draft,
        media,
        { ...defaultWalkthroughOptions, pace: 'quick' },
        () => {},
      );
      if (mode === 'rejected') {
        await assert.rejects(recording, (error: Error) => {
          assert.match(error.message, /Sign-in request failed/);
          assert.match(error.message, /HTTP 400/);
          assert.match(error.message, /Login rejected/);
          assert.match(error.message, /sign-in form/);
          assert.ok(!error.message.includes(password));
          assert.ok(!error.message.includes('\u001b'));
          return true;
        });
      } else {
        const scenes = await recording;
        assert.equal(scenes.length, 1);
        assert.ok(scenes[0].video!.duration > 10);
      }
    } finally {
      await browser.close();
      media.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  });
}

test(
  'follow-up browser capture restores its local URL, cookies, local storage and session storage in memory',
  { timeout: 45000 },
  async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'studio-resume-'));
    const first = new BrowserWalkthrough(),
      second = new BrowserWalkthrough();
    const media = new MediaStore(path.join(root, 'media'));
    const server = createServer((_req, res) =>
      res.end(
        '<h1>Dashboard</h1><script>if(localStorage.getItem("demo")==="yes" && sessionStorage.getItem("session")==="kept" && document.cookie.includes("auth=ok"))document.querySelector("h1").textContent="Session restored";</script>',
      ),
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
    try {
      await media.start();
      await first.open(url, true);
      await first.page!.evaluate(() => {
        localStorage.setItem('demo', 'yes');
        sessionStorage.setItem('session', 'kept');
        document.cookie = 'auth=ok; path=/';
        history.replaceState({}, '', '/workspace');
      });
      await first.record(
        {
          ...draft,
          chapters: [
            { ...draft.chapters[0], actions: [action('assert', 'Dashboard', '', 'heading')] },
          ],
        },
        media,
        { ...defaultWalkthroughOptions, pace: 'quick' },
        () => {},
      );
      assert.ok(first.resume);
      await second.open(url, true, first.resume!);
      assert.equal(new URL(second.page!.url()).pathname, '/workspace');
      assert.match(await second.page!.locator('body').innerText(), /Session restored/);
    } finally {
      await first.close();
      await second.close();
      media.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  },
);
