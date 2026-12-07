import { MediaStore } from '../electron/media';
import { VoiceService } from '../electron/voice';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const directory = path.resolve('artifacts/voiceover');
await mkdir(directory, { recursive: true });
const media = new MediaStore(path.join(directory, 'assets'));
await media.start();
const service = new VoiceService(
  media,
  path.resolve('dist/electron/voice-worker.cjs'),
  path.join(directory, 'models'),
);
try {
  const input = {
    text: 'Welcome to Tutorial Studio. Follow each step on screen to get started.',
    voice: 'af_heart',
    speed: 1,
  };
  const started = Date.now();
  const audio = await service.generate(input);
  const cached = await service.generate(input);
  if (cached.assetId !== audio.assetId) throw new Error('Voice cache did not reuse the audio.');
  await writeFile(
    path.join(directory, 'narration.wav'),
    new Uint8Array(await (await fetch(audio.src!)).arrayBuffer()),
  );
  await writeFile(
    path.join(directory, 'result.json'),
    JSON.stringify({ ...audio, src: undefined }, null, 2),
  );
  console.log(
    `Real neural voice generated: ${audio.duration.toFixed(2)}s in ${((Date.now() - started) / 1000).toFixed(1)}s; repeat request reused its asset.`,
  );
} finally {
  service.cancel();
  media.close();
}
