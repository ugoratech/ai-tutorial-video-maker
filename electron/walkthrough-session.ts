import { readSource } from './project';
import { toolchain, detectFramework } from './platforms';
import { discoverLaunch, directWalkthrough, type DirectorContext } from './agent-planner';
import { BrowserWalkthrough, NativeWalkthrough, assembleWalkthrough } from './walkthrough-recorder';
import type { BrowserResume } from './walkthrough-recorder';
import type { Project, Plan, ResearchEvent } from '../src/shared/types';
import type { LaunchRecipe, Walkthrough, WalkthroughOptions } from '../src/shared/walkthrough';
import { prefersExistingSession } from '../src/shared/walkthrough';
import type { ProjectRunner } from './runner';
import type { MediaStore } from './media';
export async function fallbackLaunch(project: Project): Promise<LaunchRecipe> {
  const manifest = JSON.parse(await readSource(project, 'package.json'));
  if (detectFramework(project, manifest) !== 'web')
    throw new Error(
      'Connect Codex or Gemini to inspect native build instructions and app identifiers.',
    );
  const script = manifest.scripts?.dev ? 'dev' : manifest.scripts?.start ? 'start' : null;
  if (!script) throw new Error('Connect an AI agent to determine this project’s launch command.');
  const isVite = String(manifest.scripts[script]).includes('vite');
  return {
    framework: 'web',
    target: 'web',
    reason: 'Using the project’s existing development script.',
    url: `http://127.0.0.1:${isVite ? 5173 : 3000}`,
    appId: '',
    filesRead: ['package.json'],
    preparation: [],
    launch: { program: 'npm', args: ['run', script], cwd: '.' },
  };
}
export class WalkthroughSession {
  private active: BrowserWalkthrough | NativeWalkthrough | null = null;
  private browserResume: { root: string; state: BrowserResume } | null = null;
  constructor(
    private runner: ProjectRunner,
    private media: MediaStore,
    private report: (event: ResearchEvent) => void,
  ) {}
  async prepare(project: Project, options: WalkthroughOptions, context?: DirectorContext) {
    const running = this.runner.runningRecipe(project, options);
    if (running) {
      this.report({
        kind: 'runtime',
        message: 'Using the already-running app and preserving its current state.',
      });
      return running;
    }
    const recipe = context
      ? await discoverLaunch(context, options, await toolchain())
      : await fallbackLaunch(project);
    this.report({ kind: 'runtime', message: recipe.reason });
    if (
      recipe.target !== 'web' &&
      (options.captureOpening === false || prefersExistingSession(context?.prompt || ''))
    ) {
      if (await this.runner.attachRecipe(project, recipe, options)) return recipe;
      if (prefersExistingSession(context?.prompt || ''))
        throw new Error(
          'The prompt requests the existing app session, but this app is not running on the selected simulator. Open it on that device, then generate again.',
        );
    }
    await this.runner.launchRecipe(project, recipe, options, context?.signal);
    return recipe;
  }
  async generate(
    project: Project,
    options: WalkthroughOptions,
    context?: DirectorContext,
  ): Promise<Plan> {
    if (prefersExistingSession(context?.prompt || '')) {
      options = { ...options, captureOpening: false };
      this.report({
        kind: 'runtime',
        message:
          'Your prompt requests the existing signed-in session; skipping app-opening capture and preserving the current screen.',
      });
    }
    const recipe = await this.prepare(project, options, context);
    try {
      this.active =
        recipe.target === 'web'
          ? new BrowserWalkthrough()
          : new NativeWalkthrough(recipe, this.runner.deviceId);
      const opening =
        this.active instanceof NativeWalkthrough && options.captureOpening !== false
          ? await this.active.captureOpening(this.media, this.report, context?.signal)
          : null;
      const observation =
        this.active instanceof BrowserWalkthrough
          ? await this.active.open(
              this.runner.status.url,
              undefined,
              options.captureOpening === false && this.browserResume?.root === project.root
                ? this.browserResume.state
                : undefined,
            )
          : await this.active.observe();
      const directed = context
        ? await directWalkthrough(context, recipe, observation, options)
        : {
            draft: {
              title: `${project.name}: a first look`,
              summary:
                'A recorded first look at the app. Connect an AI agent to plan the full task described in your prompt.',
              intro: 'See the application in action.',
              outro: 'You have opened the app. Connect an agent for a task-specific walkthrough.',
              chapters: [
                {
                  title: 'Open the application',
                  narration:
                    'Start on the app’s opening screen and review the options available to you.',
                  duration: 6,
                  actions: [
                    { type: 'wait', by: 'text', target: '', role: '', value: '', seconds: 1 },
                  ],
                },
              ],
              codeScenes: [],
            } as Walkthrough,
            codeScenes: [],
          };
      const scenes = await this.active.record(
        directed.draft,
        this.media,
        options,
        this.report,
        context?.signal,
      );
      context?.signal?.throwIfAborted();
      if (this.active instanceof BrowserWalkthrough && this.active.resume)
        this.browserResume = { root: project.root, state: this.active.resume };
      return assembleWalkthrough(
        directed.draft,
        opening ? [opening, ...scenes] : scenes,
        directed.codeScenes,
      );
    } finally {
      await this.active?.close();
      this.active = null;
    }
  }
  async recordPrepared(
    recipe: LaunchRecipe,
    draft: Walkthrough,
    options: WalkthroughOptions,
    signal?: AbortSignal,
  ) {
    if (this.runner.status.phase !== 'running')
      throw new Error('Launch the application before recording the walkthrough.');
    try {
      this.active =
        recipe.target === 'web'
          ? new BrowserWalkthrough()
          : new NativeWalkthrough(recipe, this.runner.deviceId);
      if (this.active instanceof BrowserWalkthrough) await this.active.open(this.runner.status.url);
      const opening =
        this.active instanceof NativeWalkthrough && options.captureOpening !== false
          ? await this.active.captureOpening(this.media, this.report, signal)
          : null;
      const scenes = await this.active.record(draft, this.media, options, this.report, signal);
      return assembleWalkthrough(draft, opening ? [opening, ...scenes] : scenes);
    } finally {
      await this.active?.close();
      this.active = null;
    }
  }
  async cancel() {
    await this.active?.close();
    this.active = null;
  }
}
