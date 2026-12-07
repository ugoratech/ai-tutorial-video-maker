import { mkdir, access, readFile, writeFile, mkdtemp, cp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
const destination = path.join(os.homedir(), '.maestro');
try {
  await access(path.join(destination, 'bin/maestro'));
  console.log('Maestro is already installed. Refresh devices in Tutorial Studio.');
  process.exit(0);
} catch {}
const version = 'cli-2.11.0',
  expected = '5384593cb4e7a106489e75a821d157dd43f4e438df6bc308b72e82c685e1283a';
const archive = path.join(os.tmpdir(), 'tutorial-maestro.zip');
let data;
try {
  data = await readFile(archive);
} catch {
  const response = await fetch(
    `https://github.com/mobile-dev-inc/Maestro/releases/download/${version}/maestro.zip`,
  );
  if (!response.ok) throw new Error('Could not download Maestro.');
  data = Buffer.from(await response.arrayBuffer());
  await writeFile(archive, data);
}
if (createHash('sha256').update(data).digest('hex') !== expected)
  throw new Error('Maestro checksum verification failed. Remove the cached download and retry.');
const temporary = await mkdtemp(path.join(os.tmpdir(), 'tutorial-maestro-install-'));
try {
  const result = spawnSync('unzip', ['-q', archive, '-d', temporary], { stdio: 'inherit' });
  if (result.status !== 0)
    throw new Error(
      'Could not extract Maestro. Install it using the official Maestro instructions.',
    );
  await mkdir(destination, { recursive: true });
  await cp(path.join(temporary, 'maestro'), destination, { recursive: true, force: false });
  console.log(
    'Maestro installed. Java 17+ and the platform SDK are also required. Refresh devices in Tutorial Studio.',
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
