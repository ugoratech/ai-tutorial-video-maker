import { useState, useEffect } from 'react';
import { defaultStyle, type VideoStyle } from '../shared/types';
import { productionPresets, type ProductionSettings } from '../shared/production';
import { neuralVoices } from '../shared/voiceover';
export function ProductionControls({
  settings,
  onChange,
  disabled,
  onPresentation,
}: {
  settings: ProductionSettings;
  onChange: (settings: ProductionSettings) => void;
  disabled: boolean;
  onPresentation: () => void;
}) {
  const [audience, setAudience] = useState(settings.audience);
  useEffect(() => setAudience(settings.audience), [settings.audience]);
  const change = (patch: Partial<ProductionSettings>) => onChange({ ...settings, ...patch });
  return (
    <fieldset className="production-controls" disabled={disabled}>
      <legend>Production brief</legend>
      <div className="production-field">
        <label htmlFor="production-preset">Tutorial approach</label>
        <select
          id="production-preset"
          value={settings.preset}
          onChange={(e) => {
            const preset = e.target.value as ProductionSettings['preset'];
            change({ preset, targetSeconds: productionPresets[preset].seconds });
          }}
        >
          {Object.entries(productionPresets).map(([id, preset]) => (
            <option key={id} value={id}>
              {preset.label} · about {preset.seconds}s
            </option>
          ))}
        </select>
      </div>
      <p className="sound-description">
        {productionPresets[settings.preset].detail} Explicit requirements in your prompt take
        priority.
      </p>
      <div className="production-field">
        <label htmlFor="production-audience">Audience</label>
        <input
          id="production-audience"
          value={audience}
          maxLength={160}
          onChange={(e) => setAudience(e.target.value)}
          onBlur={() => {
            const value = audience.trim() || 'New users';
            setAudience(value);
            change({ audience: value });
          }}
        />
      </div>
      <div className="production-field">
        <label htmlFor="production-duration">Target length (seconds)</label>
        <input
          id="production-duration"
          type="number"
          min={20}
          max={600}
          value={settings.targetSeconds}
          onChange={(e) =>
            change({ targetSeconds: Math.max(20, Math.min(600, Number(e.target.value) || 20)) })
          }
        />
      </div>
      <div className="production-field">
        <label htmlFor="production-narration">Delivery</label>
        <select
          id="production-narration"
          value={settings.narration}
          onChange={(e) => change({ narration: e.target.value as ProductionSettings['narration'] })}
        >
          <option value="captions">Clear captions · add voice later</option>
          <option value="ai">Generate AI narration with the tutorial</option>
        </select>
      </div>
      {settings.narration === 'ai' && (
        <>
          <div className="production-field">
            <label htmlFor="production-voice">Narrator</label>
            <select
              id="production-voice"
              value={settings.voice}
              onChange={(e) => change({ voice: e.target.value as ProductionSettings['voice'] })}
            >
              {neuralVoices.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.name}
                </option>
              ))}
            </select>
          </div>
          <p className="sound-description">
            Local English narration. First use downloads the model. Footage is kept if voice
            generation fails.
          </p>
        </>
      )}
      <button type="button" className="secondary compact" onClick={onPresentation}>
        Apply studio presentation
      </button>
      <p className="sound-description">
        Clean studio styling, clear captions, step numbers and quiet music. Keeps your logo, format
        and imported audio.
      </p>
    </fieldset>
  );
}
export function studioPresentation(style: VideoStyle): VideoStyle {
  return {
    ...style,
    theme: 'paper',
    background: defaultStyle.background,
    textColor: defaultStyle.textColor,
    accent: style.accent,
    walkthroughLayout: style.walkthroughLayout || 'spotlight',
    showStepNumbers: true,
    cornerRadius: 28,
    captions: true,
    font: 'sans',
    fps: 30,
    sound: style.sound
      ? {
          ...style.sound,
          musicPreset: style.sound.musicPreset === 'none' ? 'ambient' : style.sound.musicPreset,
          musicVolume: Math.min(0.14, style.sound.musicVolume),
          fadeSeconds: 1.5,
        }
      : {
          musicPreset: 'ambient',
          musicVolume: 0.12,
          musicLoop: true,
          fadeSeconds: 1.5,
          transition: 'none',
          effectsVolume: 0.3,
          cues: [],
        },
  };
}
