import { chromium, type Browser, type BrowserContext, type Page, type Locator } from 'playwright';
import { mkdtemp, mkdir, writeFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { stringify } from 'yaml';
import { setTimeout as delay } from 'node:timers/promises';
import { getVideoMetadata } from '@remotion/renderer';
import type {
  Walkthrough,
  WalkthroughAction,
  WalkthroughOptions,
  LaunchRecipe,
} from '../src/shared/walkthrough';
import type { Plan, Scene, ResearchEvent } from '../src/shared/types';
import type { MediaStore } from './media';
import { localURL } from './runner';
import { tool } from './platforms';
import { runCLI } from './agents';
type Report = (event: ResearchEvent) => void;
export const defaultWalkthroughOptions: WalkthroughOptions = {
  target: 'auto',
  includeCode: false,
  installDependencies: true,
  captureOpening: true,
  pace: 'standard',
};
function abort(signal?: AbortSignal) {
  signal?.throwIfAborted();
}
function locator(page: Page, action: WalkthroughAction): Locator {
  if (action.by === 'role')
    return page.getByRole(action.role as Parameters<Page['getByRole']>[0], {
      name: action.target,
      exact: true,
    });
  if (action.by === 'label') return page.getByLabel(action.target, { exact: true });
  if (action.by === 'text') return page.getByText(action.target, { exact: true });
  if (action.by === 'testId') return page.getByTestId(action.target);
  if (action.by === 'id') return page.locator(`[id=${JSON.stringify(action.target)}]`);
  return page.locator(action.target);
}
export async function performBrowserAction(
  page: Page,
  action: WalkthroughAction,
  origin: string,
  checkAppFailure?: () => Promise<void>,
) {
  if (action.type === 'wait') {
    await page.waitForTimeout(action.seconds * 1000);
    return;
  }
  if (action.type === 'goto') {
    const next = localURL(new URL(action.value || action.target, origin).href);
    if (next.origin !== new URL(origin).origin)
      throw new Error('Walkthrough navigation must stay inside the local app.');
    await page.goto(next.href, { waitUntil: 'domcontentloaded' });
    return;
  }
  if (action.type === 'back') {
    await page.goBack();
    return;
  }
  if (action.type === 'scroll') {
    await page.mouse.wheel(0, Number(action.value) || 500);
    return;
  }
  if (action.type === 'hideKeyboard') return;
  const matched = locator(page, action);
  const target = action.index == null ? matched : matched.nth(action.index);
  if (action.type === 'assert') {
    // Authentication and client-side route transitions can outlast ordinary UI actions.
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (await target.isVisible()) return;
      await checkAppFailure?.();
      await page.waitForTimeout(200);
    }
    throw new Error(`Expected “${action.target}” to appear within 30 seconds.`);
  }
  await target.waitFor({ state: 'visible', timeout: 10000 });
  const box = await target.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
  switch (action.type) {
    case 'click':
      await target.click();
      break;
    case 'fill':
      await target.fill('');
      await target.pressSequentially(action.value, { delay: 45 });
      break;
    case 'press':
      await target.press(action.value);
      break;
    case 'select':
      await target.selectOption(action.value);
      break;
    case 'check':
      await target.check();
      break;
    default:
      throw new Error(`Unsupported browser action ${action.type}`);
  }
}
export type BrowserResume = {
  url: string;
  storage: Awaited<ReturnType<BrowserContext['storageState']>>;
  session: Record<string, string>;
};
export class BrowserWalkthrough {
  resume: BrowserResume | null = null;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  page: Page | null = null;
  private temporary = '';
  private started = 0;
  private origin = '';
  private failures: { endpoint: string; method: string; detail: string; at: number }[] = [];
  private enteredValues = new Set<string>();
  private clean(message: string) {
    let result = message.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
    for (const value of [...this.enteredValues].sort((a, b) => b.length - a.length))
      result = result.split(value).join('[redacted]');
    return result;
  }
  private endpoint(url: string) {
    const parsed = new URL(url);
    return parsed.origin + parsed.pathname;
  }
  private async checkSignInFailure() {
    const failure = [...this.failures]
      .reverse()
      .find(
        (item) =>
          item.method === 'POST' &&
          Date.now() - item.at < 45000 &&
          /(?:auth|login|sessions?|sign[-_]?in)(?:\/|$)/i.test(new URL(item.endpoint).pathname),
      );
    if (failure && (await this.page!.locator('input[type="password"]:visible').count()))
      throw new Error(
        `Sign-in request failed: ${failure.method} ${failure.endpoint} — ${failure.detail}. The app is still showing the sign-in form.`,
      );
  }
  private async failureDetail(error: unknown) {
    const page = this.page!;
    const alerts = await page
      .locator('[role="alert"], [aria-live="assertive"]')
      .allTextContents()
      .catch(() => []);
    const details = [
      error instanceof Error ? error.message : 'Interaction failed.',
      `Current page: ${this.endpoint(page.url())}.`,
      ...alerts
        .map((text) => text.trim())
        .filter(Boolean)
        .slice(0, 2)
        .map((text) => `App message: ${this.clean(text).slice(0, 300)}`),
      ...this.failures
        .filter((failure) => Date.now() - failure.at < 45000)
        .slice(-3)
        .map((failure) => `${failure.method} ${failure.endpoint}: ${failure.detail}`),
    ];
    return this.clean(details.join(' '));
  }
  async open(url: string, headless = process.env.STUDIO_HEADLESS === '1', resume?: BrowserResume) {
    this.origin = localURL(url).origin;
    if (resume && localURL(resume.url).origin !== this.origin) resume = undefined;
    this.temporary = await mkdtemp(path.join(os.tmpdir(), 'tutorial-browser-'));
    try {
      this.browser = await chromium.launch({ headless });
    } catch {
      throw new Error(
        'Playwright Chromium is missing. Run npm run setup:browser once, then retry.',
      );
    }
    this.context = await this.browser.newContext({
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: this.temporary, size: { width: 1440, height: 900 } },
      reducedMotion: 'reduce',
      storageState: resume?.storage,
    });
    if (resume)
      await this.context.addInitScript(
        ({ origin, values }) => {
          if (location.origin === origin)
            for (const [key, value] of Object.entries(values)) sessionStorage.setItem(key, value);
        },
        { origin: this.origin, values: resume.session },
      );
    await this.context.route('**/*', async (route) => {
      const request = route.request();
      if (request.isNavigationRequest() && request.frame() === this.page?.mainFrame()) {
        try {
          if (localURL(request.url()).origin !== this.origin) {
            await route.abort();
            return;
          }
        } catch {
          await route.abort();
          return;
        }
      }
      await route.continue();
    });
    this.page = await this.context.newPage();
    this.failures = [];
    this.enteredValues.clear();
    this.page.on('response', async (response) => {
      const request = response.request();
      if (!['fetch', 'xhr'].includes(request.resourceType())) return;
      if (response.status() < 400) {
        this.failures = this.failures.filter(
          (failure) =>
            failure.method !== request.method() ||
            failure.endpoint !== this.endpoint(response.url()),
        );
        return;
      }
      const failure = {
        endpoint: this.endpoint(response.url()),
        method: request.method(),
        detail: `HTTP ${response.status()}`,
        at: Date.now(),
      };
      this.failures.push(failure);
      this.failures = this.failures.slice(-8);
      // Extract only a short server error message, never request bodies, cookies, or tokens.
      if (response.headers()['content-type']?.includes('json')) {
        try {
          const data = await response.json();
          const message =
            typeof data?.message === 'string'
              ? data.message
              : typeof data?.error?.message === 'string'
                ? data.error.message
                : typeof data?.error === 'string'
                  ? data.error
                  : '';
          if (message) failure.detail += `: ${this.clean(message).slice(0, 300)}`;
        } catch {}
      }
    });
    this.page.on('requestfailed', (request) => {
      if (
        !['fetch', 'xhr'].includes(request.resourceType()) ||
        request.failure()?.errorText === 'net::ERR_ABORTED'
      )
        return;
      this.failures.push({
        endpoint: this.endpoint(request.url()),
        method: request.method(),
        detail: request.failure()?.errorText || 'Network request failed',
        at: Date.now(),
      });
      this.failures = this.failures.slice(-8);
    });
    this.started = Date.now();
    this.page.setDefaultTimeout(10000);
    this.page.on('dialog', (dialog) => dialog.dismiss());
    this.page.on('popup', (popup) => popup.close());
    // A restrained cursor marker is part of the recording and follows real mouse events.
    await this.page.addInitScript(() => {
      addEventListener('DOMContentLoaded', () => {
        const cursor = document.createElement('div');
        cursor.id = 'tutorial-recording-cursor';
        cursor.style.cssText =
          'position:fixed;left:0;top:0;width:22px;height:22px;border:2px solid #93b866;border-radius:50%;background:#c9f39c44;pointer-events:none;z-index:2147483647;transform:translate(-100px,-100px)';
        document.documentElement.append(cursor);
        addEventListener(
          'mousemove',
          (event) =>
            (cursor.style.transform = `translate(${event.clientX - 11}px,${event.clientY - 11}px)`),
        );
        addEventListener('mousedown', () => (cursor.style.background = '#c9f39ccc'));
        addEventListener('mouseup', () => (cursor.style.background = '#c9f39c44'));
      });
    });
    await this.page.goto(resume?.url || url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await this.page.waitForTimeout(600);
    return this.observe();
  }
  async observe() {
    if (!this.page) throw new Error('Browser is not open.');
    return {
      url: this.page.url(),
      title: await this.page.title(),
      accessibility: await this.page.locator('body').ariaSnapshot(),
      text: (await this.page.locator('body').innerText()).slice(0, 16000),
    };
  }
  async record(
    walkthrough: Walkthrough,
    media: MediaStore,
    options: WalkthroughOptions,
    report: Report,
    signal?: AbortSignal,
  ): Promise<Scene[]> {
    if (!this.page || !this.context) throw new Error('The app is not open in Playwright.');
    const page = this.page;
    const chapters: { scene: Scene; start: number; duration: number }[] = [];
    for (const [index, chapter] of walkthrough.chapters.entries()) {
      abort(signal);
      report({ kind: 'capture', message: `Recording step ${index + 1}: ${chapter.title}` });
      const start = (Date.now() - this.started) / 1000;
      const steps: { label: string; at: number }[] = [];
      for (const action of chapter.actions) {
        abort(signal);
        const at = (Date.now() - this.started) / 1000 - start;
        report({
          kind: 'capture',
          message: `${chapter.title}: ${action.type}${action.target ? ' “' + action.target + '”' : ''}`,
        });
        steps.push({
          label: action.type === 'fill' ? `Enter ${action.target}` : action.target || action.type,
          at,
        });
        try {
          if (action.type === 'fill' && action.value) this.enteredValues.add(action.value);
          await performBrowserAction(page, action, this.origin, () => this.checkSignInFailure());
        } catch (error) {
          throw new Error(
            `Walkthrough stopped at “${chapter.title}”: ${await this.failureDetail(error)}`,
          );
        }
        await page.waitForTimeout(
          options.pace === 'quick' ? 300 : options.pace === 'relaxed' ? 1100 : 650,
        );
        if ((Date.now() - this.started) / 1000 - start > 58)
          throw new Error(
            `Chapter “${chapter.title}” exceeded 58 seconds. Split it into smaller steps.`,
          );
      }
      const elapsed = (Date.now() - this.started) / 1000 - start;
      const padding = Math.max(1, chapter.duration - elapsed);
      await page.waitForTimeout(padding * 1000);
      const duration = (Date.now() - this.started) / 1000 - start;
      const image = `data:image/jpeg;base64,${(await page.screenshot({ type: 'jpeg', quality: 65 })).toString('base64')}`;
      chapters.push({
        start,
        duration,
        scene: {
          id: `walk-${index}`,
          kind: 'demo',
          title: chapter.title,
          narration: chapter.narration,
          file: '',
          code: '',
          duration: Math.min(60, Math.ceil(duration)),
          image,
          steps,
        },
      });
    }
    const video = page.video()!;
    const elapsed = (Date.now() - this.started) / 1000;
    this.resume = {
      url: page.url(),
      storage: await this.context.storageState({ indexedDB: true }),
      session: await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage))),
    };
    await this.context.close();
    this.context = null;
    const file = await video.path();
    const asset = await media.add(file);
    const correction = asset.duration / elapsed;
    return chapters.map(({ scene, start, duration }) => ({
      ...scene,
      video: {
        ...asset,
        start: Math.max(0, start * correction),
        duration: Math.min(duration * correction, asset.duration - start * correction),
      },
    }));
  }
  async close() {
    await this.context?.close().catch(() => {});
    await this.browser?.close().catch(() => {});
    this.context = null;
    this.browser = null;
    this.page = null;
    if (this.temporary) await rm(this.temporary, { recursive: true, force: true });
  }
}
export function compactNativeHierarchy(raw: string) {
  const root = JSON.parse(raw);
  const nodes: { text: string; id: string; bounds: string; index: number; enabled: boolean }[] = [];
  const counts = new Map<string, number>();
  const visit = (node: any) => {
    const a = node.attributes || {};
    const text = a.accessibilityText || a.text || a.hintText || a.title || '';
    const id = a['resource-id'] || '';
    if ((text || id) && a.bounds !== '[0,0][0,0]') {
      const key = text || id,
        index = counts.get(key) || 0;
      counts.set(key, index + 1);
      nodes.push({ text, id, bounds: a.bounds || '', index, enabled: a.enabled !== 'false' });
    }
    for (const child of node.children || []) visit(child);
  };
  visit(root);
  return JSON.stringify({ nodes });
}
export function nativeSelector(action: WalkthroughAction) {
  const literal = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const selector =
    action.by === 'id' || action.by === 'testId'
      ? { id: literal(action.target) }
      : action.by === 'point'
        ? { point: action.target }
        : { text: `(?s)(?:.*\\R)?${literal(action.target)}(?:\\R.*)?` };
  return action.index == null ? selector : { ...selector, index: action.index };
}
export function maestroCommands(actions: WalkthroughAction[]) {
  const result: any[] = [];
  for (const action of actions) {
    const target = nativeSelector(action);
    const tapTarget =
      action.tapPoint && action.by !== 'point' ? { ...target, point: action.tapPoint } : target;
    switch (action.type) {
      case 'click':
        result.push({ tapOn: tapTarget });
        break;
      case 'fill':
        result.push({ tapOn: tapTarget }, 'eraseText', {
          inputText: { text: action.value, label: `Enter ${action.target}` },
        });
        break;
      case 'assert':
        result.push({ extendedWaitUntil: { visible: target, timeout: 30000 } });
        break;
      case 'scroll':
        result.push(
          action.target
            ? {
                scrollUntilVisible: {
                  element: target,
                  direction: Number(action.value) < 0 ? 'UP' : 'DOWN',
                  timeout: 30000,
                  centerElement: true,
                },
              }
            : {
                swipe: { direction: Number(action.value) < 0 ? 'DOWN' : 'UP', duration: 700 },
              },
        );
        break;
      case 'back':
        result.push('back');
        break;
      case 'hideKeyboard':
        result.push(
          action.target
            ? { tapOn: { ...target, optional: true } }
            : { hideKeyboard: { optional: true, label: 'Dismiss keyboard if needed' } },
        );
        break;
      case 'press':
        if (action.value !== 'Enter') throw new Error('Native key actions support Enter only.');
        result.push({ pressKey: 'Enter' });
        break;
      case 'wait':
        result.push({
          waitForAnimationToEnd: {
            timeout: Math.min(15000, Math.max(1000, action.seconds * 1000)),
          },
        });
        break;
      default:
        throw new Error(
          `The native recorder does not support ${action.type}. Use tap/type/scroll/assert actions.`,
        );
    }
  }
  return result;
}
async function findRecording(directory: string, name: string): Promise<string | null> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const found = await findRecording(file, name);
      if (found) return found;
    } else if (entry.name === name + '.mp4') return file;
  }
  return null;
}
export class NativeWalkthrough {
  private cancellation = new AbortController();
  constructor(
    readonly recipe: LaunchRecipe,
    readonly deviceId: string,
  ) {}
  async captureOpening(media: MediaStore, report: Report, signal?: AbortSignal): Promise<Scene> {
    signal = AbortSignal.any([this.cancellation.signal, ...(signal ? [signal] : [])]);
    abort(signal);
    const maestro = await tool('maestro');
    if (!maestro) throw new Error('Install Maestro to record a native app opening.');
    const directory = await mkdtemp(path.join(os.tmpdir(), 'tutorial-native-opening-'));
    try {
      await mkdir(path.join(directory, 'clips'));
      const flow = path.join(directory, 'opening.yaml');
      await writeFile(
        flow,
        stringify({ appId: this.recipe.appId }) +
          '---\n' +
          stringify([
            { stopApp: { appId: this.recipe.appId } },
            { startRecording: { path: 'clips/app-opening', label: 'Record app opening' } },
            {
              launchApp: {
                appId: this.recipe.appId,
                stopApp: false,
                clearState: false,
                clearKeychain: false,
              },
            },
            { waitForAnimationToEnd: { timeout: 15000 } },
            'stopRecording',
          ]),
      );
      report({
        kind: 'capture',
        message:
          'Recording one app launch before inspection. Saved app data is preserved; chapters continue in this session.',
      });
      await runCLI(
        maestro,
        [
          '--device',
          this.deviceId,
          'test',
          '--test-output-dir',
          path.join(directory, 'results'),
          flow,
        ],
        { timeout: 120000, signal, label: 'Native opening capture' },
      );
      abort(signal);
      const file = await findRecording(directory, 'app-opening');
      if (!file) throw new Error('Maestro finished without the app-opening recording.');
      const asset = await media.add(file);
      return {
        id: 'native-opening',
        kind: 'demo',
        title: 'Open the app',
        narration: 'Launch the app and wait for the opening screen.',
        file: '',
        code: '',
        duration: Math.min(60, Math.max(4, Math.ceil(asset.duration))),
        video: asset,
      };
    } catch (error) {
      throw new Error(
        `Could not record the app opening. ${error instanceof Error ? error.message : 'Capture failed.'}`,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  async observe() {
    const maestro = await tool('maestro');
    if (!maestro) throw new Error('Install Maestro to inspect a native app.');
    const result = await runCLI(maestro, ['--device', this.deviceId, 'hierarchy'], {
      timeout: 90000,
      label: 'Maestro UI inspection',
      signal: this.cancellation.signal,
    });
    return {
      platform: this.recipe.target,
      appId: this.recipe.appId,
      hierarchy: compactNativeHierarchy(result.stdout),
    };
  }
  async record(
    walkthrough: Walkthrough,
    media: MediaStore,
    _options: WalkthroughOptions,
    report: Report,
    signal?: AbortSignal,
  ): Promise<Scene[]> {
    signal = AbortSignal.any([this.cancellation.signal, ...(signal ? [signal] : [])]);
    const maestro = (await tool('maestro'))!;
    const directory = await mkdtemp(path.join(os.tmpdir(), 'tutorial-native-'));
    const scenes: Scene[] = [];
    const secrets = walkthrough.chapters.flatMap((chapter) =>
      chapter.actions.filter((action) => action.type === 'fill').map((action) => action.value),
    );
    try {
      const commands = walkthrough.chapters.flatMap((chapter, index) => [
        { waitForAnimationToEnd: { timeout: 5000 } },
        { startRecording: { path: `clips/chapter-${index}`, label: chapter.title } },
        ...maestroCommands(chapter.actions),
        'stopRecording',
      ]);
      await mkdir(path.join(directory, 'clips'));
      const flow = path.join(directory, 'walkthrough.yaml');
      await writeFile(
        flow,
        stringify({ appId: this.recipe.appId }) + '---\n' + stringify(commands),
      );
      report({
        kind: 'capture',
        message: `Recording ${walkthrough.chapters.length} chapters in the current app session…`,
      });
      try {
        await runCLI(
          maestro,
          [
            '--device',
            this.deviceId,
            'test',
            '--test-output-dir',
            path.join(directory, 'results'),
            flow,
          ],
          {
            timeout: Math.min(900000, 120000 + walkthrough.chapters.length * 60000),
            signal,
            label: 'Maestro walkthrough',
            sensitiveValues: secrets,
            onOutput: (output) => {
              const message = output.trim();
              if (message) report({ kind: 'capture', message: message.slice(-600) });
            },
          },
        );
      } catch (error) {
        let message = error instanceof Error ? error.message : 'Native interaction failed.';
        for (const secret of secrets.filter(Boolean))
          message = message.split(secret).join('[redacted]');
        throw new Error(`Native walkthrough stopped in the current app session. ${message}`);
      }
      for (const [index, chapter] of walkthrough.chapters.entries()) {
        abort(signal);
        const file = await findRecording(directory, `chapter-${index}`);
        if (!file) throw new Error(`Maestro finished without a recording for “${chapter.title}”.`);
        const asset = await media.add(file);
        scenes.push({
          id: `native-${index}`,
          kind: 'demo',
          title: chapter.title,
          narration: chapter.narration,
          file: '',
          code: '',
          duration: Math.min(60, Math.max(chapter.duration, Math.ceil(asset.duration))),
          video: asset,
          steps: chapter.actions.map((action, i) => ({
            label: action.target || action.type,
            at: (i * asset.duration) / chapter.actions.length,
          })),
        });
      }
      return scenes;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  async close() {
    this.cancellation.abort();
  }
}
export function assembleWalkthrough(
  draft: Walkthrough,
  scenes: Scene[],
  codeScenes: Scene[] = [],
): Plan {
  return {
    title: draft.title,
    summary: draft.summary,
    scenes: [
      {
        id: 'walk-intro',
        kind: 'intro',
        title: draft.title,
        narration: draft.intro || draft.summary,
        file: '',
        code: '',
        duration: Math.max(
          4,
          Math.min(
            60,
            Math.ceil(((draft.intro || draft.summary).split(/\s+/).length / 145) * 60 + 1),
          ),
        ),
      },
      ...scenes,
      ...codeScenes,
      {
        id: 'walk-outro',
        kind: 'outro',
        title: 'Your next step',
        narration: draft.outro || 'Put these steps into practice in your app.',
        file: '',
        code: '',
        duration: Math.max(
          4,
          Math.min(
            60,
            Math.ceil(
              ((draft.outro || 'Put these steps into practice in your app.').split(/\s+/).length /
                145) *
                60 +
                1,
            ),
          ),
        ),
      },
    ],
  };
}
