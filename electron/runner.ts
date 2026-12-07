import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import type { Project, RunnerStatus, RunOptions } from '../src/shared/types';
import type { LaunchRecipe, WalkthroughOptions } from '../src/shared/walkthrough';
import {
  validateCommand,
  bootDevice,
  tool,
  launchInstalledApp,
  toolchain,
  nativeAppIsRunning,
} from './platforms';
import { runCLI, subscriptionEnvironment } from './agents';
import { projectScripts } from './project';
export function localURL(input: string) {
  const url = new URL(input);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw new Error('Use a local http://localhost or http://127.0.0.1 URL.');
  return url;
}
export async function reachable(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1200), redirect: 'manual' });
    return response.status >= 200 && response.status < 400;
  } catch {
    return false;
  }
}
export class ProjectRunner {
  private child: ChildProcess | null = null;
  private root = '';
  private launching = false;
  recipe: LaunchRecipe | null = null;
  deviceId = '';
  private extraChildren: ChildProcess[] = [];
  status: RunnerStatus = {
    phase: 'stopped',
    url: 'http://127.0.0.1:5173',
    logs: '',
    message: 'Project is stopped.',
  };
  constructor(private report: (status: RunnerStatus) => void = () => {}) {}
  private update(change: Partial<RunnerStatus>) {
    this.status = { ...this.status, ...change };
    this.report(this.status);
  }
  async start(project: Project, options: RunOptions) {
    if (this.launching) throw new Error('A project launch is already in progress.');
    this.launching = true;
    try {
      return await this.launch(project, options);
    } finally {
      this.launching = false;
    }
  }
  private async launch(project: Project, options: RunOptions) {
    const url = localURL(options.url);
    const scripts = await projectScripts(project);
    if (!scripts.some((s) => s.name === options.script))
      throw new Error('Choose a script defined in the selected project’s package.json.');
    if (this.child) {
      if (this.root === project.root && this.status.phase === 'running') return this.status;
      throw new Error('Stop the current project before starting another.');
    }
    if (await reachable(url.href))
      throw new Error(
        'That URL already responds. Choose a free project port or stop the existing server.',
      );
    const env = { ...process.env, PORT: url.port || '5173', HOST: '127.0.0.1', BROWSER: 'none' };
    delete (env as NodeJS.ProcessEnv).OPENAI_API_KEY;
    delete (env as NodeJS.ProcessEnv).AI_GATEWAY_API_KEY;
    delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
    this.root = project.root;
    this.update({
      phase: 'starting',
      url: url.href,
      logs: '',
      message: `Starting npm run ${options.script}…`,
    });
    // Script names are selected from the manifest, never generated shell commands.
    const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', options.script], {
      cwd: project.root,
      env,
      detached: process.platform !== 'win32',
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    const log = (data: Buffer) => {
      if (this.child !== child) return;
      let text = String(data).replace(/\x1b\[[0-9;]*m/g, '');
      // Do not retain obvious token values printed by a target project.
      text = text.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]');
      let nextUrl = this.status.url;
      for (const match of text.matchAll(
        /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+[^\s]*/g,
      )) {
        try {
          nextUrl = localURL(match[0]).href;
          break;
        } catch {}
      }
      this.update({ logs: (this.status.logs + text).slice(-14000), url: nextUrl });
    };
    child.stdout?.on('data', log);
    child.stderr?.on('data', log);
    child.on('error', () => {
      if (this.child === child) {
        this.child = null;
        this.update({
          phase: 'error',
          message: 'Could not start npm. Install Node.js and the project dependencies, then retry.',
        });
      }
    });
    child.on('exit', (code) => {
      if (this.child === child) {
        this.child = null;
        this.update({
          phase: 'error',
          message: `Project stopped (exit ${code ?? 'signal'}). Check the launch log.`,
        });
      }
    });
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      if (this.child !== child) throw new Error(this.status.message);
      const ready = await reachable(this.status.url);
      if (this.child !== child) throw new Error(this.status.message);
      if (ready) {
        this.update({ phase: 'running', message: 'Local project is ready for capture.' });
        return this.status;
      }
      await delay(500);
    }
    this.stop();
    this.update({
      phase: 'error',
      message:
        'The project did not become ready within 45 seconds. Check its log, dependencies, and URL.',
    });
    throw new Error(this.status.message);
  }
  runningRecipe(project: Project, options: WalkthroughOptions) {
    if (this.status.phase !== 'running' || this.root !== project.root || !this.recipe) return null;
    if (options.target !== 'auto' && options.target !== this.recipe.target) return null;
    if (options.deviceId && options.deviceId !== this.deviceId) return null;
    return this.recipe;
  }
  async attachRecipe(project: Project, recipe: LaunchRecipe, options: WalkthroughOptions) {
    if (this.launching) throw new Error('A project launch is in progress.');
    if (recipe.target === 'web') return false;
    const devices = (await toolchain()).devices.filter(
      (device) =>
        device.booted &&
        device.platform === recipe.target &&
        (!options.deviceId || device.id === options.deviceId),
    );
    for (const device of devices) {
      if (!(await nativeAppIsRunning(recipe.target, device.id, recipe.appId))) continue;
      this.stop();
      this.root = project.root;
      this.recipe = recipe;
      this.deviceId = device.id;
      this.update({
        phase: 'running',
        url: '',
        logs: '',
        message: 'Using the existing simulator app without rebuilding or restarting it.',
      });
      return true;
    }
    return false;
  }
  async launchRecipe(
    project: Project,
    recipe: LaunchRecipe,
    options: WalkthroughOptions,
    signal?: AbortSignal,
  ) {
    if (this.launching) throw new Error('A project launch is in progress.');
    this.stop();
    this.launching = true;
    this.recipe = recipe;
    try {
      this.update({
        phase: 'starting',
        logs: '',
        url: recipe.url,
        message: `Preparing ${recipe.framework} ${recipe.target} walkthrough…`,
      });
      if (recipe.target !== 'web') {
        const device = await bootDevice(recipe, options.deviceId);
        this.deviceId = device.id;
      }
      const resolveArgs = (args: string[]) =>
        args.map((arg) => arg.replaceAll('{{DEVICE_ID}}', this.deviceId));
      for (const command of options.installDependencies ? recipe.preparation : []) {
        signal?.throwIfAborted();
        const cwd = await validateCommand(project, command);
        const binary = await tool(command.program);
        if (!binary)
          throw new Error(`${command.program} is not installed or is missing from PATH.`);
        this.update({
          logs: this.status.logs + `$ ${command.program} ${command.args.join(' ')}\n`,
          message: 'Preparing project dependencies…',
        });
        const result = await runCLI(binary, resolveArgs(command.args), {
          cwd,
          timeout: 600000,
          signal,
        });
        this.update({ logs: (this.status.logs + result.stdout + result.stderr).slice(-14000) });
      }
      signal?.throwIfAborted();
      const command = recipe.launch,
        cwd = await validateCommand(project, command);
      const binary = await tool(command.program);
      if (!binary) throw new Error(`${command.program} was not found.`);
      if (recipe.target === 'web' && (await reachable(recipe.url)))
        throw new Error(
          'The planned local URL is already in use. Stop that server or adjust its port.',
        );
      this.update({
        message: 'Starting the application…',
        logs: this.status.logs + `$ ${command.program} ${resolveArgs(command.args).join(' ')}\n`,
      });
      const env = {
        ...subscriptionEnvironment(),
        PORT: recipe.target === 'web' ? new URL(recipe.url).port || '3000' : '8081',
        HOST: '127.0.0.1',
        BROWSER: 'none',
        PATH: path.dirname(binary) + path.delimiter + (process.env.PATH || ''),
      };
      const child = spawn(binary, resolveArgs(command.args), {
        cwd,
        env,
        detached: process.platform !== 'win32',
        shell: process.platform === 'win32' && binary.endsWith('.cmd'),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.child = child;
      this.root = project.root;
      let exited = false;
      let exitCode: number | null = null;
      const log = (data: Buffer) => {
        const text = String(data)
          .replace(/\x1b\[[0-9;]*m/g, '')
          .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]');
        let url = this.status.url;
        if (recipe.target === 'web')
          for (const match of text.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1):\d+[^\s]*/g)) {
            try {
              url = localURL(match[0]).href;
              break;
            } catch {}
          }
        this.update({ logs: (this.status.logs + text).slice(-14000), url });
      };
      child.stdout?.on('data', log);
      child.stderr?.on('data', log);
      child.on('error', () => {
        exited = true;
        exitCode = -1;
      });
      child.on('exit', (code) => {
        exited = true;
        exitCode = code;
        if (recipe.target === 'web' && this.child === child && this.status.phase === 'running') {
          this.child = null;
          this.update({
            phase: 'error',
            message: `The local app stopped (exit ${code ?? 'signal'}). Check the run terminal.`,
          });
        }
      });
      const abort = () => this.stop();
      signal?.addEventListener('abort', abort, { once: true });
      try {
        const deadline = Date.now() + (recipe.target === 'web' ? 90000 : 600000);
        while (Date.now() < deadline) {
          signal?.throwIfAborted();
          if (exited && (exitCode !== 0 || recipe.target === 'web'))
            throw new Error(`Launch failed (exit ${exitCode}). See the run terminal.`);
          if (recipe.target === 'web') {
            if (await reachable(this.status.url)) {
              this.update({
                phase: 'running',
                message: 'App is running. Ready to rehearse and record the walkthrough.',
              });
              return this.status;
            }
          } else {
            try {
              if (
                !exited &&
                !/(app\.started|Syncing files to device|Dart VM Service|successfully launched|Launch Succeeded|Starting: Intent)/i.test(
                  this.status.logs,
                )
              )
                throw new Error('Build is still running');
              await launchInstalledApp(recipe.target, this.deviceId, recipe.appId);
              this.update({
                phase: 'running',
                message: `App opened on ${recipe.target} simulator. Ready for the walkthrough.`,
              });
              return this.status;
            } catch {}
          }
          await delay(1500);
        }
        throw new Error(
          'The application did not become ready. Check the run terminal for build or configuration errors.',
        );
      } finally {
        signal?.removeEventListener('abort', abort);
      }
    } catch (error) {
      this.stop();
      this.update({
        phase: 'error',
        message: error instanceof Error ? error.message : 'Project launch failed.',
      });
      throw error;
    } finally {
      this.launching = false;
    }
  }
  stop() {
    const child = this.child;
    this.child = null;
    if (child?.pid) {
      try {
        if (process.platform === 'win32')
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']);
        else process.kill(-child.pid, 'SIGTERM');
      } catch {}
      if (process.platform !== 'win32') {
        const pid = child.pid;
        setTimeout(() => {
          try {
            process.kill(-pid, 'SIGKILL');
          } catch {}
        }, 2000).unref();
      }
    }
    this.update({ phase: 'stopped', message: 'Project stopped.' });
  }
}
