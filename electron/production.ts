import type { AudioAsset, Plan, Voiceover } from '../src/shared/types';
import { fitNarrationTiming, type ProductionSettings } from '../src/shared/production';
export async function produceNarration(
  plan: Plan,
  settings: ProductionSettings,
  generate: (input: { text: string; voice: string; speed: number }) => Promise<AudioAsset>,
  report: (message: string) => void,
  signal?: AbortSignal,
) {
  if (settings.narration !== 'ai') return { plan, warnings: [] as string[] };
  const next = structuredClone(plan),
    warnings: string[] = [];
  for (const [index, scene] of next.scenes.entries()) {
    signal?.throwIfAborted();
    report(`Producing scene narration ${index + 1}/${next.scenes.length}: ${scene.title}`);
    try {
      const audio = await generate({ text: scene.narration, voice: settings.voice, speed: 1 });
      signal?.throwIfAborted();
      const voice: Voiceover = {
        audio,
        script: scene.narration,
        source: 'ai',
        voice: settings.voice,
        speed: 1,
        volume: 1,
        offset: 0.2,
        trimStart: 0,
        trimEnd: audio.duration,
        muted: false,
      };
      scene.voiceover = voice;
    } catch (error) {
      signal?.throwIfAborted();
      warnings.push(
        `Walkthrough footage was kept. Narration paused at “${scene.title}”: ${error instanceof Error ? error.message : String(error)}. Retry missing voices in the Voice-over studio.`,
      );
      break;
    }
  }
  return { plan: fitNarrationTiming(next), warnings };
}
