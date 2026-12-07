import { KokoroTTS } from 'kokoro-js';
import { env } from '@huggingface/transformers';
import { writeFile } from 'node:fs/promises';
import { pcmWave } from '../src/shared/voiceover';
process.once(
  'message',
  async (input: { text: string; voice: string; speed: number; output: string; cache: string }) => {
    try {
      env.cacheDir = input.cache;
      const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: 'q8',
        device: 'cpu',
      });
      // Avoid tokenizer truncation: synthesize bounded chunks, joined with short pauses.
      const chunks = input.text.match(/.{1,180}(?:\s|$)|\S{1,180}/g) || [];
      const clips: Float32Array[] = [];
      for (const chunk of chunks) {
        const audio = await tts.generate(chunk.trim(), {
          voice: input.voice as 'af_heart',
          speed: input.speed,
        });
        clips.push(audio.audio, new Float32Array(2400));
      }
      const samples = new Float32Array(clips.reduce((sum, c) => sum + c.length, 0));
      let at = 0;
      for (const clip of clips) {
        samples.set(clip, at);
        at += clip.length;
      }
      await writeFile(input.output, pcmWave(samples, 24000));
      process.send?.({ ok: true });
    } catch (error) {
      process.send?.({ error: error instanceof Error ? error.message : String(error) });
    }
    process.disconnect?.();
  },
);
