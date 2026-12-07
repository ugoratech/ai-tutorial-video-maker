import type { Plan, Scene, Voiceover } from './types';
export const neuralVoices = [
  { id: 'af_heart', name: 'Heart · American · Warm' },
  { id: 'af_bella', name: 'Bella · American · Clear' },
  { id: 'am_michael', name: 'Michael · American · Measured' },
  { id: 'bf_emma', name: 'Emma · British · Polished' },
  { id: 'bm_george', name: 'George · British · Composed' },
] as const;
export function voiceLength(voice: Voiceover) {
  return voice.trimEnd - voice.trimStart;
}
export function voiceIssue(scene: Scene): string | null {
  const v = scene.voiceover;
  if (!v || v.muted) return null;
  if (v.script.trim() !== scene.narration.trim())
    return 'Script changed — generate or record a new take.';
  if (v.offset + voiceLength(v) > scene.duration + 0.01)
    return 'Narration exceeds the scene — fit timing or trim the take.';
  return null;
}
export function voiceSchedule(plan: Plan, fps: number) {
  let at = 0;
  return plan.scenes.flatMap((scene) => {
    const start = at;
    at += scene.duration * fps;
    const voice = scene.voiceover;
    if (!voice || voice.muted || voiceIssue(scene) || !voice.audio.src) return [];
    return [
      {
        sceneId: scene.id,
        voice,
        from: start + Math.round(voice.offset * fps),
        frames: Math.max(1, Math.ceil(voiceLength(voice) * fps)),
      },
    ];
  });
}
export function musicDucking(frame: number, plan: Plan, fps: number) {
  let gain = 1;
  for (const cue of voiceSchedule(plan, fps)) {
    const attack = Math.max(1, fps * 0.15),
      release = Math.max(1, fps * 0.35);
    if (frame < cue.from - attack || frame > cue.from + cue.frames + release) continue;
    const envelope = Math.min(
      1,
      Math.max(0, (frame - cue.from + attack) / attack),
      Math.max(0, (cue.from + cue.frames + release - frame) / release),
    );
    gain = Math.min(gain, 1 - 0.72 * envelope);
  }
  return gain;
}
// Uncompressed PCM keeps microphone audio portable and deterministic in exports.
export function pcmWave(samples: Float32Array, sampleRate: number) {
  if (
    !Number.isInteger(sampleRate) ||
    sampleRate < 8000 ||
    sampleRate > 96000 ||
    !samples.length ||
    samples.length > sampleRate * 60
  )
    throw new Error('Record between one sample and 60 seconds of audio.');
  const buffer = new ArrayBuffer(44 + samples.length * 2),
    view = new DataView(buffer);
  const str = (at: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    if (!Number.isFinite(sample)) throw new Error('Invalid microphone sample.');
    const v = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(v * (v < 0 ? 32768 : 32767)), true);
  });
  return new Uint8Array(buffer);
}

export function narrationProgress(scene: Scene, frame: number, fps: number) {
  const v = scene.voiceover;
  if (v && !v.muted && !voiceIssue(scene))
    return Math.max(0, Math.min(0.9999, (frame / fps - v.offset) / voiceLength(v)));
  return Math.min(0.9999, frame / (scene.duration * fps));
}
