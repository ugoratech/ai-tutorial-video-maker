import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, chmod, symlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { scanProject, readSource } from '../electron/project';
import {
  discoverLaunch,
  directWalkthrough,
  parseAgentResponse,
  type DirectorContext,
} from '../electron/agent-planner';
import { AgentConnections, runCLI, subscriptionEnvironment } from '../electron/agents';
import { localURL, ProjectRunner } from '../electron/runner';
import { WalkthroughSession } from '../electron/walkthrough-session';
import { MediaStore } from '../electron/media';
import { createServer } from 'node:http';
import {
  codeIsRequested,
  walkthroughSchema,
  prefersExistingSession,
  actionSchema,
} from '../src/shared/walkthrough';
import {
  maestroCommands,
  defaultWalkthroughOptions,
  compactNativeHierarchy,
  nativeSelector,
  NativeWalkthrough,
} from '../electron/walkthrough-recorder';
import { validateCommand } from '../electron/platforms';
import type { Project, Scene } from '../src/shared/types';
import type { LaunchRecipe } from '../src/shared/walkthrough';
const action = {
  type: 'click' as const,
  by: 'role' as const,
  target: 'Create project',
  role: 'button',
  value: '',
  seconds: 0,
};
const draft = {
  title: 'Create your first project',
  summary: 'Complete the actual app workflow.',
  intro: 'Let’s create a project.',
  outro: 'Your project is ready.',
  chapters: [
    {
      title: 'Create a project',
      narration: 'Choose Create project to begin.',
      duration: 6,
      actions: [action],
    },
  ],
  codeScenes: [],
};
test('source reads can reach setup instructions beyond the first 16 KB', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-source-'));
  try {
    await writeFile(
      path.join(root, 'core.ts'),
      '// long source line here\n'.repeat(900) + 'export function issueSession() {}',
    );
    const project = await scanProject(root);
    assert.match((await readSource(project, 'core.ts')).slice(16000), /issueSession/);
    await assert.rejects(readSource(project, '../outside.ts'), /not part/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('director discovers launch separately from live UI interactions, with code off by default', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-director-'));
  const projectRoot = path.join(root, 'project');
  await mkdir(projectRoot);
  const binary = path.join(root, 'codex');
  try {
    await writeFile(
      path.join(projectRoot, 'package.json'),
      JSON.stringify({ scripts: { dev: 'vite' } }),
    );
    const project = await scanProject(projectRoot);
    const recipe = {
      framework: 'web',
      target: 'web',
      reason: 'Uses the documented dev script.',
      url: 'http://127.0.0.1:5173',
      appId: '',
      preparation: [],
      launch: { program: 'npm', args: ['run', 'dev'], cwd: '.' },
      filesRead: ['package.json'],
    };
    await writeFile(
      binary,
      `#!/usr/bin/env node\nconst fs=require('node:fs'),args=process.argv.slice(2);if(args.includes('--version')){console.log('codex-cli test');process.exit(0);}if(args[0]==='login'){console.log('Logged in using ChatGPT');process.exit(0);}let input='';process.stdin.on('data',chunk=>input+=chunk);process.stdin.on('end',()=>{if(args[args.indexOf('--sandbox')+1]!=='read-only')process.exit(3);const output=input.includes('PHASE: DISCOVER_LAUNCH')?${JSON.stringify(recipe)}:${JSON.stringify(draft)};fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(output));});`,
    );
    await chmod(binary, 0o700);
    const context: DirectorContext = {
      provider: 'codex',
      binary,
      project,
      prompt: 'Show how to create a project',
      resources: path.resolve('resources'),
      report: () => {},
    };
    const result = await discoverLaunch(context, defaultWalkthroughOptions, {
      flutter: false,
      maestro: false,
      ios: false,
      android: false,
      devices: [],
    });
    assert.equal(result.launch.program, 'npm');
    const directed = await directWalkthrough(
      context,
      result,
      { accessibility: '- button "Create project"' },
      defaultWalkthroughOptions,
    );
    assert.equal(directed.draft.chapters[0].actions[0].type, 'click');
    assert.equal(directed.codeScenes.length, 0);
    const connections = new AgentConnections(path.join(root, 'preferences'));
    await connections.locate('codex', binary);
    assert.equal((await connections.config()).aiAvailable, true);
    await assert.rejects(
      validateCommand(project, { program: 'node', args: ['-e', 'process.exit()'], cwd: '.' }),
      /name a project file/,
    );
    await assert.rejects(
      validateCommand(project, { program: 'npm', args: ['run', 'dev'], cwd: '..' }),
      /inside the selected project/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('launch discovery accepts bundled guidance and absolute project paths, while rejecting unindexed files', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-launch-provenance-'));
  try {
    const projectRoot = path.join(root, 'project');
    const resources = path.join(root, 'resources');
    const guidance = path.join(resources, 'remotion');
    await mkdir(projectRoot);
    await mkdir(path.join(guidance, 'remotion-create'), { recursive: true });
    await writeFile(path.join(projectRoot, 'package.json'), '{}');
    await writeFile(path.join(projectRoot, '.env'), 'PRIVATE=value');
    const guide = path.join(guidance, 'SKILL.md');
    const reference = path.join(guidance, 'remotion-create/REFERENCE.md');
    const outside = path.join(root, 'outside.md');
    await writeFile(guide, '# Bundled guidance');
    await writeFile(reference, '# Bundled reference');
    await writeFile(outside, '# Unrelated file');
    await symlink(outside, path.join(guidance, 'escape.md'));
    const binary = path.join(root, 'codex');
    const responseFile = path.join(root, 'response.json');
    await writeFile(
      binary,
      `#!/usr/bin/env node
const fs = require('node:fs');
process.stdin.resume();
process.stdin.on('end', () => {
  const args = process.argv.slice(2);
  fs.copyFileSync(${JSON.stringify(responseFile)}, args[args.indexOf('--output-last-message') + 1]);
});
`,
    );
    await chmod(binary, 0o700);
    const context: DirectorContext = {
      provider: 'codex',
      binary,
      project: await scanProject(projectRoot),
      resources,
      prompt: 'Walk through the app',
      report: () => {},
    };
    const recipe = {
      framework: 'web',
      target: 'web',
      reason: 'Use the project script.',
      url: 'http://127.0.0.1:5173',
      appId: '',
      preparation: [],
      launch: { program: 'npm', args: ['run', 'dev'], cwd: '.' },
      filesRead: ['package.json', path.join(projectRoot, 'package.json'), guide, reference],
    };
    const tools = { flutter: false, maestro: false, ios: false, android: false, devices: [] };
    await writeFile(responseFile, JSON.stringify(recipe));
    const result = await discoverLaunch(context, defaultWalkthroughOptions, tools);
    assert.deepEqual(result.filesRead, ['package.json']);
    for (const file of [
      outside,
      '.env',
      path.join(guidance, 'escape.md'),
      path.join(guidance, '../outside.md'),
      path.join(guidance, 'missing.md'),
    ]) {
      await writeFile(responseFile, JSON.stringify({ ...recipe, filesRead: [file] }));
      await assert.rejects(
        discoverLaunch(context, defaultWalkthroughOptions, tools),
        /unindexed file/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('code only appears when explicitly requested and native flow compilation stays declarative', () => {
  assert.equal(codeIsRequested('Teach a user how to sign in'), false);
  assert.equal(codeIsRequested('Show the source code for sign in'), true);
  assert.equal(codeIsRequested('Do not show code, demonstrate sign in'), false);
  assert.equal(codeIsRequested('Create a project', true), true);
  assert.deepEqual(
    maestroCommands([
      { ...action, by: 'testId', target: 'create_button' },
      { ...action, type: 'fill', by: 'label', target: 'Project name', value: 'Demo' },
    ]),
    [
      { tapOn: { id: 'create_button' } },
      { tapOn: { text: '(?s)(?:.*\\R)?Project name(?:\\R.*)?' } },
      'eraseText',
      { inputText: { text: 'Demo', label: 'Enter Project name' } },
    ],
  );
  assert.deepEqual(
    maestroCommands([{ ...action, type: 'assert', by: 'text', target: '+233 (Ghana)' }]),
    [
      {
        extendedWaitUntil: {
          visible: { text: '(?s)(?:.*\\R)?\\+233 \\(Ghana\\)(?:\\R.*)?' },
          timeout: 30000,
        },
      },
    ],
  );
  assert.throws(
    () => maestroCommands([{ ...action, type: 'goto', value: '/settings' }]),
    /does not support/,
  );
});
test('Gemini envelopes parse a user journey without an API integration', () => {
  const result = parseAgentResponse(
    'gemini',
    JSON.stringify({ response: '```json\n' + JSON.stringify(draft) + '\n```' }),
    undefined,
    walkthroughSchema,
  );
  assert.equal(result.chapters.length, 1);
  assert.throws(
    () => parseAgentResponse('gemini', JSON.stringify({ error: {} }), undefined, walkthroughSchema),
    /sign-in/,
  );
});
test('agent processes omit API credentials and cancellation stops the process', async () => {
  for (const name of ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'])
    assert.equal(subscriptionEnvironment()[name], undefined);
  const controller = new AbortController();
  const execution = runCLI(process.execPath, ['-e', 'setTimeout(()=>{},20000)'], {
    timeout: 25000,
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(execution, /cancelled/);
});
test('recording navigation rejects remote origins and credentials', () => {
  assert.equal(localURL('http://127.0.0.1:5173/dashboard').pathname, '/dashboard');
  for (const input of [
    'https://example.com',
    'file:///etc/passwd',
    'http://localhost.evil.test',
    'http://user:pass@localhost:3000',
  ])
    assert.throws(() => localURL(input));
});

test('native CLI failures report the failed command instead of Java warnings and redact inputs', async () => {
  await assert.rejects(
    runCLI(
      process.execPath,
      [
        '-e',
        `
    console.log('FAILED: Assertion is false: "+233" is visible. fixture-secret');
    console.error('WARNING: Final field parent in class maestro.cli.command.TestCommand has been mutated reflectively');
    console.error('WARNING: Use --enable-final-field-mutation=ALL-UNNAMED to avoid a warning');
    process.exitCode = 1;
  `,
      ],
      { label: 'Maestro walkthrough', sensitiveValues: ['fixture-secret'] },
    ),
    (error: Error) => {
      assert.match(error.message, /Maestro walkthrough stopped/);
      assert.match(error.message, /Assertion is false/);
      assert.ok(!error.message.includes('WARNING'));
      assert.ok(!error.message.includes('fixture-secret'));
      return true;
    },
  );
});

test('walkthrough preparation reuses the already-running project without restarting it', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-reuse-project-'));
  const runner = new ProjectRunner();
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = (probe.address() as import('node:net').AddressInfo).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  try {
    await writeFile(path.join(root, 'package.json'), '{}');
    await writeFile(
      path.join(root, 'server.cjs'),
      `require('node:http').createServer((req,res)=>res.end(String(process.pid))).listen(Number(process.env.PORT),'127.0.0.1');`,
    );
    const project = await scanProject(root);
    const recipe = {
      framework: 'web' as const,
      target: 'web' as const,
      reason: 'Run the fixture.',
      url: 'http://127.0.0.1:' + port,
      appId: '',
      preparation: [],
      filesRead: ['server.cjs'],
      launch: { program: 'node' as const, args: ['server.cjs'], cwd: '.' },
    };
    await runner.launchRecipe(project, recipe, defaultWalkthroughOptions);
    const before = await (await fetch(recipe.url)).text();
    const session = new WalkthroughSession(
      runner,
      new MediaStore(path.join(root, 'media')),
      () => {},
    );
    assert.deepEqual(await session.prepare(project, defaultWalkthroughOptions), recipe);
    assert.equal(await (await fetch(recipe.url)).text(), before);
    assert.equal(runner.status.phase, 'running');
  } finally {
    runner.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('native snapshots keep merged input hints and duplicate submit controls beyond the old truncation limit', () => {
  const node = (text: string, bounds = '[16,300][386,360]') => ({
    attributes: { accessibilityText: text, bounds, enabled: 'true' },
  });
  const raw = JSON.stringify({
    children: [
      node('Sign In'),
      ...Array.from({ length: 1500 }, () => node('')),
      node('Phone Number\n200 000 000'),
      node('Password'),
      node('Sign In', '[16,707][386,761]'),
    ],
  });
  assert.ok(raw.length > 24000);
  const compact = JSON.parse(compactNativeHierarchy(raw));
  assert.equal(compact.nodes.length, 4);
  assert.equal(compact.nodes[1].text, 'Phone Number\n200 000 000');
  assert.equal(compact.nodes.at(-1).text, 'Sign In');
  assert.equal(compact.nodes.at(-1).index, 1);
  assert.deepEqual(nativeSelector({ ...action, target: 'Sign In', index: 1 }), {
    text: '(?s)(?:.*\\R)?Sign In(?:\\R.*)?',
    index: 1,
  });
});

test('native planning corrects a duplicate heading/button selector before interacting with the app', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-native-binding-'));
  try {
    const binary = path.join(root, 'codex');
    const initial = {
      ...draft,
      chapters: [
        {
          ...draft.chapters[0],
          actions: [{ ...action, by: 'text', target: 'Sign In', index: null }],
        },
      ],
    };
    const fixed = {
      ...initial,
      chapters: [
        { ...initial.chapters[0], actions: [{ ...initial.chapters[0].actions[0], index: 1 }] },
      ],
    };
    await writeFile(
      binary,
      `#!/usr/bin/env node
const fs=require('node:fs'); let input=''; process.stdin.on('data',data=>input+=data);process.stdin.on('end',()=>{
const args=process.argv.slice(2); const schema=JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema')+1],'utf8'));
if(!schema.properties.chapters.items.properties.actions.items.required.includes('index') || JSON.stringify(schema).includes('"default":')) process.exit(7);
fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(input.includes('PHASE: RESOLVE_NATIVE_SELECTORS')?${JSON.stringify(fixed)}:${JSON.stringify(initial)}));});
`,
    );
    await chmod(binary, 0o700);
    const context: DirectorContext = {
      provider: 'codex',
      binary,
      project: { name: 'Native app', root, files: [], truncated: false },
      prompt: 'Show how to sign in',
      resources: path.resolve('resources'),
      report: () => {},
    };
    const recipe = {
      framework: 'flutter' as const,
      target: 'ios' as const,
      appId: 'test.native.app',
      url: '',
      reason: 'Use the running app',
      filesRead: [],
      preparation: [],
      launch: { program: 'flutter' as const, args: ['run'], cwd: '.' },
    };
    const result = await directWalkthrough(
      context,
      recipe,
      {
        hierarchy: JSON.stringify({
          nodes: [
            { text: 'Sign In', id: '', bounds: '[16,100][100,130]', index: 0 },
            { text: 'Sign In', id: '', bounds: '[16,700][386,760]', index: 1 },
          ],
        }),
      },
      defaultWalkthroughOptions,
    );
    assert.equal(result.draft.chapters[0].actions[0].index, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('native generation captures launch before inspection, includes the clip, and honors continuing the current session', async (t) => {
  const recipe: LaunchRecipe = {
    framework: 'flutter',
    target: 'ios',
    appId: 'studio.tutorial.fixture',
    url: '',
    reason: 'Fixture app',
    preparation: [],
    filesRead: [],
    launch: { program: 'flutter', args: ['run'], cwd: '.' },
  };
  const project: Project = { name: 'Fixture', root: '/fixture', files: [], truncated: false };
  const runner = new ProjectRunner();
  t.mock.method(runner, 'runningRecipe', () => recipe);
  const session = new WalkthroughSession(runner, new MediaStore('/unused'), () => {});
  const events: string[] = [];
  const scene = (id: string): Scene => ({
    id,
    kind: 'demo',
    title: id,
    narration: 'Recorded app footage.',
    file: '',
    code: '',
    duration: 4,
    video: { assetId: '00000000-0000-4000-8000-000000000001', start: 0, duration: 4 },
  });
  const opening = t.mock.method(NativeWalkthrough.prototype, 'captureOpening', async () => {
    events.push('opening');
    return scene('native-opening');
  });
  t.mock.method(NativeWalkthrough.prototype, 'observe', async () => {
    events.push('observe');
    return { platform: 'ios', appId: recipe.appId, hierarchy: JSON.stringify({ nodes: [] }) };
  });
  t.mock.method(NativeWalkthrough.prototype, 'record', async () => {
    events.push('chapters');
    return [scene('native-0')];
  });
  const plan = await session.generate(project, defaultWalkthroughOptions);
  assert.deepEqual(events, ['opening', 'observe', 'chapters']);
  assert.deepEqual(
    plan.scenes.map((s) => s.id),
    ['walk-intro', 'native-opening', 'native-0', 'walk-outro'],
  );

  events.length = 0;
  const continued = await session.generate(project, {
    ...defaultWalkthroughOptions,
    captureOpening: false,
  });
  assert.deepEqual(events, ['observe', 'chapters']);
  assert.ok(!continued.scenes.some((s) => s.id === 'native-opening'));

  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-current-session-'));
  try {
    const binary = path.join(root, 'codex');
    await writeFile(
      binary,
      `#!/usr/bin/env node
const fs=require('node:fs');process.stdin.resume();process.stdin.on('end',()=>{const args=process.argv.slice(2);fs.writeFileSync(args[args.indexOf('--output-last-message')+1],${JSON.stringify(JSON.stringify(draft))});});`,
    );
    await chmod(binary, 0o700);
    events.length = 0;
    const currentSession = await session.generate({ ...project, root }, defaultWalkthroughOptions, {
      provider: 'codex',
      binary,
      project: { ...project, root },
      prompt: 'The app is already logged in, in the simulator. Open Tracking Request.',
      resources: path.resolve('resources'),
      report: () => {},
    });
    assert.deepEqual(
      events,
      ['observe', 'chapters'],
      'Explicit current-session instructions must override the enabled opening setting.',
    );
    assert.ok(!currentSession.scenes.some((s) => s.id === 'native-opening'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }

  events.length = 0;
  opening.mock.mockImplementation(async () => {
    throw new Error('Recording unavailable');
  });
  await assert.rejects(
    session.generate(project, defaultWalkthroughOptions),
    /Recording unavailable/,
  );
  assert.deepEqual(
    events,
    [],
    'A failed opening must stop before inspection and further interactions.',
  );
});

test('native taps anchor to the active part of a merged row and scrolling seeks the destination', () => {
  const click = {
    ...action,
    by: 'text' as const,
    target: 'Quick actions for your common tasks.\nView all',
    tapPoint: '90%,50%',
  };
  const commands = maestroCommands([
    click,
    { ...action, type: 'assert', by: 'text', target: 'All actions' },
    { ...action, type: 'scroll', by: 'text', target: 'Tracking Request', value: '500' },
  ]);
  assert.equal(commands[0].tapOn.point, '90%,50%');
  assert.match(commands[0].tapOn.text, /Quick actions/);
  assert.equal(commands[1].extendedWaitUntil.visible.point, undefined);
  assert.equal(commands[2].scrollUntilVisible.direction, 'DOWN');
  assert.equal(commands[2].scrollUntilVisible.timeout, 30000);
  assert.match(commands[2].scrollUntilVisible.element.text, /Tracking Request/);
  assert.throws(() => actionSchema.parse({ ...click, tapPoint: '150%,50%' }));
  assert.throws(() => actionSchema.parse({ ...click, tapPoint: 'execute()' }));
  assert.equal(
    prefersExistingSession(
      'The app is already logged in, in the simulator so go through the process.',
    ),
    true,
  );
  assert.equal(prefersExistingSession('Continue from the current screen.'), true);
  assert.equal(prefersExistingSession('Show how to open the app and sign in.'), false);
});

test('native planning corrects an indexed merged View all row that would otherwise tap non-interactive text', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-merged-row-'));
  try {
    const binary = path.join(root, 'codex');
    const initial = {
      ...draft,
      chapters: [
        {
          ...draft.chapters[0],
          actions: [{ ...action, by: 'text', target: 'View all', index: 0 }],
        },
      ],
    };
    const fixed = {
      ...draft,
      chapters: [
        {
          ...draft.chapters[0],
          actions: [
            {
              ...action,
              by: 'text',
              target: 'Quick actions for your common tasks.\nView all',
              index: null,
              tapPoint: '90%,50%',
            },
          ],
        },
      ],
    };
    await writeFile(
      binary,
      `#!/usr/bin/env node
const fs=require('node:fs');let input='';process.stdin.on('data',data=>input+=data);process.stdin.on('end',()=>{const args=process.argv.slice(2);fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(input.includes('PHASE: RESOLVE_NATIVE_SELECTORS')?${JSON.stringify(fixed)}:${JSON.stringify(initial)}));});`,
    );
    await chmod(binary, 0o700);
    const recipe: LaunchRecipe = {
      framework: 'flutter',
      target: 'ios',
      appId: 'test.native.app',
      url: '',
      reason: 'Use current screen',
      filesRead: [],
      preparation: [],
      launch: { program: 'flutter', args: ['run'], cwd: '.' },
    };
    const result = await directWalkthrough(
      {
        provider: 'codex',
        binary,
        project: { name: 'Native app', root, files: [], truncated: false },
        prompt: 'Open the tracking request form',
        resources: path.resolve('resources'),
        report: () => {},
      },
      recipe,
      {
        hierarchy: JSON.stringify({
          nodes: [
            {
              text: 'Quick actions for your common tasks.\nView all',
              id: '',
              bounds: '[16,442][386,460]',
              index: 0,
            },
            { text: 'Recent Activity\nView all', id: '', bounds: '[16,618][386,640]', index: 0 },
          ],
        }),
      },
      defaultWalkthroughOptions,
    );
    assert.equal(result.draft.chapters[0].actions[0].tapPoint, '90%,50%');
    assert.equal(result.draft.chapters[0].actions[0].target, fixed.chapters[0].actions[0].target);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
