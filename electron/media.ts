import { createServer, type Server } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, copyFile, readFile, writeFile, stat } from 'node:fs/promises';
import { randomUUID, randomBytes } from 'node:crypto';
import path from 'node:path';
import { getVideoMetadata } from '@remotion/renderer';
import { Input, FilePathSource, ALL_FORMATS } from 'mediabunny';
import { z } from 'zod';
import type { TutorialDocument, AudioAsset } from '../src/shared/types';
const metadataSchema = z.object({
  extension: z.enum(['webm', 'mp4', 'mp3', 'wav', 'm4a', 'ogg']),
  duration: z.number().positive().max(3600),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});
const mime = {
  webm: 'video/webm',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
};
export function mediaReferences(doc: TutorialDocument): { assetId: string; src?: string }[] {
  const refs: { assetId: string; src?: string }[] = doc.plan.scenes.flatMap((s) =>
    s.video ? [s.video] : [],
  );
  for (const scene of doc.plan.scenes) if (scene.voiceover) refs.push(scene.voiceover.audio);
  if (doc.style.sound?.music) refs.push(doc.style.sound.music);
  for (const cue of doc.style.sound?.cues || []) refs.push(cue.audio);
  return refs;
}
export class MediaStore {
  private server: Server | null = null;
  private base = '';
  constructor(readonly root: string) {}
  private async metadata(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid media id.');
    return metadataSchema.parse(
      JSON.parse(await readFile(path.join(this.root, id + '.json'), 'utf8')),
    );
  }
  async start() {
    await mkdir(this.root, { recursive: true });
    const token = randomBytes(24).toString('hex');
    this.server = createServer(async (req, res) => {
      try {
        if (!['GET', 'HEAD'].includes(req.method || '')) {
          res.writeHead(405).end();
          return;
        }
        const match = req.url?.match(new RegExp(`^/${token}/([a-f0-9-]{36})$`));
        if (!match) {
          res.writeHead(404).end();
          return;
        }
        const info = await this.metadata(match[1]);
        const file = path.join(this.root, match[1] + '.' + info.extension);
        const size = (await stat(file)).size;
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', mime[info.extension]);
        let start = 0,
          end = size - 1;
        const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
        if (range) {
          if (range[1]) {
            start = Number(range[1]);
            if (range[2]) end = Math.min(Number(range[2]), end);
          } else if (range[2]) start = Math.max(0, size - Number(range[2]));
          if (start > end || start >= size) {
            res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
            return;
          }
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        }
        res.setHeader('Content-Length', end - start + 1);
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        createReadStream(file, { start, end })
          .on('error', () => res.destroy())
          .pipe(res);
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    this.base = `http://127.0.0.1:${(this.server.address() as import('node:net').AddressInfo).port}/${token}`;
  }
  url(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid recording id.');
    return `${this.base}/${id}`;
  }
  async add(file: string) {
    const extension = path.extname(file).toLowerCase() === '.webm' ? 'webm' : 'mp4';
    const metadata = await getVideoMetadata(file);
    const duration = metadata.durationInSeconds;
    if (!duration || !Number.isFinite(duration))
      throw new Error('Recording duration could not be read.');
    const id = randomUUID();
    await copyFile(file, path.join(this.root, `${id}.${extension}`));
    const { width, height } = metadata;
    await writeFile(
      path.join(this.root, id + '.json'),
      JSON.stringify({ extension, duration, width, height }),
    );
    return { assetId: id, src: this.url(id), start: 0, duration, width, height };
  }
  async addAudio(file: string): Promise<AudioAsset> {
    const extension = path.extname(file).slice(1).toLowerCase();
    if (!['mp3', 'wav', 'm4a', 'ogg'].includes(extension))
      throw new Error('Choose an MP3, WAV, M4A or OGG audio file.');
    if ((await stat(file)).size > 100 * 1024 * 1024)
      throw new Error('Choose an audio file smaller than 100 MB.');
    const input = new Input({ source: new FilePathSource(file), formats: ALL_FORMATS });
    let duration: number;
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) throw new Error('This file contains no audio track.');
      duration = await input.computeDuration([track]);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 3600)
        throw new Error('Choose audio between one sample and one hour long.');
    } finally {
      input.dispose();
    }
    const id = randomUUID();
    await copyFile(file, path.join(this.root, `${id}.${extension}`));
    await writeFile(path.join(this.root, id + '.json'), JSON.stringify({ extension, duration }));
    return { assetId: id, src: this.url(id), name: path.basename(file).slice(0, 200), duration };
  }
  async hydrate(doc: TutorialDocument) {
    for (const ref of mediaReferences(doc)) {
      const info = await this.metadata(ref.assetId);
      await stat(path.join(this.root, ref.assetId + '.' + info.extension));
      ref.src = this.url(ref.assetId);
    }
    const sizes = new Map<string, { width: number; height: number }>();
    for (const scene of doc.plan.scenes) {
      const video = scene.video;
      if (!video || (video.width && video.height)) continue;
      let size = sizes.get(video.assetId);
      if (!size) {
        const info = await this.metadata(video.assetId);
        size =
          info.width && info.height
            ? { width: info.width, height: info.height }
            : await getVideoMetadata(path.join(this.root, video.assetId + '.' + info.extension));
        sizes.set(video.assetId, size);
      }
      video.width = size.width;
      video.height = size.height;
    }
    return doc;
  }
  async saveAssets(doc: TutorialDocument, documentFile: string) {
    const folder = documentFile + '.assets';
    for (const id of new Set(mediaReferences(doc).map((ref) => ref.assetId))) {
      await mkdir(folder, { recursive: true });
      const info = await this.metadata(id);
      await copyFile(
        path.join(this.root, id + '.' + info.extension),
        path.join(folder, id + '.' + info.extension),
      );
      await writeFile(path.join(folder, id + '.json'), JSON.stringify(info));
    }
  }
  async loadAssets(doc: TutorialDocument, documentFile: string) {
    for (const id of new Set(mediaReferences(doc).map((ref) => ref.assetId))) {
      try {
        const info = await this.metadata(id);
        await stat(path.join(this.root, id + '.' + info.extension));
      } catch {
        const folder = documentFile + '.assets';
        const info = metadataSchema.parse(
          JSON.parse(await readFile(path.join(folder, id + '.json'), 'utf8')),
        );
        await copyFile(
          path.join(folder, id + '.' + info.extension),
          path.join(this.root, id + '.' + info.extension),
        );
        await writeFile(path.join(this.root, id + '.json'), JSON.stringify(info));
      }
    }
    return this.hydrate(doc);
  }
  close() {
    this.server?.close();
  }
}
