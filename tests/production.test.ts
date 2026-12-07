import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  defaultProduction,
  productionSchema,
  productionFromPrompt,
  presentationFromPrompt,
  productionDirection,
  targetDuration,
  qualityReview,
  contrastRatio,
  fixProduction,
  subtitlesSrt,
  subtitleCues,
} from '../src/shared/production';
import { produceNarration } from '../electron/production';
import {
  defaultStyle,
  defaultSound,
  documentSchema,
  type Plan,
  type TutorialDocument,
} from '../src/shared/types';
const plan: Plan = {
  title: 'Create a request',
  summary: 'Demonstrate a tracking request.',
  scenes: [
    {
      id: 'intro',
      kind: 'intro',
      title: 'Request a tracking update',
      narration: 'Learn how to request a tracking update in your app.',
      file: '',
      code: '',
      duration: 4,
    },
    {
      id: 'action',
      kind: 'demo',
      title: 'Open the request form',
      narration:
        'Open View all, then select Tracking request. Fill in your tracking number and check the details.',
      file: '',
      code: '',
      duration: 6,
      video: {
        assetId: randomUUID(),
        src: 'http://127.0.0.1/test',
        start: 0,
        duration: 5,
        width: 1080,
        height: 1920,
      },
    },
    {
      id: 'outro',
      kind: 'outro',
      title: 'Your next step',
      narration: 'Review the draft before sending your request.',
      file: '',
      code: '',
      duration: 4,
    },
  ],
};
const document = (): TutorialDocument => ({
  version: 1,
  projectName: 'Demo',
  prompt: 'Create a 45 second tutorial on tracking requests.',
  plan: structuredClone(plan),
  style: structuredClone(defaultStyle),
  production: { ...defaultProduction, targetSeconds: 45 },
});
test('production brief respects explicit duration and legacy documents without requiring extra model calls', () => {
  const doc = document();
  delete doc.production;
  assert.ok(documentSchema.parse(doc));
  assert.equal(targetDuration('Create a 45 second tutorial.', defaultProduction), 45);
  assert.equal(targetDuration('Duration: approximately 35–45 seconds.', defaultProduction), 40);
  assert.equal(targetDuration('About 2 minutes of walkthrough.', defaultProduction), 120);
  assert.equal(targetDuration('Wait 10 seconds after opening the form.', defaultProduction), 90);
  assert.match(productionDirection(defaultProduction), /take precedence/);
  assert.equal(
    productionSchema.safeParse({ ...defaultProduction, targetSeconds: 2 }).success,
    false,
  );
});
test('automatic narration reuses footage, fits real speech length and preserves completed work on a voice failure', async () => {
  let calls = 0;
  const logs: string[] = [];
  const result = await produceNarration(
    plan,
    { ...defaultProduction, narration: 'ai' },
    async () => {
      if (++calls === 2) throw new Error('Model unavailable');
      return {
        assetId: randomUUID(),
        src: 'http://127.0.0.1/voice',
        name: 'Voice.wav',
        duration: 7.2,
      };
    },
    (message) => logs.push(message),
  );
  assert.equal(calls, 2);
  assert.equal(logs.length, 2);
  assert.equal(result.plan.scenes[0].duration, 8);
  assert.equal(result.plan.scenes[0].voiceover?.source, 'ai');
  assert.equal(result.plan.scenes[1].voiceover, undefined);
  assert.deepEqual(result.plan.scenes[1].video, plan.scenes[1].video);
  assert.match(result.warnings[0], /footage was kept/);
  assert.equal(plan.scenes[0].voiceover, undefined);
  let invoked = false;
  const noVoice = await produceNarration(
    plan,
    defaultProduction,
    async () => {
      invoked = true;
      throw new Error('unexpected');
    },
    () => {},
  );
  assert.equal(invoked, false);
  assert.equal(noVoice.plan, plan);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    produceNarration(
      plan,
      { ...defaultProduction, narration: 'ai' },
      async () => {
        throw new Error('unexpected');
      },
      () => {},
      abort.signal,
    ),
    /abort/i,
  );
});
test('quality checks and local fixes retain recordings and user branding while finding readability and timing issues', () => {
  const doc = document();
  doc.style = {
    ...doc.style,
    captions: false,
    background: '#ffffff',
    textColor: '#eeeeee',
    brand: 'Shipman',
  };
  doc.plan.scenes[1].narration = Array(50).fill('Instruction').join(' ');
  const issues = qualityReview(doc);
  assert.ok(issues.some((i) => i.id === 'contrast'));
  assert.ok(issues.some((i) => i.id === 'captions'));
  assert.ok(issues.some((i) => i.id === 'reading-action'));
  let fixed = fixProduction(doc, 'contrast');
  fixed = fixProduction(fixed, 'captions');
  fixed = fixProduction(fixed, 'timing');
  assert.ok(
    !qualityReview(fixed).some((i) => ['contrast', 'captions', 'reading-action'].includes(i.id)),
  );
  assert.deepEqual(fixed.plan.scenes[1].video, doc.plan.scenes[1].video);
  assert.equal(fixed.style.brand, 'Shipman');
  assert.equal(doc.style.captions, false);
  const midgrey = fixProduction(
    { ...doc, style: { ...doc.style, background: '#777777' } },
    'contrast',
  );
  assert.ok(contrastRatio('#777777', midgrey.style.textColor!) >= 4.5);
  const audio = { assetId: randomUUID(), name: 'voice.wav', duration: 8 };
  doc.plan.scenes[0].voiceover = {
    audio,
    script: doc.plan.scenes[0].narration,
    source: 'ai',
    volume: 1,
    offset: 0.2,
    trimStart: 0,
    trimEnd: 8,
    muted: false,
  };
  assert.ok(qualityReview(doc).some((i) => i.id === 'voice-intro' && i.level === 'error'));
  assert.ok(!qualityReview(fixProduction(doc, 'timing')).some((i) => i.id === 'voice-intro'));
  doc.plan.scenes[0].narration = 'Changed script';
  assert.ok(
    qualityReview(doc).some((i) => i.id === 'voice-intro' && i.level === 'error' && !i.fix),
  );
  doc.style.sound = { ...defaultSound, musicPreset: 'ambient', musicVolume: 0.8 };
  assert.equal(fixProduction(doc, 'mix').style.sound?.musicVolume, 0.12);
});
test('SRT captions follow scene order and actual narration offset/trim without leaking source or action data', () => {
  const doc = document();
  const scene = doc.plan.scenes[1];
  scene.code = 'secret password';
  scene.voiceover = {
    audio: { assetId: randomUUID(), name: 'voice.wav', duration: 8 },
    script: scene.narration,
    source: 'microphone',
    volume: 1,
    offset: 0.5,
    trimStart: 1,
    trimEnd: 5,
    muted: false,
  };
  const cues = subtitleCues(doc.plan);
  const middle = cues.filter((c) => c.start >= 4 && c.start < 10);
  assert.equal(middle[0].start, 4.5);
  assert.equal(middle.at(-1)?.end, 8.5);
  const srt = subtitlesSrt(doc.plan);
  assert.match(srt, /00:00:04,500 -->/);
  assert.ok(!srt.includes('secret password'));
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start >= cues[i - 1].end);
  assert.equal(subtitleCues({ ...doc.plan, scenes: [scene, doc.plan.scenes[0]] })[0].start, 0.5);
});

test('explicit prompt presentation and narration requirements override defaults without confusing app actions with output settings', () => {
  const style = {
    ...defaultStyle,
    format: 'landscape' as const,
    sound: { ...defaultSound, musicPreset: 'ambient' as const },
  };
  const output = presentationFromPrompt(
    'Format: Vertical mobile video, 1080×1920. Frame rate: 30 FPS. Text on the left and walkthrough on the right. No background music.',
    style,
  );
  assert.equal(output.format, 'portrait');
  assert.equal(output.fps, 30);
  assert.equal(output.walkthroughLayout, 'editorial');
  assert.equal(output.sound?.musicPreset, 'none');
  assert.equal(style.sound.musicPreset, 'ambient');
  assert.equal(
    presentationFromPrompt('Make a tutorial about switching the app to portrait mode.', style)
      .format,
    'landscape',
  );
  assert.equal(
    productionFromPrompt('Add professional voice-over.', defaultProduction).narration,
    'ai',
  );
  assert.equal(
    productionFromPrompt('Include optional professional voice-over.', defaultProduction).narration,
    'captions',
  );
  assert.equal(
    productionFromPrompt('No narration, use captions.', { ...defaultProduction, narration: 'ai' })
      .narration,
    'captions',
  );
});
