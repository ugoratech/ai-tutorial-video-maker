import { app, BrowserWindow, dialog, ipcMain, shell, nativeImage } from 'electron';
import path from 'node:path';
import { fork, type ChildProcess } from 'node:child_process';
import { readFile, writeFile, stat, mkdtemp, chmod, rm } from 'node:fs/promises';
import { z } from 'zod';
import { documentSchema, type Project, type RenderStatus } from '../src/shared/types';
import { scanProject, readProjectFile } from './project';
import { AgentConnections } from './agents';
import type { DirectorContext } from './agent-planner';
import { WalkthroughSession } from './walkthrough-session';
import { MediaStore, mediaReferences } from './media';
import { toolchain, detectFramework } from './platforms';
import { defaultWalkthroughOptions } from './walkthrough-recorder';
import {
  launchRecipeSchema,
  walkthroughSchema,
  targetSchema,
  type WalkthroughOptions,
} from '../src/shared/walkthrough';
import os from 'node:os';
import { ProjectRunner } from './runner';
import { AppCapture } from './capture';
import { projectScripts } from './project';
import {
  revisionRequestSchema,
  localRevision,
  revisionContext,
  mergeRecordedRevision,
} from '../src/shared/revisions';
import { produceNarration } from './production';
import {
  productionSchema,
  productionFromPrompt,
  defaultProduction,
  qualityReview,
} from '../src/shared/production';
import { VoiceService } from './voice';
import { researchPrompt } from './prompt-research';
import { editTutorial } from './revisions';
let window: BrowserWindow;
let project: Project | null = null;
let worker: ChildProcess | null = null;
let output: string | null = null;
let planning = false;
let connections: AgentConnections;
let generationAbort: AbortController | null = null;
let media: MediaStore;
let voices: VoiceService;
let walkthroughSession: WalkthroughSession;
const runner = new ProjectRunner((status) => {
  if (window && !window.isDestroyed()) window.webContents.send('project:status', status);
});
const capture = new AppCapture();
const runOptions = z.object({
  script: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9:_-]*$/),
  url: z.string().max(500),
});
const devUrl = process.env.VITE_DEV_SERVER_URL;
let reloadTimer: ReturnType<typeof setInterval> | undefined;
if (devUrl) {
  process.on('SIGTERM', () => app.quit());
  process.on('message', (message: { type?: string }) => {
    if (message?.type !== 'studio:reload' || reloadTimer) return;
    let checking = false;
    let idleSince = 0;
    reloadTimer = setInterval(async () => {
      if (checking || !window || window.isDestroyed()) return;
      if (planning || worker || voices?.busy) {
        idleSince = 0;
        return;
      }
      checking = true;
      try {
        const reviewing = await window.webContents.executeJavaScript(
          `Boolean(document.querySelector('[data-recording=active]') || document.querySelector('.revision-review') && !document.querySelector('.revision-method')?.textContent.includes('DESKTOP UPDATE REQUIRED'))`,
        );
        if (reviewing) {
          idleSince = 0;
          return;
        }
        if (!idleSince) idleSince = Date.now();
        if (Date.now() - idleSince < 750) return;
        clearInterval(reloadTimer);
        reloadTimer = undefined;
        // Allow the renderer's document autosave to finish before replacing its process.
        app.quit();
      } catch {
        /* A navigation or window close can briefly remove the renderer. */
      } finally {
        checking = false;
      }
    }, 250);
    reloadTimer.unref();
  });
}
function handle(channel: string, fn: (...args: any[]) => unknown) {
  ipcMain.handle(channel, (event, ...args) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame)
      throw new Error('Invalid sender');
    return fn(...args);
  });
}
async function createWindow() {
  window = new BrowserWindow({
    width: 1500,
    height: 980,
    minWidth: 1120,
    minHeight: 760,
    backgroundColor: '#f7f8fa',
    title: 'Tutorial Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.on('closed', () => {
    generationAbort?.abort();
    voices?.cancel();
    void walkthroughSession?.cancel();
    runner.stop();
    capture.clear();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  if (devUrl) await window.loadURL(devUrl);
  else await window.loadFile(path.join(__dirname, '../renderer/index.html'));
}
app.whenReady().then(async () => {
  media = new MediaStore(path.join(app.getPath('userData'), 'recordings'));
  await media.start();
  voices = new VoiceService(
    media,
    path.join(__dirname, 'voice-worker.cjs'),
    path.join(app.getPath('userData'), 'voice-models'),
  );
  handle('voice:generate', (input: unknown) => voices.generate(input));
  handle('voice:cancel', () => voices.cancel());
  handle('voice:recording', (input: unknown) => voices.recording(input));
  walkthroughSession = new WalkthroughSession(runner, media, (event) => {
    if (window && !window.isDestroyed()) window.webContents.send('plan:activity', event);
  });
  connections = new AgentConnections(app.getPath('userData'));
  await connections.init();
  await rm(path.join(app.getPath('userData'), 'openai-settings.json'), { force: true });
  handle('project:select', async () => {
    if (planning) throw new Error('Wait for planning to finish.');
    const result = await dialog.showOpenDialog(window, {
      properties: ['openDirectory'],
      title: 'Choose a project to explain',
    });
    if (result.canceled) return null;
    const selected = await scanProject(result.filePaths[0]);
    runner.stop();
    capture.clear();
    project = selected;
    return project;
  });
  handle('project:read', async (file: unknown) => {
    if (!project) throw new Error('Choose a project first.');
    return readProjectFile(project, z.string().max(500).parse(file));
  });
  const providerSchema = z.enum(['codex', 'gemini']);
  handle('app:config', () => connections.config());
  handle('agents:select', (input: unknown) => {
    if (planning) throw new Error('Wait for generation to finish.');
    return connections.select(providerSchema.parse(input));
  });
  handle('agents:locate', async (input: unknown) => {
    if (planning) throw new Error('Wait for generation to finish.');
    const provider = providerSchema.parse(input);
    const result = await dialog.showOpenDialog(window, {
      title: `Locate ${provider} CLI executable`,
      properties: ['openFile'],
    });
    return result.canceled
      ? connections.config()
      : connections.locate(provider, result.filePaths[0]);
  });
  handle('agents:setup', async (input: unknown) => {
    const provider = providerSchema.parse(input);
    const command = await connections.setupCommand(provider);
    if (process.platform === 'darwin') {
      const directory = await mkdtemp(path.join(os.tmpdir(), 'tutorial-connect-'));
      const file = path.join(directory, `Connect ${provider}.command`);
      await writeFile(file, `#!/bin/zsh\n${command}\n`, { mode: 0o700 });
      await chmod(file, 0o700);
      const error = await shell.openPath(file);
      if (error) throw new Error(error);
      return 'Complete sign-in in Terminal, then refresh your connections.';
    }
    const { clipboard } = await import('electron');
    clipboard.writeText(command);
    return 'Setup command copied. Run it in your terminal, sign in, then refresh your connections.';
  });
  handle('plan:cancel', () => {
    generationAbort?.abort();
    if (planning) voices?.cancel();
    if (runner.status.phase === 'starting') runner.stop();
    if (planning) {
      capture.clear();
      void walkthroughSession.cancel();
    }
  });
  handle('brand:logo', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose a video logo',
      properties: ['openFile'],
      filters: [{ name: 'Logo image', extensions: ['png', 'jpg', 'jpeg'] }],
    });
    if (result.canceled) return null;
    const file = result.filePaths[0];
    if ((await stat(file)).size > 5000000) throw new Error('Choose a logo smaller than 5 MB.');
    let image = nativeImage.createFromPath(file);
    if (image.isEmpty())
      throw new Error('This image could not be decoded. Choose a PNG or JPEG logo.');
    const size = image.getSize();
    if (size.width > 512 || size.height > 512)
      image = image.resize(size.width >= size.height ? { width: 512 } : { height: 512 });
    const data = image.toDataURL();
    if (data.length > 2800000) throw new Error('The logo is too large after decoding.');
    return data;
  });
  handle('sound:choose', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose an audio file',
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'ogg'] }],
    });
    if (result.canceled) return null;
    return media.addAudio(result.filePaths[0]);
  });
  handle('project:runtime', async () => ({
    scripts: project ? await projectScripts(project) : [],
    status: runner.status,
    toolchain: await toolchain(),
    framework: project
      ? detectFramework(
          project,
          project.files.some((f) => f.path === 'package.json')
            ? JSON.parse(await readProjectFile(project, 'package.json'))
            : undefined,
        )
      : undefined,
  }));
  handle('project:start', async (input: unknown) => {
    if (!project) throw new Error('Choose a project first.');
    return runner.start(project, runOptions.parse(input));
  });
  handle('project:stop', () => runner.stop());
  handle('project:capture', async (route: unknown) => {
    if (runner.status.phase !== 'running')
      throw new Error('Start the local project before capturing a page.');
    return capture.capture(runner.status.url, z.string().max(500).parse(route));
  });
  const walkthroughOptionsSchema = z.object({
    target: targetSchema,
    deviceId: z.string().max(200).optional(),
    includeCode: z.boolean(),
    installDependencies: z.boolean(),
    captureOpening: z.boolean().default(true),
    pace: z.enum(['relaxed', 'standard', 'quick']),
  });
  async function directorContext(
    prompt: string,
    useAI: boolean,
    overrideProject?: Project,
  ): Promise<DirectorContext | undefined> {
    const selectedProject = overrideProject || project;
    if (!selectedProject) throw new Error('Choose a project first.');
    if (!useAI) return undefined;
    const config = await connections.config();
    if (!config.aiAvailable)
      throw new Error(
        'Connect Codex or Gemini in AI connections to plan a prompt-based app walkthrough.',
      );
    const binary = await connections.binary(config.provider);
    if (!binary) throw new Error('The selected agent is not installed.');
    return {
      provider: config.provider,
      binary,
      project: selectedProject,
      prompt,
      resources: path.join(app.getAppPath(), 'resources'),
      signal: generationAbort?.signal,
      report: (event) => {
        if (!window.isDestroyed()) window.webContents.send('plan:activity', event);
      },
    };
  }
  handle('walkthrough:prepare', async (input: unknown) => {
    if (planning) throw new Error('A walkthrough is already in progress.');
    if (!project) throw new Error('Choose a project first.');
    planning = true;
    generationAbort = new AbortController();
    try {
      const options = walkthroughOptionsSchema.parse(input);
      const context = await directorContext(
        'Inspect how to launch this application locally.',
        true,
      );
      await walkthroughSession.prepare(project, options, context);
      return runner.status;
    } finally {
      planning = false;
      generationAbort = null;
    }
  });
  handle('walkthrough:record', async (input: unknown) => {
    if (planning) throw new Error('A walkthrough is already in progress.');
    const request = z
      .object({
        recipe: launchRecipeSchema,
        walkthrough: walkthroughSchema,
        options: walkthroughOptionsSchema,
      })
      .parse(input);
    if (request.walkthrough.codeScenes.length)
      throw new Error('Manual recordings cannot add source-code scenes.');
    planning = true;
    generationAbort = new AbortController();
    try {
      return await walkthroughSession.recordPrepared(
        request.recipe,
        request.walkthrough,
        request.options,
        generationAbort.signal,
      );
    } finally {
      planning = false;
      generationAbort = null;
    }
  });
  handle('document:resolve-media', async (input: unknown) =>
    media.hydrate(documentSchema.parse(input)),
  );
  handle('prompt:research', async (input: unknown) => {
    const prompt = z.string().trim().min(10).max(6000).parse(input);
    if (planning) throw new Error('Wait for the current request to finish.');
    planning = true;
    generationAbort = new AbortController();
    try {
      return await researchPrompt((await directorContext(prompt, true))!);
    } finally {
      planning = false;
      generationAbort = null;
    }
  });
  handle('plan:generate', async (input: unknown) => {
    const request = z
      .object({
        prompt: z.string().trim().min(10).max(6000),
        useAI: z.boolean(),
        production: productionSchema.optional(),
        walkthrough: walkthroughOptionsSchema.optional(),
      })
      .parse(input);
    if (!project) throw new Error('Choose a project first.');
    if (planning) throw new Error('A walkthrough is already in progress.');
    planning = true;
    generationAbort = new AbortController();
    try {
      const settings = productionFromPrompt(
        request.prompt,
        request.production || defaultProduction,
      );
      const context = await directorContext(request.prompt, request.useAI);
      if (context) context.production = settings;
      const plan = await walkthroughSession.generate(
        project,
        request.walkthrough || defaultWalkthroughOptions,
        context,
      );
      const produced = await produceNarration(
        plan,
        settings,
        (input) => voices.generate(input),
        (message) => {
          if (!window.isDestroyed())
            window.webContents.send('plan:activity', { kind: 'planning', message });
        },
        generationAbort.signal,
      );
      return { ...produced, mode: request.useAI ? 'ai' : 'local' };
    } finally {
      planning = false;
      generationAbort = null;
    }
  });
  handle('plan:revise', async (input: unknown) => {
    const request = revisionRequestSchema
      .extend({ walkthrough: walkthroughOptionsSchema.optional() })
      .parse(input);
    if (planning) throw new Error('Wait for the current request to finish.');
    const local = localRevision(request);
    if (local) return local;
    planning = true;
    generationAbort = new AbortController();
    try {
      if (request.mode === 'edit') {
        const context = await directorContext(request.instruction, true, {
          name: request.document.projectName || 'Tutorial',
          root: app.getPath('userData'),
          files: [],
          truncated: false,
        });
        return await editTutorial(context!, request);
      }
      if (!project)
        throw new Error(
          'Select the source project to record new steps. Editing existing footage does not need the source folder.',
        );
      const originalChapter = request.document.plan.scenes.find((s) => s.id === request.sceneId);
      if (request.sceneId && !originalChapter)
        throw new Error('The selected chapter no longer exists.');
      const context = await directorContext(
        `Continue from the current session. FOLLOW-UP RECORDING ONLY. Record only the requested new or replacement steps; do not recreate this entire tutorial or repeat earlier actions. CURRENT TUTORIAL: ${JSON.stringify(revisionContext(request))}. ${originalChapter ? 'Replace only the selected chapter.' : 'Add only the new steps; keep the existing introduction and conclusion.'} USER FOLLOW-UP: ${request.instruction}`,
        true,
      );
      const recorded = await walkthroughSession.generate(
        project,
        {
          ...(request.walkthrough || defaultWalkthroughOptions),
          captureOpening: false,
          includeCode: false,
        },
        context,
      );
      generationAbort.signal.throwIfAborted();
      return mergeRecordedRevision(request, recorded);
    } finally {
      planning = false;
      generationAbort = null;
    }
  });
  handle('document:save', async (input: unknown) => {
    const doc = documentSchema.parse(input);
    const result = await dialog.showSaveDialog(window, {
      defaultPath: doc.plan.title.replace(/[^a-z0-9 -]/gi, '') + '.tutorial.json',
      filters: [{ name: 'Tutorial project', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await media.saveAssets(doc, result.filePath);
    const portable = structuredClone(doc);
    for (const ref of mediaReferences(portable)) delete ref.src;
    await writeFile(result.filePath, JSON.stringify(portable, null, 2));
    return result.filePath;
  });
  handle('document:load', async () => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      filters: [{ name: 'Tutorial project', extensions: ['json'] }],
    });
    if (result.canceled) return null;
    const file = result.filePaths[0];
    if ((await stat(file)).size > 32000000) throw new Error('Tutorial document exceeds 32 MB.');
    const doc = documentSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    runner.stop();
    capture.clear();
    project = null;
    return media.loadAssets(doc, file);
  });
  handle('video:render', async (input: unknown) => {
    const doc = await media.hydrate(documentSchema.parse(input));
    const issue = qualityReview(doc).find((issue) => issue.level === 'error');
    if (issue) throw new Error(`${issue.title}: ${issue.detail}`);
    if (worker) throw new Error('An export is already in progress.');
    const result = await dialog.showSaveDialog(window, {
      defaultPath: doc.plan.title.replace(/[^a-z0-9 -]/gi, '') + '.mp4',
      filters: [{ name: 'MP4 video', extensions: ['mp4'] }],
    });
    if (result.canceled || !result.filePath) return false;
    if (worker) throw new Error('An export is already in progress.');
    const child = fork(path.join(__dirname, 'render-worker.cjs'), [], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    worker = child;
    let ended = false;
    let diagnostics = '';
    child.stderr?.on('data', (chunk) => {
      diagnostics = (diagnostics + String(chunk)).slice(-3000);
    });
    child.on('message', (status: RenderStatus) => {
      if (status.phase === 'complete') {
        output = status.output || null;
        ended = true;
      }
      if (status.phase === 'error' || status.phase === 'cancelled') ended = true;
      if (!window.isDestroyed()) window.webContents.send('video:progress', status);
    });
    child.on('error', (error) => {
      ended = true;
      if (!window.isDestroyed())
        window.webContents.send('video:progress', {
          phase: 'error',
          progress: 0,
          message: error.message,
        });
    });
    child.on('exit', () => {
      if (worker === child) worker = null;
      if (!ended && !window.isDestroyed())
        window.webContents.send('video:progress', {
          phase: 'error',
          progress: 0,
          message: 'The render process stopped unexpectedly. ' + diagnostics.slice(-500),
        });
    });
    child.send({
      type: 'start',
      document: doc,
      output: result.filePath,
      appRoot: app.getAppPath(),
      development: !!devUrl,
    });
    return true;
  });
  handle('video:cancel', () => {
    worker?.send({ type: 'cancel' });
  });
  handle('video:reveal', () => {
    if (output) shell.showItemInFolder(output);
  });
  await createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});
app.on('before-quit', () => {
  voices?.cancel();
  generationAbort?.abort();
  void walkthroughSession?.cancel();
  media?.close();
  runner.stop();
  capture.clear();
  worker?.kill();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
