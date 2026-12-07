import { Html5Audio, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { defaultSound, type Plan, type SoundSettings } from '../shared/types';
import { musicDucking, voiceSchedule } from '../shared/voiceover';
import { audioEnvelope, builtinSound, cueSchedule } from '../shared/sound';
function Cue({ src, volume, frames }: { src: string; volume: number; frames: number }) {
  const frame = useCurrentFrame();
  return <Html5Audio src={src} volume={volume * audioEnvelope(frame, frames, 3)} />;
}
export function Soundtrack({
  plan,
  settings = defaultSound,
}: {
  plan: Plan;
  settings?: SoundSettings;
}) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const music =
    settings.musicPreset === 'custom'
      ? settings.music?.src
      : settings.musicPreset === 'none'
        ? undefined
        : builtinSound(settings.musicPreset);
  const musicFrames = settings.musicLoop
    ? durationInFrames
    : Math.min(
        durationInFrames,
        Math.ceil((settings.musicPreset === 'custom' ? settings.music?.duration || 0 : 16) * fps),
      );
  let boundary = 0;
  return (
    <>
      {music && (
        <Html5Audio
          src={music}
          loop={settings.musicLoop}
          volume={
            settings.musicVolume *
            audioEnvelope(frame, musicFrames, settings.fadeSeconds * fps) *
            musicDucking(frame, plan, fps)
          }
        />
      )}
      {voiceSchedule(plan, fps).map((cue) => (
        <Sequence
          key={`voice-${cue.sceneId}`}
          from={cue.from}
          durationInFrames={cue.frames}
          layout="none"
        >
          <Html5Audio
            src={cue.voice.audio.src!}
            trimBefore={Math.round(cue.voice.trimStart * fps)}
            trimAfter={Math.round(cue.voice.trimEnd * fps)}
            volume={cue.voice.volume}
          />
        </Sequence>
      ))}
      {settings.transition !== 'none' &&
        plan.scenes.map((scene, i) => {
          const from = boundary;
          boundary += scene.duration * fps;
          if (i === 0) return null;
          const frames = Math.min(
            Math.ceil((settings.transition === 'soft' ? 0.45 : 0.8) * fps),
            scene.duration * fps,
          );
          return (
            <Sequence
              key={`transition-${scene.id}`}
              from={from}
              durationInFrames={frames}
              layout="none"
            >
              <Cue
                src={builtinSound(settings.transition as 'soft' | 'chime')}
                volume={settings.effectsVolume}
                frames={frames}
              />
            </Sequence>
          );
        })}
      {cueSchedule(plan, settings, fps).map(
        (cue) =>
          cue.audio.src && (
            <Sequence key={cue.id} from={cue.from} durationInFrames={cue.frames} layout="none">
              <Cue
                src={cue.audio.src}
                volume={cue.volume * settings.effectsVolume}
                frames={cue.frames}
              />
            </Sequence>
          ),
      )}
    </>
  );
}
