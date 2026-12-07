import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { toolchain, tool } from '../electron/platforms';
import { runCLI } from '../electron/agents';
import { scanProject } from '../electron/project';
import { WalkthroughSession } from '../electron/walkthrough-session';
import { ProjectRunner } from '../electron/runner';
import { MediaStore } from '../electron/media';
import { NativeWalkthrough, defaultWalkthroughOptions } from '../electron/walkthrough-recorder';
import type { LaunchRecipe, Walkthrough } from '../src/shared/walkthrough';
const capabilities = await toolchain();
if (!capabilities.ios || !capabilities.flutter || !capabilities.maestro)
  throw new Error('Native smoke test needs macOS, Xcode/iOS runtime, Flutter, Java and Maestro.');
if ((capabilities.freeDiskGB || 0) < 3)
  throw new Error(
    'Native smoke test needs at least 3 GB free for a disposable simulator and Flutter build.',
  );
const root = await mkdtemp(path.join(os.tmpdir(), 'tutorial-native-smoke-'));
let previousMessage = '';
const runner = new ProjectRunner((status) => {
  if (status.message !== previousMessage) console.log(status.message);
  previousMessage = status.message;
});
const media = new MediaStore(path.join(root, 'media'));
let deviceId = '';
try {
  const flutter = (await tool('flutter'))!,
    xcrun = (await tool('xcrun'))!;
  await runCLI(
    flutter,
    [
      'create',
      '--platforms=ios',
      '--org',
      'studio.tutorial',
      '--project-name',
      'walkthrough_smoke',
      path.join(root, 'app'),
    ],
    { timeout: 180000 },
  );
  await writeFile(
    path.join(root, 'app/lib/main.dart'),
    `
import 'package:flutter/material.dart';
void main() => runApp(const MaterialApp(home: LoginDemo()));
class LoginDemo extends StatefulWidget { const LoginDemo({super.key}); @override State<LoginDemo> createState()=>_LoginDemoState(); }
class _LoginDemoState extends State<LoginDemo> {
 final session = DateTime.now().microsecondsSinceEpoch;
 final phone = TextEditingController(), password = TextEditingController();
 bool signedIn = false;
 int onboarding = 0;
 @override Widget build(BuildContext context) => Scaffold(
  appBar: AppBar(title: Text(signedIn ? 'Dashboard' : 'Sign in')),
  body: Padding(padding: const EdgeInsets.all(24), child: Column(children: [
   Text('Session $session'),
   if (onboarding < 2) ...[
    Text(onboarding == 0 ? 'Welcome to Tutorial Studio' : 'Your workspace, all in one place'),
    ElevatedButton(onPressed: () => setState(()=>onboarding++), child: Text(onboarding == 0 ? 'Continue' : 'Get started')),
   ] else if (!signedIn) ...[
    const Text('+233'),
    TextField(controller: phone, decoration: const InputDecoration(labelText: 'Phone number')),
    TextField(controller: password, obscureText: true, decoration: const InputDecoration(labelText: 'Password')),
    ElevatedButton(onPressed: () { if(phone.text == '0123456789' && password.text == 'fixture-password') setState(()=>signedIn=true); }, child: const Text('Sign in now')),
   ] else const Text('Welcome to your workspace'),
  ])),
 );
}
`,
  );
  const runtimes = JSON.parse(
    (await runCLI(xcrun, ['simctl', 'list', 'runtimes', '-j'])).stdout,
  ).runtimes;
  const runtime = runtimes.find(
    (item: any) => item.isAvailable && item.identifier.includes('.iOS-'),
  );
  const types = JSON.parse(
    (await runCLI(xcrun, ['simctl', 'list', 'devicetypes', '-j'])).stdout,
  ).devicetypes;
  const deviceType = types.find((item: any) => item.name.startsWith('iPhone'));
  if (!runtime || !deviceType)
    throw new Error('An available iOS runtime and iPhone simulator type are required.');
  deviceId = (
    await runCLI(xcrun, [
      'simctl',
      'create',
      'Tutorial Studio Smoke',
      deviceType.identifier,
      runtime.identifier,
    ])
  ).stdout.trim();
  const project = await scanProject(path.join(root, 'app'));
  const xcode = await readFile(path.join(root, 'app/ios/Runner.xcodeproj/project.pbxproj'), 'utf8');
  const appId = xcode.match(/PRODUCT_BUNDLE_IDENTIFIER = ([\w.]+);/)?.[1];
  if (!appId) throw new Error('Flutter sample bundle ID was not found.');
  const recipe: LaunchRecipe = {
    framework: 'flutter',
    target: 'ios',
    reason: 'Temporary Flutter sign-in app.',
    url: '',
    appId,
    filesRead: ['pubspec.yaml'],
    preparation: [],
    launch: { program: 'flutter', args: ['run', '--machine', '-d', '{{DEVICE_ID}}'], cwd: '.' },
  };
  const options = { ...defaultWalkthroughOptions, target: 'ios' as const, deviceId };
  await runner.launchRecipe(project, recipe, options);
  await media.start();
  const session = new WalkthroughSession(runner, media, () => {});
  assert.deepEqual(
    await session.prepare(project, options),
    recipe,
    'Preparation must reuse the running app without rebuilding or relaunching.',
  );
  const recorder = new NativeWalkthrough(recipe, deviceId);
  const opening = await recorder.captureOpening(media, (event) => console.log(event.message));
  assert.equal(opening.id, 'native-opening');
  assert.ok(opening.video!.duration > 0, 'The launch clip must contain real video frames.');
  const observed = await recorder.observe();
  assert.ok(observed.hierarchy.length > 0);
  assert.match(observed.hierarchy, /Welcome to Tutorial Studio/);
  const originalSession = observed.hierarchy.match(/Session \d+/)?.[0];
  assert.ok(originalSession, 'Live app session marker must be inspectable before recording.');
  const draft: Walkthrough = {
    title: 'Sign in to your workspace',
    summary: 'A continuous native sign-in walkthrough.',
    intro: 'Open your workspace.',
    outro: 'Your dashboard is ready.',
    codeScenes: [],
    chapters: [
      {
        title: 'Get started',
        narration: 'Follow the welcome screens to reach sign in.',
        duration: 6,
        actions: [
          { type: 'click', by: 'text', target: 'Continue', role: '', value: '', seconds: 0 },
          {
            type: 'assert',
            by: 'text',
            target: 'Your workspace, all in one place',
            role: '',
            value: '',
            seconds: 0,
          },
          { type: 'click', by: 'text', target: 'Get started', role: '', value: '', seconds: 0 },
          { type: 'assert', by: 'text', target: 'Phone number', role: '', value: '', seconds: 0 },
        ],
      },
      {
        title: 'Enter your credentials',
        narration: 'Enter your phone number and password.',
        duration: 6,
        actions: [
          { type: 'assert', by: 'text', target: '+233', role: '', value: '', seconds: 0 },
          {
            type: 'fill',
            by: 'text',
            target: 'Phone number',
            role: '',
            value: '0123456789',
            seconds: 0,
          },
          {
            type: 'fill',
            by: 'text',
            target: 'Password',
            role: '',
            value: 'fixture-password',
            seconds: 0,
          },
          { type: 'hideKeyboard', by: 'text', target: '', role: '', value: '', seconds: 0 },
        ],
      },
      {
        title: 'Reach your dashboard',
        narration: 'Choose Sign in to open your dashboard.',
        duration: 6,
        actions: [
          { type: 'click', by: 'text', target: 'Sign in now', role: '', value: '', seconds: 0 },
          { type: 'assert', by: 'text', target: 'Dashboard', role: '', value: '', seconds: 0 },
        ],
      },
    ],
  };
  const scenes = await recorder.record(draft, media, options, () => {});
  assert.equal(scenes.length, 3);
  assert.notEqual(scenes[0].video!.assetId, scenes[1].video!.assetId);
  const after = await recorder.observe();
  assert.ok(
    after.hierarchy.includes(originalSession),
    'The inspected app session must survive onboarding and all recording chapters.',
  );
  assert.match(after.hierarchy, /Welcome to your workspace/);
  assert.ok(scenes[0].video!.duration > 0);
  console.log(
    'Native passed: recorded Flutter opening → live welcome screen → two onboarding steps → literal +233 selector → phone/password entry → dashboard → opening plus three MP4 chapters in one uninterrupted app session.',
  );
} finally {
  runner.stop();
  media.close();
  if (deviceId) {
    const xcrun = (await tool('xcrun'))!;
    await runCLI(xcrun, ['simctl', 'shutdown', deviceId]).catch(() => {});
    await runCLI(xcrun, ['simctl', 'delete', deviceId]).catch(() => {});
  }
  await rm(root, { recursive: true, force: true });
}
