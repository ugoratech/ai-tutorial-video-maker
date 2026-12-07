import type { Plan, SoundSettings } from './types';
export function audioEnvelope(frame: number, duration: number, fade: number) {
  if (frame < 0 || frame >= duration) return 0;
  if (fade <= 0) return 1;
  const length = Math.min(fade, duration / 2);
  return Math.max(0, Math.min(1, frame / length, (duration - 1 - frame) / length));
}
export function cueSchedule(plan: Plan, settings: SoundSettings, fps: number) {
  let from = 0;
  return plan.scenes.flatMap((scene) => {
    const start = from;
    from += scene.duration * fps;
    return settings.cues
      .filter((cue) => cue.sceneId === scene.id && cue.at < scene.duration)
      .map((cue) => ({
        ...cue,
        from: start + Math.round(cue.at * fps),
        frames: Math.min(
          Math.ceil(cue.audio.duration * fps),
          scene.duration * fps - Math.round(cue.at * fps),
        ),
      }))
      .filter((cue) => cue.frames > 0);
  });
}
// Original, deterministic studio sounds. No network or third-party sound library is needed.
export function createWave(
  seconds: number,
  sample: (time: number, index: number) => number,
  rate = 22050,
) {
  const count = Math.ceil(seconds * rate);
  const bytes = new Uint8Array(44 + count * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++)
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample(i / rate, i))) * 32767, true);
  return bytes;
}
const cache = new Map<string, string>();
export function builtinSound(kind: 'ambient' | 'pulse' | 'soft' | 'chime') {
  const cached = cache.get(kind);
  if (cached) return cached;
  const music = kind === 'ambient' || kind === 'pulse';
  const seconds = music ? 16 : kind === 'soft' ? 0.45 : 0.8;
  const chords = [
    [130.813, 196, 261.626, 329.628],
    [110, 164.814, 220, 261.626],
    [87.307, 130.813, 174.614, 220],
    [97.999, 146.832, 196, 246.942],
  ];
  const sin = (frequency: number, t: number) => Math.sin(2 * Math.PI * frequency * t);
  let noise = 0;
  const wav = createWave(seconds, (t, i) => {
    if (music) {
      let value = 0;
      for (let c = 0; c < 4; c++) {
        const local = (t - c * 4 + 16) % 16;
        if (local < 5.5) {
          const envelope = Math.min(1, local / 1.2) * Math.min(1, (5.5 - local) / 1.7);
          for (const f of chords[c])
            value += (sin(f * 0.999, local) + sin(f * 1.001, local)) * envelope * 0.035;
        }
      }
      if (kind === 'pulse')
        for (let n = 0; n < 32; n++) {
          const local = (t - n * 0.5 + 16) % 16;
          if (local < 1.4)
            value +=
              sin(chords[Math.floor(n / 8)][n % 4] * 2, local) *
              Math.min(1, local / 0.015) *
              Math.exp(-local * 4.5) *
              0.14;
        }
      return value;
    }
    if (kind === 'chime')
      return (
        (sin(659.255, t) + sin(987.767, t) * 0.45) *
        Math.min(1, t / 0.012) *
        Math.exp(-t * 8) *
        Math.min(1, (seconds - t) / 0.1) *
        0.5
      );
    const random = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    noise = noise * 0.82 + ((random - Math.floor(random)) * 2 - 1) * 0.18;
    return (
      (noise * 0.8 + Math.sin(2 * Math.PI * (450 * t + 650 * t * t)) * 0.025) *
      Math.sin((Math.PI * t) / seconds) ** 2
    );
  });
  let binary = '';
  for (let i = 0; i < wav.length; i += 8192)
    binary += String.fromCharCode(...wav.subarray(i, i + 8192));
  const src = 'data:audio/wav;base64,' + btoa(binary);
  cache.set(kind, src);
  return src;
}
