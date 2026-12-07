import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  pcmWave,
  voiceIssue,
  voiceSchedule,
  musicDucking,
  narrationProgress,
} from '../src/shared/voiceover';
import { documentSchema, defaultStyle, type Voiceover } from '../src/shared/types';
import { examplePlan } from '../src/shared/example';
import { MediaStore, mediaReferences } from '../electron/media';
import { VoiceService } from '../electron/voice';
import { localRevision } from '../src/shared/revisions';
const voice = (script: string): Voiceover => ({
  audio: { assetId: randomUUID(), src: 'http://127.0.0.1/audio', name: 'Voice.wav', duration: 5 },
  script,
  source: 'ai',
  volume: 1,
  offset: 1,
  trimStart: 1,
  trimEnd: 4,
  muted: false,
});
test('narration follows scene identity and trim, ducks music, rejects stale or overflowing speech, and survives local edits', () => {
  const scene = {
    ...examplePlan.scenes[0],
    duration: 8,
    voiceover: voice(examplePlan.scenes[0].narration),
  };
  const plan = { ...examplePlan, scenes: [{ ...examplePlan.scenes[1], duration: 4 }, scene] };
  for (const fps of [24, 30, 60]) {
    const [cue] = voiceSchedule(plan, fps);
    assert.equal(cue.from, 5 * fps);
    assert.equal(cue.frames, 3 * fps);
    assert.equal(musicDucking(6 * fps, plan, fps), 0.28);
    assert.equal(musicDucking(0, plan, fps), 1);
    assert.equal(narrationProgress(scene, 2 * fps, fps), 1 / 3);
    assert.equal(voiceSchedule({ ...plan, scenes: [scene, plan.scenes[0]] }, fps)[0].from, fps);
  }
  assert.match(voiceIssue({ ...scene, narration: 'Changed' })!, /Script changed/);
  assert.match(voiceIssue({ ...scene, duration: 3 })!, /exceeds/);
  assert.equal(
    voiceSchedule({ ...plan, scenes: [{ ...scene, narration: 'Changed' }] }, 30).length,
    0,
  );
  const doc = documentSchema.parse({
    version: 1,
    projectName: 'Fixture',
    prompt: 'Demo',
    plan,
    style: defaultStyle,
  });
  const edited = localRevision({
    document: doc,
    mode: 'edit',
    sceneId: null,
    instruction: 'Use split layout',
  })!;
  assert.deepEqual(edited.document.plan.scenes[1].voiceover, scene.voiceover);
});
test('microphone PCM is valid portable audio with validated duration and sample values', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'voice-portable-'));
  const media = new MediaStore(path.join(dir, 'cache')),
    fresh = new MediaStore(path.join(dir, 'fresh'));
  try {
    await media.start();
    await fresh.start();
    const service = new VoiceService(media, 'unused', 'unused');
    const samples = Float32Array.from(
      { length: 24000 },
      (_, i) => Math.sin((i / 24000) * 2 * Math.PI * 220) * 0.3,
    );
    const audio = await service.recording({ samples: samples.buffer, sampleRate: 24000 });
    assert.ok(Math.abs(audio.duration - 1) < 0.01);
    const doc = documentSchema.parse({
      version: 1,
      prompt: 'Demo',
      projectName: 'Demo',
      style: defaultStyle,
      plan: {
        ...examplePlan,
        scenes: examplePlan.scenes.map((s, i) =>
          i
            ? s
            : {
                ...s,
                voiceover: { ...voice(s.narration), audio, offset: 0, trimStart: 0, trimEnd: 1 },
              },
        ),
      },
    });
    const file = path.join(dir, 'tutorial.json');
    await media.saveAssets(doc, file);
    for (const ref of mediaReferences(doc)) delete ref.src;
    const loaded = await fresh.loadAssets(doc, file);
    const restored = loaded.plan.scenes[0].voiceover!;
    const response = await fetch(restored.audio.src!);
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), pcmWave(samples, 24000));
    await assert.rejects(
      service.recording({ samples: new Float32Array([NaN]).buffer, sampleRate: 24000 }),
      /Invalid microphone/,
    );
    assert.throws(() => pcmWave(samples, 1000));
    assert.equal(
      documentSchema.safeParse({
        ...doc,
        plan: {
          ...doc.plan,
          scenes: doc.plan.scenes.map((s) =>
            s.voiceover ? { ...s, voiceover: { ...s.voiceover, trimStart: 1, trimEnd: 0.5 } } : s,
          ),
        },
      }).success,
      false,
    );
  } finally {
    media.close();
    fresh.close();
    await rm(dir, { recursive: true, force: true });
  }
});
