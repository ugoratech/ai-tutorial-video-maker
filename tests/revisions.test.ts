import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, chmod, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  defaultStyle,
  defaultSound,
  documentSchema,
  type TutorialDocument,
} from '../src/shared/types';
import {
  applyRevision,
  blankPatch,
  localRevision,
  revisionContext,
  mergeRecordedRevision,
  type RevisionRequest,
} from '../src/shared/revisions';
import { editTutorial } from '../electron/revisions';
function fixture(): TutorialDocument {
  return {
    version: 1,
    prompt: 'Private original prompt that must not be resent',
    projectName: 'Demo',
    style: {
      ...defaultStyle,
      logo: 'data:image/png;base64,AAAA',
      sound: { ...defaultSound, cues: [] },
    },
    plan: {
      title: 'Demo tutorial',
      summary: 'A demonstrated app workflow',
      scenes: [
        {
          id: 'intro',
          kind: 'intro',
          title: 'Welcome',
          narration: 'Start here.',
          file: '',
          code: '',
          duration: 6,
        },
        {
          id: 'first',
          kind: 'demo',
          title: 'Open the form',
          narration: 'Open the request form.',
          file: '',
          code: '',
          duration: 10,
          video: {
            assetId: randomUUID(),
            src: 'http://localhost:9999/private-video',
            start: 2,
            duration: 9,
          },
        },
        {
          id: 'second',
          kind: 'demo',
          title: 'Review details',
          narration: 'Other chapter narration must stay unchanged.',
          file: '',
          code: '',
          duration: 8,
          video: { assetId: randomUUID(), start: 0, duration: 7 },
        },
        {
          id: 'outro',
          kind: 'outro',
          title: 'Ready',
          narration: 'You are ready.',
          file: '',
          code: '',
          duration: 6,
        },
      ],
    },
  };
}
function request(): RevisionRequest {
  return {
    document: fixture(),
    instruction: 'Make this 8 seconds',
    sceneId: 'first',
    mode: 'edit',
  };
}
test('local follow-ups reuse exact footage and preserve unrelated chapters, branding and sound', () => {
  const r = request();
  const before = structuredClone(r.document);
  const result = localRevision(r)!;
  assert.equal(result.method, 'local');
  assert.equal(result.document.plan.scenes[1].duration, 8);
  assert.deepEqual(result.document.plan.scenes[1].video, before.plan.scenes[1].video);
  assert.deepEqual(result.document.plan.scenes[2], before.plan.scenes[2]);
  assert.deepEqual(result.document.style, before.style);
  assert.deepEqual(r.document, before);
  const renamed = localRevision({ ...r, instruction: 'Rename this to "Fill in the details"' })!;
  assert.equal(renamed.document.plan.scenes[1].title, 'Fill in the details');
  assert.equal(
    localRevision({ ...r, instruction: 'Set caption to Continue to the dashboard.' })!.document.plan
      .scenes[1].narration,
    'Continue to the dashboard.',
  );
  assert.equal(
    localRevision({ ...r, instruction: 'Use split layout' })!.document.style.walkthroughLayout,
    'editorial',
  );
  assert.equal(
    localRevision({ ...r, instruction: 'Make this 8 seconds and record a new submission' }),
    null,
  );
  assert.throws(() => localRevision({ ...r, instruction: 'Make this 1 seconds' }));
  assert.equal(documentSchema.parse(result.document).revisions?.length, 1);
});
test('patches reject edits outside scope and requests needing new footage leave the current tutorial intact', () => {
  const r = request();
  const p = blankPatch('Adjusted captions');
  p.scenes = [{ id: 'second', title: null, narration: 'Unauthorized change', duration: null }];
  assert.throws(() => applyRevision(r, p, 'ai'), /unselected chapter/);
  const global = blankPatch('Changed the whole tutorial');
  global.title = 'Not selected';
  assert.throws(() => applyRevision(r, global, 'ai'), /chapter-scoped/);
  p.scenes = [{ id: 'missing', title: null, narration: 'Unknown', duration: null }];
  assert.throws(() => applyRevision({ ...r, sceneId: null }, p, 'ai'), /unknown chapter/);
  p.requiresRecording = true;
  const result = applyRevision(r, p, 'ai');
  assert.equal(result.requiresRecording, true);
  assert.deepEqual(result.document, r.document);
  assert.deepEqual(result.changes, []);
  const compact = JSON.stringify(revisionContext(r));
  assert.ok(!compact.includes('private-video'));
  assert.ok(!compact.includes('data:image'));
  assert.ok(!compact.includes(r.document.prompt));
  assert.ok(!compact.includes(r.document.plan.scenes[2].narration));
});
test('targeted recordings replace only the selected chapter or append before the outro while preserving cue anchors', () => {
  const r = request();
  r.mode = 'record';
  r.document.style.sound!.cues = [
    {
      id: randomUUID(),
      audio: { assetId: randomUUID(), duration: 1, name: 'click.wav' },
      sceneId: 'first',
      at: 1,
      volume: 0.5,
    },
  ];
  const recorded = {
    ...r.document.plan,
    scenes: [
      r.document.plan.scenes[0],
      {
        ...r.document.plan.scenes[1],
        id: 'native-0',
        title: 'New footage',
        video: { assetId: randomUUID(), start: 0, duration: 5 },
      },
      r.document.plan.scenes[3],
    ],
  };
  const replacement = mergeRecordedRevision(r, recorded);
  assert.equal(replacement.document.plan.scenes[1].id, 'first');
  assert.equal(replacement.document.plan.scenes[1].title, 'New footage');
  assert.deepEqual(replacement.document.plan.scenes[2], r.document.plan.scenes[2]);
  assert.deepEqual(replacement.document.style, r.document.style);
  const appended = mergeRecordedRevision({ ...r, sceneId: null }, recorded);
  assert.equal(appended.document.plan.scenes.length, 5);
  assert.equal(appended.document.plan.scenes.at(-1)!.kind, 'outro');
  assert.equal(appended.document.plan.scenes[3].title, 'New footage');
  assert.deepEqual(appended.document.plan.scenes.slice(0, 3), r.document.plan.scenes.slice(0, 3));
  assert.equal(new Set(appended.document.plan.scenes.map((s) => s.id)).size, 5);
});
test('AI follow-ups send one compact source-free request and retain the recorded asset reference', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-revision-'));
  try {
    const r = request();
    r.instruction = 'Explain this chapter more clearly';
    const p = blankPatch('Clarified the selected chapter.');
    p.scenes = [
      {
        id: 'first',
        title: null,
        narration: 'Choose the request form to get started.',
        duration: null,
      },
    ];
    const binary = path.join(root, 'codex'),
      calls = path.join(root, 'calls');
    await writeFile(
      binary,
      `#!/usr/bin/env node
const fs=require('node:fs');let input='';process.stdin.on('data',c=>input+=c);process.stdin.on('end',()=>{if(!input.includes('PHASE: EDIT_TUTORIAL')||input.includes('FILES:')||input.includes('data:image')||input.includes('private-video')||input.includes('Private original prompt'))process.exit(8);fs.appendFileSync(${JSON.stringify(calls)},'one\\n');const a=process.argv.slice(2);fs.writeFileSync(a[a.indexOf('--output-last-message')+1],${JSON.stringify(JSON.stringify(p))});});`,
    );
    await chmod(binary, 0o700);
    const result = await editTutorial(
      {
        provider: 'codex',
        binary,
        project: { name: 'Saved tutorial', root, files: [], truncated: false },
        prompt: r.instruction,
        resources: path.resolve('resources'),
        report: () => {},
      },
      r,
    );
    assert.equal((await readFile(calls, 'utf8')).trim(), 'one');
    assert.equal(result.document.plan.scenes[1].narration, p.scenes[0].narration);
    assert.deepEqual(result.document.plan.scenes[1].video, r.document.plan.scenes[1].video);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
