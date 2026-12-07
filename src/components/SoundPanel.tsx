import { useState } from 'react';
import { Music2, Plus, Trash2, Upload, Volume2, Loader2 } from 'lucide-react';
import type { AudioAsset, Scene, SoundSettings } from '../shared/types';
import { builtinSound } from '../shared/sound';
export function SoundPanel({
  settings,
  scenes,
  activeSceneId,
  onChange,
  chooseAudio,
  onError,
}: {
  settings: SoundSettings;
  scenes: Scene[];
  activeSceneId?: string;
  onChange: (update: (current: SoundSettings) => SoundSettings) => void;
  chooseAudio: () => Promise<AudioAsset | null>;
  onError: (error: unknown) => void;
}) {
  const [pending, setPending] = useState<'music' | 'effect' | null>(null);
  const update = (patch: Partial<SoundSettings>) =>
    onChange((current) => ({ ...current, ...patch }));
  const cueUpdate = (id: string, patch: Partial<SoundSettings['cues'][number]>) =>
    onChange((current) => ({
      ...current,
      cues: current.cues.map((cue) => (cue.id === id ? { ...cue, ...patch } : cue)),
    }));
  async function upload(kind: 'music' | 'effect') {
    setPending(kind);
    try {
      const audio = await chooseAudio();
      if (!audio) return;
      if (kind === 'music') update({ music: audio, musicPreset: 'custom' });
      else {
        const scene = scenes.find((s) => s.id === activeSceneId) || scenes[0];
        if (scene)
          onChange((current) => ({
            ...current,
            cues: [
              ...current.cues,
              { id: crypto.randomUUID(), audio, sceneId: scene.id, at: 0, volume: 0.8 },
            ].slice(0, 30),
          }));
      }
    } catch (e) {
      onError(e);
    } finally {
      setPending(null);
    }
  }
  const musicSrc =
    settings.musicPreset === 'custom'
      ? settings.music?.src
      : settings.musicPreset === 'none'
        ? undefined
        : builtinSound(settings.musicPreset);
  return (
    <section className="sound-panel card" id="sound">
      <div className="panel-heading">
        <span>
          <Music2 size={17} />
          Sound & music
        </span>
        <span className="step-label">MIX</span>
      </div>
      <div className="sound-body">
        <div className="sound-column">
          <div className="sound-section-title">
            <Music2 size={16} />
            <strong>Background music</strong>
          </div>
          <p className="sound-description">
            A quiet bed beneath your walkthrough, with a smooth entrance and finish.
          </p>
          <label className="field-label" htmlFor="music-track">
            Music track
          </label>
          <select
            id="music-track"
            value={settings.musicPreset}
            onChange={(e) =>
              update({ musicPreset: e.target.value as SoundSettings['musicPreset'] })
            }
          >
            <option value="none">No background music</option>
            <option value="ambient">Studio ambient · Warm & minimal</option>
            <option value="pulse">Soft pulse · Light & focused</option>
            {settings.music && <option value="custom">{settings.music.name}</option>}
          </select>
          <div className="sound-actions">
            <button
              className="secondary compact"
              disabled={!!pending}
              onClick={() => upload('music')}
            >
              {pending === 'music' ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
              Import music
            </button>
            {settings.music && (
              <button
                className="icon-button"
                aria-label="Remove imported music"
                onClick={() =>
                  update({
                    music: undefined,
                    musicPreset: settings.musicPreset === 'custom' ? 'none' : settings.musicPreset,
                  })
                }
              >
                <Trash2 size={15} />
              </button>
            )}
            <span className="sound-file-help">MP3, WAV, M4A, OGG</span>
          </div>
          {musicSrc && (
            <audio
              className="sound-preview"
              controls
              preload="none"
              src={musicSrc}
              ref={(element) => {
                if (element) element.volume = settings.musicVolume;
              }}
              aria-label="Preview music track"
            />
          )}
          <label className="field-label" htmlFor="music-volume">
            Music volume <span>{Math.round(settings.musicVolume * 100)}%</span>
          </label>
          <input
            id="music-volume"
            type="range"
            min={0}
            max={100}
            value={settings.musicVolume * 100}
            onChange={(e) => update({ musicVolume: Number(e.target.value) / 100 })}
          />
          <div className="sound-inline-fields">
            <label htmlFor="music-fade">
              Fade in & out{' '}
              <select
                id="music-fade"
                value={settings.fadeSeconds}
                onChange={(e) => update({ fadeSeconds: Number(e.target.value) })}
              >
                <option value={0}>No fade</option>
                <option value={0.5}>0.5 seconds</option>
                <option value={1.5}>1.5 seconds</option>
                <option value={3}>3 seconds</option>
                <option value={5}>5 seconds</option>
                {![0, 0.5, 1.5, 3, 5].includes(settings.fadeSeconds) && (
                  <option value={settings.fadeSeconds}>{settings.fadeSeconds} seconds</option>
                )}
              </select>
            </label>
            <label className="sound-check">
              <input
                type="checkbox"
                checked={settings.musicLoop}
                onChange={(e) => update({ musicLoop: e.target.checked })}
              />
              Loop music to fit video
            </label>
          </div>
        </div>
        <div className="sound-column">
          <div className="sound-section-title">
            <Volume2 size={16} />
            <strong>Transitions & effects</strong>
          </div>
          <p className="sound-description">
            Subtle chapter transitions, plus your own sounds at precisely chosen moments.
          </p>
          <label className="field-label" htmlFor="transition-sound">
            Chapter transition sound
          </label>
          <select
            id="transition-sound"
            value={settings.transition}
            onChange={(e) => update({ transition: e.target.value as SoundSettings['transition'] })}
          >
            <option value="none">No transition sound</option>
            <option value="soft">Soft sweep</option>
            <option value="chime">Light chime</option>
          </select>
          <label className="field-label" htmlFor="effects-volume">
            Effects volume <span>{Math.round(settings.effectsVolume * 100)}%</span>
          </label>
          <input
            id="effects-volume"
            type="range"
            min={0}
            max={100}
            value={settings.effectsVolume * 100}
            onChange={(e) => update({ effectsVolume: Number(e.target.value) / 100 })}
          />
          <button
            className="secondary compact"
            disabled={!!pending || !scenes.length || settings.cues.length >= 30}
            onClick={() => upload('effect')}
          >
            {pending === 'effect' ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}Add
            sound effect
          </button>
          <p className="sound-description">
            Effects follow their chapter when you reorder the storyboard. Background music starts at
            the beginning of the video.
          </p>
        </div>
        {settings.cues.length > 0 && (
          <div className="sound-cues">
            {settings.cues.map((cue, i) => {
              const scene = scenes.find((s) => s.id === cue.sceneId);
              return (
                <div className="sound-cue" key={cue.id}>
                  <div className="sound-cue-name">
                    <Volume2 size={15} />
                    <strong title={cue.audio.name}>{cue.audio.name}</strong>
                    <button
                      className="icon-button"
                      aria-label={`Remove sound effect ${i + 1}`}
                      onClick={() =>
                        onChange((current) => ({
                          ...current,
                          cues: current.cues.filter((c) => c.id !== cue.id),
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <label htmlFor={`cue-scene-${cue.id}`}>
                    Chapter
                    <select
                      id={`cue-scene-${cue.id}`}
                      value={cue.sceneId}
                      onChange={(e) => {
                        const selected = scenes.find((s) => s.id === e.target.value);
                        cueUpdate(cue.id, {
                          sceneId: e.target.value,
                          at: Math.min(cue.at, Math.max(0, (selected?.duration || 4) - 0.1)),
                        });
                      }}
                    >
                      {!scene && (
                        <option value={cue.sceneId}>Chapter removed — choose another</option>
                      )}
                      {scenes.map((s, n) => (
                        <option value={s.id} key={s.id}>
                          {n + 1}. {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label htmlFor={`cue-at-${cue.id}`}>
                    Start at (seconds)
                    <input
                      id={`cue-at-${cue.id}`}
                      type="number"
                      min={0}
                      max={scene ? scene.duration - 0.1 : 60}
                      step={0.1}
                      value={cue.at}
                      onChange={(e) =>
                        cueUpdate(cue.id, {
                          at: Math.max(
                            0,
                            Math.min(
                              Number(e.target.value) || 0,
                              scene ? scene.duration - 0.1 : 60,
                            ),
                          ),
                        })
                      }
                    />
                  </label>
                  <label htmlFor={`cue-volume-${cue.id}`}>
                    Clip volume · {Math.round(cue.volume * 100)}%
                    <input
                      id={`cue-volume-${cue.id}`}
                      type="range"
                      min={0}
                      max={100}
                      value={cue.volume * 100}
                      onChange={(e) => cueUpdate(cue.id, { volume: Number(e.target.value) / 100 })}
                    />
                  </label>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
