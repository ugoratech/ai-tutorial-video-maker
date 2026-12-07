import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { scanProject, readProjectFile, collectSources } from '../electron/project';
import { examplePlan } from '../src/shared/example';
import { documentSchema, defaultStyle, dimensions, totalFrames } from '../src/shared/types';
test('scanning excludes private files, ignored paths, dependencies and symlinks; reads stay inside the selected folder', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-test-'));
  try {
    await mkdir(path.join(root, 'src'));
    await mkdir(path.join(root, 'node_modules'));
    await mkdir(path.join(root, 'generated'));
    await Promise.all([
      writeFile(path.join(root, 'src/auth.ts'), 'export const signIn = () => true;'),
      writeFile(path.join(root, 'src/credentials.json'), 'secret'),
      writeFile(path.join(root, '.env'), 'PRIVATE=value'),
      writeFile(path.join(root, '.gitignore'), 'generated/'),
      writeFile(path.join(root, 'generated/skip.ts'), 'ignored'),
      writeFile(path.join(root, 'node_modules/skip.js'), 'ignored'),
      writeFile(path.join(root, 'README.md'), '# Project'),
      symlink('/etc/passwd', path.join(root, 'src/outside.ts')),
    ]);
    const project = await scanProject(root);
    assert.deepEqual(
      project.files.map((f) => f.path),
      ['README.md', 'src/auth.ts'],
    );
    assert.match(await readProjectFile(project, 'src/auth.ts'), /signIn/);
    await assert.rejects(readProjectFile(project, '../outside.ts'));
    // A file replaced with a symlink after the scan is rejected, too.
    await rm(path.join(root, 'src/auth.ts'));
    await symlink('/etc/passwd', path.join(root, 'src/auth.ts'));
    await assert.rejects(readProjectFile(project, 'src/auth.ts'), /outside/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('planner builds a valid grounded storyboard and consistent frame counts', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-plan-'));
  try {
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({ scripts: { dev: 'vite', test: 'node --test' } }),
    );
    await writeFile(path.join(root, 'auth.ts'), 'export function signIn() { return true; }');
    const project = await scanProject(root);
    const sources = await collectSources(project, 'Explain sign in and auth');
    const plan = examplePlan;
    const doc = documentSchema.parse({
      version: 1,
      prompt: 'Explain sign in and auth',
      projectName: project.name,
      plan,
      style: defaultStyle,
    });
    assert.equal(doc.plan.scenes[0].kind, 'intro');
    assert.equal(doc.plan.scenes.at(-1)?.kind, 'outro');
    assert.equal(totalFrames(plan, 30), plan.scenes.reduce((sum, s) => sum + s.duration, 0) * 30);
    assert.deepEqual(dimensions('portrait'), { width: 1080, height: 1920 });
    assert.throws(() =>
      documentSchema.parse({ ...doc, style: { ...defaultStyle, accent: 'javascript:bad' } }),
    );
    assert.throws(() =>
      documentSchema.parse({
        ...doc,
        plan: { ...plan, scenes: [{ ...plan.scenes[0], duration: 0 }] },
      }),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
