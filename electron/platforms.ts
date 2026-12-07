import { access, realpath, statfs } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { executable, runCLI } from './agents';
import type { Toolchain, Device, LaunchCommand, LaunchRecipe } from '../src/shared/walkthrough';
import type { Project } from '../src/shared/types';
export async function tool(name: string) {
  const extra: Record<string, string> = {
    maestro: path.join(os.homedir(), '.maestro/bin/maestro'),
    adb: path.join(os.homedir(), 'Library/Android/sdk/platform-tools/adb'),
    emulator: path.join(os.homedir(), 'Library/Android/sdk/emulator/emulator'),
  };
  return (
    (await executable(name, process.env[`${name.toUpperCase()}_CLI_PATH`])) ||
    (await executable(name, extra[name]))
  );
}
export async function toolchain(): Promise<Toolchain> {
  const [flutter, maestro, xcrun, adb] = await Promise.all(
    ['flutter', 'maestro', 'xcrun', 'adb'].map(tool),
  );
  const devices: Device[] = [];
  if (xcrun) {
    try {
      const result = JSON.parse(
        (await runCLI(xcrun, ['simctl', 'list', 'devices', 'available', '-j'])).stdout,
      );
      for (const items of Object.values(result.devices) as any[][])
        for (const device of items)
          if (device.isAvailable)
            devices.push({
              id: device.udid,
              name: device.name,
              platform: 'ios',
              booted: device.state === 'Booted',
            });
    } catch {}
  }
  if (adb) {
    try {
      for (const line of (await runCLI(adb, ['devices'])).stdout.split('\n')) {
        const [id, state] = line.trim().split(/\s+/);
        if (id?.startsWith('emulator-') && state === 'device')
          devices.push({ id, name: id, platform: 'android', booted: true });
      }
    } catch {}
  }
  const disk = await statfs(os.tmpdir());
  return {
    freeDiskGB: (disk.bavail * disk.bsize) / 1024 ** 3,
    flutter: !!flutter,
    maestro: !!maestro,
    ios: !!xcrun && process.platform === 'darwin',
    android: !!adb,
    devices,
  };
}
export function detectFramework(project: Project, manifest?: any) {
  return project.files.some((f) => f.path === 'pubspec.yaml')
    ? 'flutter'
    : manifest?.dependencies?.['react-native'] || manifest?.devDependencies?.['react-native']
      ? 'react-native'
      : 'web';
}
export async function commandDirectory(project: Project, command: LaunchCommand) {
  const directory = await realpath(path.resolve(project.root, command.cwd || '.'));
  if (directory !== project.root && !directory.startsWith(project.root + path.sep))
    throw new Error('Launch commands must run inside the selected project.');
  return directory;
}
export async function validateCommand(project: Project, command: LaunchCommand) {
  const cwd = await commandDirectory(project, command);
  if (command.args.some((arg) => /[\r\n\u0000]/.test(arg)))
    throw new Error('Invalid launch argument.');
  if (command.program === 'node') {
    const first = command.args[0];
    if (!first || first.startsWith('-')) throw new Error('Node launch must name a project file.');
    const file = await realpath(path.resolve(cwd, first));
    if (!file.startsWith(project.root + path.sep))
      throw new Error('Node entry point must be inside the project.');
  }
  if (
    command.program === 'npx' &&
    !['next', 'vite', 'expo', 'react-native'].includes(command.args[0])
  )
    throw new Error('npx launch supports the project’s Next, Vite, Expo or React Native tooling.');
  return cwd;
}
export async function bootDevice(recipe: LaunchRecipe, requested?: string) {
  const capabilities = await toolchain();
  if ((capabilities.freeDiskGB ?? 10) < 2)
    throw new Error('Native builds need at least 2 GB of free disk space. Free space, then retry.');
  if (!capabilities.maestro)
    throw new Error(
      'Native walkthroughs require Maestro. Install Maestro, then refresh device setup.',
    );
  if (recipe.framework === 'flutter' && !capabilities.flutter)
    throw new Error('Flutter SDK was not found on PATH.');
  const candidates = capabilities.devices.filter((d) => d.platform === recipe.target);
  let device = requested
    ? candidates.find((d) => d.id === requested)
    : candidates.find((d) => d.booted) || candidates[0];
  if (!device && recipe.target === 'android') {
    const emulator = await tool('emulator');
    if (emulator) {
      const name = (await runCLI(emulator, ['-list-avds'])).stdout.split('\n').find(Boolean);
      if (name) {
        const { spawn } = await import('node:child_process');
        spawn(emulator, ['-avd', name], { detached: true, stdio: 'ignore' }).unref();
        const adb = (await tool('adb'))!;
        await runCLI(adb, ['wait-for-device'], { timeout: 120000 });
        const refreshed = await toolchain();
        device = refreshed.devices.find((d) => d.platform === 'android');
      }
    }
  }
  if (!device)
    throw new Error(
      `No ${recipe.target === 'ios' ? 'iOS simulator' : 'Android emulator'} is available. Create one in Xcode or Android Studio, then refresh devices.`,
    );
  if (device.platform === 'ios') {
    const xcrun = (await tool('xcrun'))!;
    if (!device.booted) await runCLI(xcrun, ['simctl', 'boot', device.id]);
    await runCLI(xcrun, ['simctl', 'bootstatus', device.id, '-b'], { timeout: 120000 });
    const { spawn } = await import('node:child_process');
    spawn('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', device.id], {
      stdio: 'ignore',
    });
  }
  return device;
}
export async function launchInstalledApp(
  target: 'ios' | 'android',
  deviceId: string,
  appId: string,
) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(appId) || !appId.includes('.'))
    throw new Error('The launch plan needs the app’s bundle/application ID.');
  if (target === 'ios')
    await runCLI((await tool('xcrun'))!, ['simctl', 'launch', deviceId, appId], { timeout: 10000 });
  else {
    const adb = (await tool('adb'))!;
    const installed = await runCLI(adb, ['-s', deviceId, 'shell', 'pm', 'path', appId]);
    if (!installed.stdout.includes('package:')) throw new Error('App is not installed yet.');
    await runCLI(adb, [
      '-s',
      deviceId,
      'shell',
      'monkey',
      '-p',
      appId,
      '-c',
      'android.intent.category.LAUNCHER',
      '1',
    ]);
  }
}
export async function nativeAppIsRunning(
  target: 'ios' | 'android',
  deviceId: string,
  appId: string,
) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(appId) || !appId.includes('.')) return false;
  try {
    if (target === 'ios') {
      const result = await runCLI((await tool('xcrun'))!, [
        'simctl',
        'spawn',
        deviceId,
        'launchctl',
        'list',
      ]);
      return result.stdout.split('\n').some((line) => {
        const [pid, , service] = line.trim().split(/\s+/);
        return Number(pid) > 0 && service?.startsWith(`UIKitApplication:${appId}[`);
      });
    }
    const result = await runCLI((await tool('adb'))!, ['-s', deviceId, 'shell', 'pidof', appId]);
    return /^\d+(?:\s+\d+)*$/.test(result.stdout.trim());
  } catch {
    return false;
  }
}
