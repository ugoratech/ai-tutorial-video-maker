import { spawn } from 'node:child_process';
import { access, readFile, writeFile, mkdir, stat, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { AIConfig, AgentConnection, AgentProvider, ResearchEvent } from '../src/shared/types';
export const providerName = (provider: AgentProvider) =>
  provider === 'codex' ? 'Codex' : 'Gemini CLI';
export function subscriptionEnvironment() {
  const env = { ...process.env };
  for (const key of [
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'AI_GATEWAY_API_KEY',
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GOOGLE_GENAI_USE_VERTEXAI',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'CODEX_API_KEY',
    'ELECTRON_RUN_AS_NODE',
  ])
    delete env[key];
  env.MAESTRO_CLI_NO_ANALYTICS = '1';
  env.MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED = 'true';
  return env;
}
export async function executable(name: string, override?: string) {
  const candidates = override
    ? [override]
    : [
        ...(process.env.PATH || '')
          .split(path.delimiter)
          .map((dir) => path.join(dir, process.platform === 'win32' ? name + '.cmd' : name)),
        ...['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin')].map(
          (dir) => path.join(dir, name),
        ),
      ];
  if (name === 'codex' && !override) {
    try {
      const extensions = path.join(os.homedir(), '.vscode/extensions');
      for (const folder of (await readdir(extensions))
        .filter((name) => name.startsWith('openai.chatgpt-'))
        .sort()
        .reverse())
        candidates.push(
          path.join(
            extensions,
            folder,
            'bin',
            process.platform === 'darwin'
              ? process.arch === 'arm64'
                ? 'macos-aarch64'
                : 'macos-x86_64'
              : 'linux-x86_64',
            'codex',
          ),
        );
    } catch {}
  }
  for (const candidate of candidates) {
    if (!path.isAbsolute(candidate)) continue;
    try {
      await access(candidate, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {}
  }
  return null;
}
export function runCLI(
  binary: string,
  args: string[],
  options: {
    cwd?: string;
    input?: string;
    timeout?: number;
    signal?: AbortSignal;
    onEvent?: (event: any) => void;
    onOutput?: (text: string) => void;
    label?: string;
    sensitiveValues?: string[];
  } = {},
) {
  const label = options.label || path.basename(binary);
  const sanitize = (text: string) => {
    let clean = text
      .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\bsk-[\w-]+/g, '[redacted]');
    for (const secret of [...(options.sensitiveValues || [])]
      .filter(Boolean)
      .sort((a, b) => b.length - a.length))
      clean = clean.split(secret).join('[redacted]');
    return clean;
  };
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd: options.cwd,
      env: {
        ...subscriptionEnvironment(),
        PATH: path.dirname(binary) + path.delimiter + (process.env.PATH || ''),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      shell: process.platform === 'win32' && binary.endsWith('.cmd'),
    });
    let stdout = '',
      stderr = '',
      pending = '',
      ended = false;
    const stop = () => {
      try {
        if (process.platform === 'win32') child.kill();
        else if (child.pid) process.kill(-child.pid, 'SIGTERM');
      } catch {}
    };
    const finish = (error?: Error) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
      error ? reject(error) : resolve({ stdout, stderr });
    };
    const abort = () => {
      stop();
      finish(new Error(`${label} cancelled.`));
    };
    const timer = setTimeout(() => {
      stop();
      finish(
        new Error(
          `${label} exceeded its time limit. Check the application or tool output, then retry.`,
        ),
      );
    }, options.timeout || 10000);
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) abort();
    child.stdout?.on('data', (data) => {
      stdout += String(data);
      options.onOutput?.(sanitize(String(data)));
      if (stdout.length > 5000000) {
        stop();
        finish(new Error(`${label} output exceeded the size limit.`));
        return;
      }
      pending += String(data);
      const lines = pending.split('\n');
      pending = lines.pop() || '';
      for (const line of lines) {
        try {
          options.onEvent?.(JSON.parse(line));
        } catch {}
      }
    });
    child.stderr?.on('data', (data) => (stderr = (stderr + String(data)).slice(-16000)));
    child.on('error', () =>
      finish(new Error(`Could not launch ${path.basename(binary)}. Check the CLI installation.`)),
    );
    child.on('close', (code) => {
      if (code === 0) {
        finish();
        return;
      }
      const lines = sanitize(stdout + '\n' + stderr)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !/^WARNING:|^Picked up (?:JAVA|JDK_JAVA)_OPTIONS:/.test(line));
      const failures = lines.filter((line) =>
        /failed|error|exception|assertion|not found|unable|invalid|timed out/i.test(line),
      );
      const detail = (failures.length ? failures : lines).slice(-8).join(' ').slice(-1600);
      finish(
        new Error(
          `${label} stopped (exit ${code ?? 'signal'}). ${detail || 'No failure details were returned.'}`,
        ),
      );
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(options.input || '');
  });
}
export class AgentConnections {
  private provider: AgentProvider = 'codex';
  private paths: Partial<Record<AgentProvider, string>> = {};
  constructor(private directory: string) {}
  async init() {
    try {
      const value = JSON.parse(
        await readFile(path.join(this.directory, 'agent-connections.json'), 'utf8'),
      );
      if (['codex', 'gemini'].includes(value.provider)) this.provider = value.provider;
      if (value.paths && typeof value.paths === 'object')
        for (const id of ['codex', 'gemini'] as const) {
          if (typeof value.paths[id] === 'string' && path.isAbsolute(value.paths[id]))
            this.paths[id] = value.paths[id];
        }
    } catch {}
  }
  private async persist() {
    await mkdir(this.directory, { recursive: true });
    await writeFile(
      path.join(this.directory, 'agent-connections.json'),
      JSON.stringify({ provider: this.provider, paths: this.paths }, null, 2),
    );
  }
  async binary(provider: AgentProvider) {
    return executable(
      provider,
      this.paths[provider] ||
        process.env[provider === 'codex' ? 'CODEX_CLI_PATH' : 'GEMINI_CLI_PATH'],
    );
  }
  async select(provider: AgentProvider) {
    this.provider = provider;
    await this.persist();
    return this.config();
  }
  async locate(provider: AgentProvider, file: string) {
    if (!(await executable(provider, file))) throw new Error('Choose an executable CLI file.');
    this.paths[provider] = file;
    await this.persist();
    return this.config();
  }
  async connection(provider: AgentProvider): Promise<AgentConnection> {
    const name = providerName(provider);
    const binary = await this.binary(provider);
    if (!binary)
      return {
        id: provider,
        name,
        installed: false,
        ready: false,
        status: 'missing',
        version: '',
        detail: `Install ${name} to use your existing account.`,
      };
    let version = '';
    try {
      version = (await runCLI(binary, ['--version'])).stdout.trim().slice(0, 100);
    } catch {
      return {
        id: provider,
        name,
        installed: true,
        ready: false,
        status: 'sign-in',
        version: '',
        detail:
          'The executable could not start. Check its installation or choose another executable.',
      };
    }
    if (provider === 'codex') {
      try {
        const result = await runCLI(binary, ['login', 'status']);
        if (/logged in using chatgpt/i.test(result.stdout + result.stderr))
          return {
            id: provider,
            name,
            installed: true,
            ready: true,
            status: 'connected',
            version,
            detail: 'Signed in with ChatGPT. Uses your Codex plan and limits.',
          };
      } catch {}
      return {
        id: provider,
        name,
        installed: true,
        ready: false,
        status: 'sign-in',
        version,
        detail: 'Sign in with ChatGPT in Codex to use your subscription.',
      };
    }
    // Check only non-secret preferences and cache presence. Never read an OAuth token.
    let oauth = false;
    let selectedType = '';
    try {
      const settings = JSON.parse(
        await readFile(path.join(os.homedir(), '.gemini/settings.json'), 'utf8'),
      );
      selectedType = settings.security?.auth?.selectedType || '';
      oauth = selectedType === 'oauth-personal';
    } catch {}
    try {
      await access(path.join(os.homedir(), '.gemini/oauth_creds.json'));
      if (!selectedType || selectedType === 'oauth-personal') oauth = true;
    } catch {}
    return {
      id: provider,
      name,
      installed: true,
      ready: oauth,
      status: oauth ? 'session-found' : 'sign-in',
      version,
      detail: oauth
        ? 'Google sign-in cache found. Gemini verifies access when generation starts.'
        : 'Sign in with the Google account linked to your AI Pro/Ultra plan.',
    };
  }
  async config(): Promise<AIConfig> {
    const connections = await Promise.all(
      (['codex', 'gemini'] as const).map((id) => this.connection(id)),
    );
    return {
      provider: this.provider,
      model: providerName(this.provider),
      aiAvailable: !!connections.find((c) => c.id === this.provider)?.ready,
      connections,
    };
  }
  async setupCommand(provider: AgentProvider) {
    const binary = await this.binary(provider);
    const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
    return binary
      ? `${quote(binary)}${provider === 'codex' ? ' login' : ''}`
      : `npm install -g ${provider === 'codex' ? '@openai/codex' : '@google/gemini-cli'} && ${provider}${provider === 'codex' ? ' login' : ''}`;
  }
}
export function agentEvent(provider: AgentProvider, event: any): ResearchEvent | null {
  if (event.type === 'tool_use')
    return {
      kind: 'read',
      message: `${providerName(provider)} is reviewing source evidence (${String(event.tool_name || event.name || 'project files').slice(0, 60)}).`,
    };
  if (event.type === 'item.started' && event.item?.type === 'command_execution')
    return { kind: 'read', message: 'Codex is searching and studying the project.' };
  return null;
}
