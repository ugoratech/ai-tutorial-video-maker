import { useEffect, useRef, useState } from 'react';
import { Mic, Sparkles, Square, Upload, Trash2, Check, X, Loader2 } from 'lucide-react';
function ScriptEditor({
  value,
  disabled,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      id="voice-script"
      rows={5}
      maxLength={900}
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft.trim()) onCommit(draft.trim());
        else setDraft(value);
      }}
    />
  );
}
import type { AudioAsset, Scene, StudioAPI, Voiceover } from '../shared/types';
import { neuralVoices, voiceIssue, voiceLength } from '../shared/voiceover';
type Take = { sceneId: string; script: string; voice: Voiceover };
export function VoiceoverPanel({
  scenes,
  activeSceneId,
  disabled,
  api,
  onScenes,
  onBusy,
  onError,
}: {
  scenes: Scene[];
  activeSceneId?: string;
  disabled: boolean;
  api: () => StudioAPI;
  onScenes: (update: (scenes: Scene[]) => Scene[]) => void;
  onBusy: (busy: boolean) => void;
  onError: (error: unknown) => void;
}) {
  const [selected, setSelected] = useState(activeSceneId || scenes[0]?.id || '');
  const scene = scenes.find((s) => s.id === selected) || scenes[0];
  const [voice, setVoice] = useState('af_heart');
  const [speed, setSpeed] = useState(1);
  const [pending, setPending] = useState<string | null>(null);
  const [takes, setTakes] = useState<Take[]>([]);
  const [countdown, setCountdown] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const cancelled = useRef(false);
  const operation = useRef(0);
  const mounted = useRef(true);
  const mic = useRef<{
    context: AudioContext;
    stream: MediaStream;
    node?: AudioWorkletNode;
    timer?: ReturnType<typeof setInterval>;
    stop?: () => void;
  } | null>(null);
  const stop = () => {
    const current = mic.current;
    mic.current = null;
    if (!current) return;
    clearInterval(current.timer);
    if (current.node) current.node.port.onmessage = null;
    current.node?.disconnect();
    current.stream.getTracks().forEach((t) => t.stop());
    void current.context.close();
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelled.current = true;
      stop();
    };
  }, []);
  const locked = disabled || !!pending;
  function updateVoice(patch: Partial<Voiceover>) {
    if (!scene) return;
    onScenes((list) =>
      list.map((s) =>
        s.id === scene.id && s.voiceover ? { ...s, voiceover: { ...s.voiceover, ...patch } } : s,
      ),
    );
  }
  const makeTake = (s: Scene, audio: AudioAsset, source: Voiceover['source']): Take => ({
    sceneId: s.id,
    script: s.narration,
    voice: {
      audio,
      script: s.narration,
      source,
      voice: source === 'ai' ? voice : undefined,
      speed: source === 'ai' ? speed : undefined,
      volume: 1,
      offset: 0,
      trimStart: 0,
      trimEnd: audio.duration,
      muted: false,
    },
  });
  async function generate(all = false) {
    if (!scene) return;
    const targets = all
      ? scenes.filter(
          (s) =>
            !s.voiceover ||
            (s.voiceover.source === 'ai' && s.voiceover.script.trim() !== s.narration.trim()),
        )
      : [scene];
    if (!targets.length) return;
    const requestId = ++operation.current;
    cancelled.current = false;
    setTakes([]);
    setPending('Preparing local neural voice…');
    onBusy(true);
    const completed: Take[] = [];
    try {
      const bridge = api();
      if (typeof bridge.generateVoice !== 'function')
        throw new Error('Restart Tutorial Studio to enable voice-over generation.');
      for (const [i, s] of targets.entries()) {
        if (cancelled.current || operation.current !== requestId) break;
        setPending(`Generating ${i + 1}/${targets.length}: ${s.title}`);
        const audio = await bridge.generateVoice({ text: s.narration, voice, speed });
        if (cancelled.current || !mounted.current || operation.current !== requestId) break;
        completed.push(makeTake(s, audio, 'ai'));
        setTakes([...completed]);
      }
    } catch (e) {
      if (!cancelled.current && operation.current === requestId) onError(e);
    } finally {
      if (mounted.current && operation.current === requestId) {
        setPending(null);
        onBusy(false);
      }
    }
  }
  async function record() {
    if (!scene) return;
    document
      .querySelectorAll<HTMLMediaElement>('audio,video')
      .forEach((element) => element.pause());
    const snapshot = structuredClone(scene);
    const requestId = ++operation.current;
    cancelled.current = false;
    setTakes([]);
    setPending('Requesting microphone…');
    onBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      if (!mounted.current || cancelled.current || operation.current !== requestId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const context = new AudioContext();
      mic.current = { context, stream };
      await context.audioWorklet.addModule(new URL('mic-worklet.js', document.baseURI).href);
      await context.resume();
      for (let n = 3; n > 0; n--) {
        if (cancelled.current || !mounted.current || operation.current !== requestId) return;
        setCountdown(n);
        setPending('Get ready…');
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      if (cancelled.current || !mounted.current || operation.current !== requestId || !mic.current)
        return;
      setCountdown(0);
      setPending('Recording');
      setElapsed(0);
      const chunks: Float32Array[] = [];
      let length = 0;
      const rate = context.sampleRate;
      const node = new AudioWorkletNode(context, 'tutorial-microphone-capture');
      mic.current.node = node;
      let finishing = false;
      const finish = async () => {
        if (finishing) return;
        finishing = true;
        stop();
        setPending('Saving take…');
        setLevel(0);
        try {
          if (cancelled.current || !mounted.current || operation.current !== requestId) return;
          if (length < rate * 0.3)
            throw new Error('Record at least a short phrase before stopping.');
          const samples = new Float32Array(length);
          let at = 0;
          for (const chunk of chunks) {
            samples.set(chunk, at);
            at += chunk.length;
          }
          const audio = await api().saveVoiceRecording({
            samples: samples.buffer,
            sampleRate: rate,
          });
          if (mounted.current && !cancelled.current && operation.current === requestId)
            setTakes([makeTake(snapshot, audio, 'microphone')]);
        } catch (e) {
          onError(e);
        } finally {
          if (mounted.current && operation.current === requestId) {
            setPending(null);
            onBusy(false);
          }
        }
      };
      mic.current.stop = () => void finish();
      node.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (finishing || operation.current !== requestId) return;
        const chunk = event.data.slice(0, Math.max(0, rate * 60 - length));
        if (!chunk.length) return;
        chunks.push(chunk);
        length += chunk.length;
        if (chunks.length % 12 === 0) {
          setElapsed(length / rate);
          let sum = 0;
          for (const v of chunk) sum += v * v;
          setLevel(Math.min(1, Math.sqrt(sum / chunk.length) * 5));
        }
        if (length >= rate * 60) void finish();
      };
      context.createMediaStreamSource(stream).connect(node);
      node.connect(context.destination);
    } catch (e) {
      if (operation.current !== requestId) return;
      stop();
      onError(e);
      setPending(null);
      onBusy(false);
      setCountdown(0);
    } finally {
      if (cancelled.current && operation.current === requestId) {
        stop();
        if (mounted.current && operation.current === requestId) {
          setPending(null);
          setCountdown(0);
          onBusy(false);
        }
      }
    }
  }
  async function importTake() {
    if (!scene) return;
    const requestId = ++operation.current;
    cancelled.current = false;
    setPending('Importing…');
    onBusy(true);
    try {
      const audio = await api().chooseAudio();
      if (audio && operation.current === requestId) setTakes([makeTake(scene, audio, 'import')]);
    } catch (e) {
      if (operation.current === requestId) onError(e);
    } finally {
      if (mounted.current && operation.current === requestId) {
        setPending(null);
        onBusy(false);
      }
    }
  }
  function cancel() {
    cancelled.current = true;
    operation.current++;
    stop();
    setCountdown(0);
    setLevel(0);
    setPending(null);
    onBusy(false);
    void api().cancelVoice().catch(onError);
  }
  const stale = takes.some(
    (t) => !scenes.some((s) => s.id === t.sceneId && s.narration === t.script),
  );
  function apply() {
    if (stale) return;
    onScenes((list) =>
      list.map((s) => {
        const take = takes.find((t) => t.sceneId === s.id && t.script === s.narration);
        return take ? { ...s, voiceover: take.voice } : s;
      }),
    );
    setTakes([]);
  }
  const v = scene?.voiceover;
  return (
    <section
      className="panel voice-panel"
      id="voiceover"
      data-recording={pending ? 'active' : undefined}
    >
      <div className="panel-heading">
        <div>
          <span className="eyebrow">NARRATION STUDIO</span>
          <h2>Voice-over</h2>
        </div>
        <Mic size={20} />
      </div>
      <p className="sound-description">
        Natural AI narration or your own voice, one scene at a time. Music automatically lowers
        beneath speech. Scripts also supply the scene captions.
      </p>
      <div className="voice-grid">
        <div>
          <label className="field-label" htmlFor="voice-scene">
            Scene
          </label>
          <select
            id="voice-scene"
            value={scene?.id || ''}
            disabled={locked}
            onChange={(e) => {
              setSelected(e.target.value);
              setTakes([]);
            }}
          >
            {scenes.map((s, i) => (
              <option key={s.id} value={s.id}>
                {i + 1}. {s.title} · {s.duration}s
              </option>
            ))}
          </select>
          <label className="field-label" htmlFor="voice-script">
            Narration script & captions
          </label>
          <ScriptEditor
            key={scene?.id}
            value={scene?.narration || ''}
            disabled={locked}
            onCommit={(text) =>
              onScenes((list) =>
                list.map((s) => (s.id === scene.id ? { ...s, narration: text } : s)),
              )
            }
          />
          <p className="sound-description">
            Read this script when recording. Keep passwords and private details out of narration.
          </p>
          <div className="sound-inline-fields">
            <label htmlFor="neural-voice">
              AI voice
              <select
                id="neural-voice"
                value={voice}
                disabled={locked}
                onChange={(e) => setVoice(e.target.value)}
              >
                {neuralVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="voice-speed">
              Pace
              <select
                id="voice-speed"
                value={speed}
                disabled={locked}
                onChange={(e) => setSpeed(Number(e.target.value))}
              >
                <option value={0.9}>Relaxed · 0.9×</option>
                <option value={1}>Natural · 1×</option>
                <option value={1.1}>Brisk · 1.1×</option>
              </select>
            </label>
          </div>
          <p className="sound-description">
            Kokoro neural voices · English · No API key. First generation downloads the model;
            subsequent generations use the local cache. Identical scripts, voices and pace reuse
            audio during this session.
          </p>
          <div className="sound-actions">
            <button
              className="primary"
              disabled={locked || !scene?.narration.trim()}
              onClick={() => generate()}
            >
              <Sparkles size={15} />
              Generate scene voice
            </button>
            <button
              className="secondary"
              disabled={locked || scenes.some((s) => !s.narration.trim())}
              onClick={() => generate(true)}
            >
              Generate missing voices
            </button>
          </div>
        </div>
        <div>
          <strong>Your microphone</strong>
          <p className="sound-description">
            A three-second countdown gives you time to prepare. Listen to your take before replacing
            the scene audio. Record up to 60 seconds.
          </p>
          <div className="sound-actions">
            <button className="secondary" disabled={locked} onClick={record}>
              <Mic size={15} />
              Record a take
            </button>
            <button className="secondary" disabled={locked} onClick={importTake}>
              <Upload size={15} />
              Import voice
            </button>
          </div>
          {pending && (
            <div className="voice-session" role="status">
              <strong>{countdown || pending}</strong>
              {pending.startsWith('Generating') && (
                <small>First use downloads the voice model. This may take a few minutes.</small>
              )}
              {pending === 'Recording' && (
                <>
                  <span>{elapsed.toFixed(1)} / 60s</span>
                  <meter min={0} max={1} value={level} aria-label="Microphone level" />
                  <button className="primary" onClick={() => mic.current?.stop?.()}>
                    <Square size={14} />
                    Stop recording
                  </button>
                </>
              )}
              {pending !== 'Recording' && <Loader2 className="spin" size={18} />}
              <button className="text-button" onClick={cancel}>
                Cancel
              </button>
            </div>
          )}
          {v && (
            <div className="voice-current">
              <strong>
                Current take ·{' '}
                {v.source === 'ai'
                  ? 'AI voice'
                  : v.source === 'microphone'
                    ? 'Microphone'
                    : 'Imported'}
              </strong>
              <audio
                key={v.audio.assetId}
                controls
                src={v.audio.src}
                preload="metadata"
                aria-label="Current scene narration"
              />
              {voiceIssue(scene) && (
                <p className="voice-warning" role="status">
                  {voiceIssue(scene)}
                </p>
              )}
              <div className="sound-inline-fields">
                <label>
                  Start in scene (s)
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={59}
                    value={Number(v.offset.toFixed(2))}
                    disabled={locked}
                    onChange={(e) =>
                      updateVoice({
                        offset: Math.min(59, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                  />
                </label>
                <label>
                  Trim start (s)
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={v.trimEnd - 0.05}
                    value={Number(v.trimStart.toFixed(2))}
                    disabled={locked}
                    onChange={(e) =>
                      updateVoice({
                        trimStart: Math.max(
                          0,
                          Math.min(v.trimEnd - 0.05, Number(e.target.value) || 0),
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Trim end (s)
                  <input
                    type="number"
                    step={0.1}
                    min={v.trimStart + 0.05}
                    max={v.audio.duration}
                    value={Number(v.trimEnd.toFixed(2))}
                    disabled={locked}
                    onChange={(e) =>
                      updateVoice({
                        trimEnd: Math.min(
                          v.audio.duration,
                          Math.max(v.trimStart + 0.05, Number(e.target.value) || 0),
                        ),
                      })
                    }
                  />
                </label>
              </div>
              <label className="field-label" htmlFor="voice-volume">
                Voice volume · {Math.round(v.volume * 100)}%
              </label>
              <input
                id="voice-volume"
                type="range"
                min={0}
                max={100}
                value={v.volume * 100}
                disabled={locked}
                onChange={(e) => updateVoice({ volume: Number(e.target.value) / 100 })}
              />
              <div className="sound-actions">
                <button
                  className="secondary compact"
                  disabled={locked || Math.ceil(v.offset + voiceLength(v) + 0.2) > 60}
                  onClick={() =>
                    onScenes((list) =>
                      list.map((s) =>
                        s.id === scene.id
                          ? {
                              ...s,
                              duration: Math.max(
                                s.duration,
                                Math.ceil(v.offset + voiceLength(v) + 0.2),
                              ),
                            }
                          : s,
                      ),
                    )
                  }
                >
                  Fit scene to voice
                </button>
                <button
                  className="secondary compact"
                  disabled={locked}
                  onClick={() => updateVoice({ muted: !v.muted })}
                >
                  {v.muted ? 'Unmute' : 'Mute'}
                </button>
                <button
                  className="icon-button"
                  aria-label="Remove scene voice-over"
                  disabled={locked}
                  onClick={() =>
                    onScenes((list) =>
                      list.map((s) => (s.id === scene.id ? { ...s, voiceover: undefined } : s)),
                    )
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <p className="sound-description">
                Fitting extends the scene and holds the final recorded frame. Use the main video
                preview to hear the trim and timing.
              </p>
            </div>
          )}
        </div>
      </div>
      {takes.length > 0 && (
        <div className="revision-review voice-review">
          <strong>Review new {takes.length === 1 ? 'take' : 'takes'}</strong>
          {takes.map((t) => (
            <div key={t.sceneId}>
              <p>
                {scenes.find((s) => s.id === t.sceneId)?.title} ·{' '}
                {t.voice.audio.duration.toFixed(1)}s
              </p>
              <audio
                controls
                src={t.voice.audio.src}
                preload="metadata"
                aria-label="Preview new narration"
              />
              {t.voice.audio.duration > (scenes.find((s) => s.id === t.sceneId)?.duration || 0) && (
                <p className="voice-warning">
                  This take needs more time. After applying, fit the scene or trim the take before
                  export.
                </p>
              )}
            </div>
          ))}
          {stale && (
            <p className="voice-warning">
              A target scene or script changed. Discard these takes and generate again.
            </p>
          )}
          <div className="sound-actions">
            <button className="primary" disabled={locked || stale} onClick={apply}>
              <Check size={15} />
              Use {takes.length === 1 ? 'this take' : 'these takes'}
            </button>
            <button className="secondary" disabled={!!pending} onClick={() => setTakes([])}>
              <X size={15} />
              Discard
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
