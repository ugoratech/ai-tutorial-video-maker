import { fork, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { AudioAsset } from '../src/shared/types';
import { pcmWave, neuralVoices } from '../src/shared/voiceover';
import type { MediaStore } from './media';
export const voiceRequestSchema = z.object({
  text: z.string().trim().min(1).max(900),
  voice: z.enum(neuralVoices.map((v) => v.id)),
  speed: z.number().min(0.75).max(1.5),
});
export class VoiceService {
  private child: ChildProcess | null = null;
  private cache = new Map<string, AudioAsset>();
  constructor(
    private media: MediaStore,
    private workerPath: string,
    private modelCache: string,
  ) {}
  cancel() {
    this.child?.kill();
  }
  async generate(input: unknown) {
    const request = voiceRequestSchema.parse(input);
    if (this.child) throw new Error('A voice is already being generated.');
    const key = createHash('sha256').update(JSON.stringify(request)).digest('hex');
    const cached = this.cache.get(key);
    if (cached) return structuredClone(cached);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'tutorial-voice-'));
    const output = path.join(dir, 'Narration.wav');
    try {
      await new Promise<void>((resolve, reject) => {
        const child = fork(this.workerPath, [], {
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        });
        this.child = child;
        let settled = false;
        const finish = (error?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          error ? reject(error) : resolve();
        };
        const timer = setTimeout(() => {
          child.kill();
          finish(
            new Error(
              'Voice generation timed out. Check the model download connection and try again.',
            ),
          );
        }, 600000);
        child.on('error', (error) => finish(error));
        child.on('exit', () =>
          finish(new Error('Voice generation stopped. Your existing take was preserved.')),
        );
        child.on('message', (result: { ok?: boolean; error?: string }) => {
          if (result.error) finish(new Error(`Local voice generation failed: ${result.error}`));
          else if (result.ok) finish();
        });
        // Never log scripts; they may contain private demonstration data.
        child.stderr?.resume();
        child.send({ ...request, output, cache: this.modelCache });
      });
      const audio = await this.media.addAudio(output);
      this.cache.set(key, audio);
      if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value!);
      return audio;
    } finally {
      (this.child as ChildProcess | null)?.kill();
      this.child = null;
      await rm(dir, { recursive: true, force: true });
    }
  }
  async recording(input: unknown) {
    const data = z
      .object({
        samples: z
          .instanceof(ArrayBuffer)
          .refine(
            (v) => v.byteLength > 0 && v.byteLength <= 60 * 96000 * 4 && v.byteLength % 4 === 0,
          ),
        sampleRate: z.number().int().min(8000).max(96000),
      })
      .parse(input);
    const wave = pcmWave(new Float32Array(data.samples), data.sampleRate);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'tutorial-mic-'));
    try {
      const file = path.join(dir, 'Microphone take.wav');
      await writeFile(file, wave);
      return await this.media.addAudio(file);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  get busy() {
    return !!this.child;
  }
}
