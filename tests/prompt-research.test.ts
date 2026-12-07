import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { researchPrompt } from '../electron/prompt-research';
import { promptFromResearch } from '../src/shared/prompt-research';
test('prompt research grounds suggestions in indexed source, reuses unchanged research and invalidates on source edits', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prompt-research-'));
  const research = {
    understanding: 'The app manages shipments.',
    refinedPrompt: 'Teach a client how to request a tracking investigation.',
    features: [
      {
        id: 'tracking',
        title: 'Tracking request',
        relevance: 'Investigate an overdue update.',
        steps: ['Open View all', 'Choose Tracking request'],
        files: ['app.ts'],
      },
    ],
    prerequisites: ['Client is signed in.'],
    questions: ['Which tracking number should be demonstrated?'],
  };
  try {
    const cli = path.join(dir, 'codex');
    const log = path.join(dir, 'requests.jsonl');
    const source = path.join(dir, 'app.ts');
    await writeFile(source, 'export const tracking = true;');
    await writeFile(
      cli,
      `#!/usr/bin/env node\nconst fs=require('node:fs');let prompt='';process.stdin.on('data',v=>prompt+=v);process.stdin.on('end',()=>{fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(prompt)+'\\n');const args=process.argv;fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(${JSON.stringify(research)}));});`,
    );
    await chmod(cli, 0o700);
    const context = {
      provider: 'codex' as const,
      binary: cli,
      project: { name: 'Demo', root: dir, files: [{ path: 'app.ts', size: 30 }], truncated: false },
      prompt: 'Make a tracking request tutorial.',
      resources: dir,
      report: () => {},
    };
    assert.deepEqual(await researchPrompt(context), research);
    await researchPrompt(context);
    const { readFile } = await import('node:fs/promises');
    let lines = (await readFile(log, 'utf8')).trim().split('\n');
    assert.equal(lines.length, 1);
    assert.match(lines[0], /RESEARCH_TUTORIAL_BRIEF/);
    await writeFile(source, 'export const tracking = true; export const changed = true;');
    await researchPrompt(context);
    lines = (await readFile(log, 'utf8')).trim().split('\n');
    assert.equal(lines.length, 2);
    const selected = promptFromResearch(research, ['tracking']);
    assert.match(selected, /Open View all/);
    assert.throws(() => promptFromResearch(research, []), /Select/);
    const bad = { ...research, features: [{ ...research.features[0], files: ['not-indexed.ts'] }] };
    await writeFile(
      cli,
      (await readFile(cli, 'utf8')).replace(JSON.stringify(research), JSON.stringify(bad)),
    );
    await assert.rejects(
      researchPrompt({ ...context, prompt: 'Another tracking tutorial please' }),
      /unsupported source/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
