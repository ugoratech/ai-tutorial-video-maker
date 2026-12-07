import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { MediaStore, mediaReferences } from '../electron/media';
import { createWave, builtinSound, audioEnvelope, cueSchedule } from '../src/shared/sound';
import { defaultStyle, defaultSound, documentSchema } from '../src/shared/types';
import { examplePlan } from '../src/shared/example';
test('imported music and effects stream with ranges and survive a portable save into a fresh media cache', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-audio-'));
  const original = new MediaStore(path.join(root, 'cache'));
  const restored = new MediaStore(path.join(root, 'fresh-cache'));
  try {
    await original.start();
    const file = path.join(root, 'music.wav');
    const wave = createWave(2, (t) => Math.sin(t * 2 * Math.PI * 440) * 0.25);
    await writeFile(file, wave);
    const music = await original.addAudio(file),
      effect = await original.addAudio(file);
    assert.ok(Math.abs(music.duration - 2) < 0.01);
    const response = await fetch(music.src!, { headers: { range: 'bytes=0-43' } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    assert.equal((await response.arrayBuffer()).byteLength, 44);
    const doc = documentSchema.parse({
      version: 1,
      prompt: 'Tutorial with sound',
      projectName: 'Demo',
      plan: examplePlan,
      style: {
        ...defaultStyle,
        walkthroughLayout: 'editorial',
        sound: {
          ...defaultSound,
          musicPreset: 'custom',
          music,
          transition: 'soft',
          cues: [
            {
              id: randomUUID(),
              audio: effect,
              sceneId: examplePlan.scenes[1].id,
              at: 0.5,
              volume: 0.6,
            },
          ],
        },
      },
    });
    const saved = path.join(root, 'tutorial.json');
    await original.saveAssets(doc, saved);
    for (const ref of mediaReferences(doc)) delete ref.src;
    const portable = JSON.stringify(doc);
    assert.ok(!portable.includes('http://'));
    await original.close();
    await rm(path.join(root, 'cache'), { recursive: true, force: true });
    await restored.start();
    const loaded = await restored.loadAssets(documentSchema.parse(JSON.parse(portable)), saved);
    for (const ref of mediaReferences(loaded)) {
      assert.notEqual(ref.src, music.src);
      assert.deepEqual(new Uint8Array(await (await fetch(ref.src!)).arrayBuffer()), wave);
    }
    await assert.rejects(restored.addAudio(path.join(root, 'not-a-sound.exe')), /MP3, WAV/);
    await writeFile(path.join(root, 'invalid.wav'), 'not audio');
    await assert.rejects(restored.addAudio(path.join(root, 'invalid.wav')));
  } finally {
    original.close();
    restored.close();
    await rm(root, { recursive: true, force: true });
  }
});
test('sound effects follow chapter IDs across reordering and are bounded by chapter duration at every frame rate', () => {
  const scene = examplePlan.scenes[1];
  const audio = { assetId: randomUUID(), name: 'Tap.wav', duration: 2.5 };
  const settings = {
    ...defaultSound,
    cues: [{ id: randomUUID(), audio, sceneId: scene.id, at: 3.5, volume: 0.5 }],
  };
  const plan = {
    ...examplePlan,
    scenes: examplePlan.scenes.slice(0, 2).map((s) => ({ ...s, duration: 4 })),
  };
  for (const fps of [24, 30, 60]) {
    const [cue] = cueSchedule(plan, settings, fps);
    assert.equal(cue.from, Math.round(7.5 * fps));
    assert.equal(cue.frames, Math.round(0.5 * fps));
    const reordered = { ...plan, scenes: [plan.scenes[1], plan.scenes[0]] };
    assert.equal(cueSchedule(reordered, settings, fps)[0].from, Math.round(3.5 * fps));
  }
  assert.equal(cueSchedule({ ...plan, scenes: [plan.scenes[0]] }, settings, 30).length, 0);
  assert.equal(
    cueSchedule(plan, { ...settings, cues: [{ ...settings.cues[0], at: 4 }] }, 30).length,
    0,
  );
});
test('fades are silent at both edges, including short clips, and studio sounds contain audible deterministic PCM', () => {
  for (const [duration, fade] of [
    [240, 45],
    [10, 45],
  ]) {
    assert.equal(audioEnvelope(0, duration, fade), 0);
    assert.equal(audioEnvelope(duration - 1, duration, fade), 0);
    assert.ok(audioEnvelope(Math.floor(duration / 2), duration, fade) > 0.5);
  }
  assert.equal(audioEnvelope(20, 60, 0), 1);
  for (const kind of ['ambient', 'pulse', 'soft', 'chime'] as const) {
    const src = builtinSound(kind);
    assert.equal(builtinSound(kind), src);
    const bytes = Buffer.from(src.split(',')[1], 'base64');
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    let energy = 0;
    for (let i = 44; i < bytes.length; i += 2) energy += Math.abs(bytes.readInt16LE(i));
    assert.ok(energy / (bytes.length / 2) > 10, `${kind} must contain audible samples`);
  }
  assert.equal(
    documentSchema.parse({
      version: 1,
      prompt: 'Legacy',
      projectName: 'Demo',
      plan: examplePlan,
      style: defaultStyle,
    }).style.sound,
    undefined,
  );
});
