import React from 'react';
import {
  AbsoluteFill,
  OffthreadVideo,
  Freeze,
  Img,
  Sequence,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { Plan, Scene, VideoStyle } from '../shared/types';
import { narrationProgress } from '../shared/voiceover';
import { Soundtrack } from './Soundtrack';
import { EditorialScene } from './EditorialScene';
export type TutorialProps = { plan: Plan; style: VideoStyle };
const palettes = {
  midnight: { bg: '#101713', panel: '#19221d', text: '#f0f3ed', muted: '#9aa99e', line: '#334137' },
  paper: { bg: '#f0efe9', panel: '#ffffff', text: '#18251c', muted: '#637366', line: '#d6dbd4' },
  forest: { bg: '#142d28', panel: '#1b3b34', text: '#f1f4e7', muted: '#9dbaad', line: '#35574a' },
};
function Code({ code, color }: { code: string; color: string }) {
  return (
    <>
      {code
        .split('\n')
        .slice(0, 13)
        .map((line, i) => (
          <div key={i} style={{ display: 'flex', minHeight: 38 }}>
            <span style={{ width: 48, opacity: 0.3, userSelect: 'none' }}>
              {String(i + 1).padStart(2, '0')}
            </span>
            <span
              style={{
                whiteSpace: 'pre',
                color: /^\s*(\/\/|#)/.test(line)
                  ? '#829488'
                  : /(import|export|const |function |return |def |class )/.test(line)
                    ? color
                    : undefined,
              }}
            >
              {line.slice(0, 80) || ' '}
            </span>
          </div>
        ))}
    </>
  );
}
function Slide({
  scene,
  index,
  count,
  style,
}: {
  scene: Scene;
  index: number;
  count: number;
  style: VideoStyle;
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const p = {
    ...palettes[style.theme],
    ...(style.background ? { bg: style.background } : {}),
    ...(style.textColor ? { text: style.textColor } : {}),
  };
  const portrait = height > width;
  const inkAccent = style.theme === 'paper' ? p.text : style.accent;
  const enter = interpolate(frame, [0, fps * 0.65], [0, 1], { extrapolateRight: 'clamp' });
  const exit = interpolate(
    frame,
    [scene.duration * fps - fps * 0.4, scene.duration * fps],
    [1, 0],
    { extrapolateLeft: 'clamp' },
  );
  const progress = frame / (scene.duration * fps);
  if (scene.video) return <RecordedScene scene={scene} index={index} count={count} style={style} />;
  return (
    <AbsoluteFill
      style={{
        background: p.bg,
        color: p.text,
        fontFamily: style.font === 'mono' ? 'monospace' : 'Arial, Helvetica, sans-serif',
        padding: portrait ? 64 : 86,
        overflow: 'hidden',
      }}
    >
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(circle at 85% 20%, ${style.accent}18, transparent 48%)`,
        }}
      />
      <div
        style={{
          position: 'relative',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 22,
          letterSpacing: 4,
          color: p.muted,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {style.logo && style.logoPosition !== 'right' ? (
            <Img
              src={style.logo}
              style={{
                height: 64,
                width: 150,
                objectFit: 'contain',
                objectPosition: 'left center',
              }}
            />
          ) : (
            <span style={{ width: 20, height: 20, background: style.accent, borderRadius: 5 }} />
          )}
          {style.brand || 'TUTORIAL STUDIO'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 30 }}>
          {style.logo && style.logoPosition === 'right' && (
            <Img
              src={style.logo}
              style={{
                height: 64,
                width: 150,
                objectFit: 'contain',
                objectPosition: 'right center',
              }}
            />
          )}
          {String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
        </span>
      </div>
      <div
        style={{
          flex: 1,
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          opacity: enter * exit,
          transform: `translateY(${(1 - enter) * 30}px)`,
        }}
      >
        <div
          style={{
            fontSize: 20,
            letterSpacing: 5,
            color: inkAccent,
            marginBottom: 25,
            textTransform: 'uppercase',
          }}
        >
          {scene.kind === 'intro'
            ? 'AN APP WALKTHROUGH'
            : scene.kind === 'outro'
              ? 'THE TAKEAWAY'
              : `CHAPTER ${String(index).padStart(2, '0')}`}
        </div>
        <h1
          style={{
            fontSize:
              scene.kind === 'code' || scene.kind === 'demo'
                ? portrait
                  ? 54
                  : 62
                : portrait
                  ? 84
                  : 106,
            lineHeight: 1.07,
            letterSpacing: -3,
            margin: '0 0 38px',
            maxWidth: 1400,
            whiteSpace: 'pre-line',
          }}
        >
          {scene.title}
        </h1>
        {scene.kind === 'demo' && scene.image ? (
          <div
            style={{
              border: `1px solid ${p.line}`,
              borderRadius: 18,
              overflow: 'hidden',
              background: p.panel,
              boxShadow: '0 24px 80px #00000020',
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <Img
              src={scene.image}
              style={{ width: '100%', maxHeight: portrait ? 650 : 480, objectFit: 'contain' }}
            />
          </div>
        ) : scene.kind === 'code' && scene.code ? (
          <div
            style={{
              background: p.panel,
              border: `1px solid ${p.line}`,
              borderRadius: 20,
              boxShadow: '0 24px 80px #00000020',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '22px 30px',
                borderBottom: `1px solid ${p.line}`,
                fontSize: 22,
                color: p.muted,
              }}
            >
              {['#e59181', '#e9ce89', '#a8c995'].map((c) => (
                <span
                  key={c}
                  style={{ width: 12, height: 12, borderRadius: '50%', background: c }}
                />
              ))}
              <span style={{ marginLeft: 18 }}>{scene.file || 'Project notes'}</span>
            </div>
            <pre
              style={{
                fontSize: portrait ? 20 : 27,
                lineHeight: 1.4,
                margin: 0,
                padding: '26px 30px',
                overflow: 'hidden',
              }}
            >
              <Code code={scene.code} color={inkAccent} />
            </pre>
          </div>
        ) : (
          <>
            <div style={{ width: 84, height: 5, background: style.accent, marginBottom: 36 }} />
            <p
              style={{
                fontSize: portrait ? 32 : 38,
                lineHeight: 1.5,
                color: p.muted,
                maxWidth: 1250,
                margin: 0,
              }}
            >
              {scene.narration.slice(0, 380)}
            </p>
          </>
        )}
      </div>
      {style.captions && (scene.kind === 'code' || scene.kind === 'demo') && (
        <div
          style={{
            position: 'relative',
            marginTop: 24,
            padding: '20px 28px',
            borderLeft: `3px solid ${style.accent}`,
            background: p.panel,
            fontSize: portrait ? 26 : 28,
            lineHeight: 1.5,
            color: p.text,
          }}
        >
          {captionAt(scene.narration, progress)}
        </div>
      )}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: 28,
          fontSize: 18,
          color: p.muted,
          letterSpacing: 2,
        }}
      >
        <span>LEARN. BUILD. UNDERSTAND.</span>
        <span>{scene.duration}s</span>
      </div>
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          height: 5,
          width: `${((index + progress) / count) * 100}%`,
          background: style.accent,
        }}
      />
    </AbsoluteFill>
  );
}
function RecordedScene({
  scene,
  index,
  count,
  style,
}: {
  scene: Scene;
  index: number;
  count: number;
  style: VideoStyle;
}) {
  const frame = useCurrentFrame();
  const { fps, height, width } = useVideoConfig();
  const p = {
    ...palettes[style.theme],
    ...(style.background ? { bg: style.background } : {}),
    ...(style.textColor ? { text: style.textColor } : {}),
  };
  const video = scene.video!;
  const layout = style.walkthroughLayout || 'spotlight',
    minimal = layout === 'minimal',
    portrait = height > width;
  const clipFrames = Math.max(1, Math.floor(video.duration * fps));
  const opacity = interpolate(frame, [0, Math.min(10, fps / 3)], [0, 1], {
    extrapolateRight: 'clamp',
  });
  if (layout === 'editorial')
    return <EditorialScene scene={scene} index={index} count={count} style={style} palette={p} />;
  return (
    <AbsoluteFill
      style={{
        background: p.bg,
        color: p.text,
        fontFamily: style.font === 'mono' ? 'monospace' : 'Arial, Helvetica, sans-serif',
        overflow: 'hidden',
      }}
    >
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(circle at 80% 15%,${style.accent}16,transparent 60%)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: minimal
            ? 0
            : portrait
              ? layout === 'studio'
                ? '230px 45px 230px'
                : '160px 45px 200px'
              : layout === 'studio'
                ? '225px 88px 180px'
                : '160px 64px 160px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          opacity,
          overflow: 'hidden',
          borderRadius: minimal ? 0 : (style.cornerRadius ?? 22),
          background: style.theme === 'paper' ? '#ffffff' : '#080d0a',
          boxShadow: minimal ? 'none' : '0 20px 90px #00000040',
          border: minimal ? 'none' : `1px solid ${p.line}`,
        }}
      >
        <Freeze frame={clipFrames - 1} active={frame >= clipFrames}>
          <OffthreadVideo
            src={video.src || ''}
            trimBefore={Math.floor(video.start * fps)}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
        </Freeze>
      </div>
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          padding: portrait ? '38px 45px' : '34px 64px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: minimal ? 'linear-gradient(#000000b0,transparent)' : 'transparent',
          color: minimal ? 'white' : p.text,
        }}
      >
        <div style={{ display: 'flex', gap: 20, alignItems: 'center' }}>
          {style.logo && style.logoPosition !== 'right' ? (
            <Img src={style.logo} style={{ width: 130, height: 50, objectFit: 'contain' }} />
          ) : (
            <span style={{ width: 12, height: 35, borderRadius: 4, background: style.accent }} />
          )}
          <div>
            <div style={{ fontSize: 16, letterSpacing: 3, opacity: 0.7, marginBottom: 7 }}>
              {style.brand || 'APP WALKTHROUGH'}
            </div>
            <div
              style={{
                fontSize: layout === 'studio' ? (portrait ? 38 : 48) : portrait ? 28 : 34,
                fontWeight: 600,
                letterSpacing: -0.6,
              }}
            >
              {scene.title}
            </div>
          </div>
        </div>
        {style.logo && style.logoPosition === 'right' && (
          <Img src={style.logo} style={{ width: 130, height: 50, objectFit: 'contain' }} />
        )}
        {style.showStepNumbers !== false && (
          <span
            style={{
              fontSize: 17,
              letterSpacing: 2,
              background: minimal ? '#00000060' : p.panel,
              padding: '12px 16px',
              borderRadius: 8,
            }}
          >
            STEP {String(Math.max(1, index)).padStart(2, '0')} /{' '}
            {String(Math.max(1, count - 2)).padStart(2, '0')}
          </span>
        )}
      </div>
      {style.captions && (
        <div
          style={{
            position: 'absolute',
            bottom: portrait ? 60 : 42,
            left: portrait ? 45 : 100,
            right: portrait ? 45 : 100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              maxWidth: 1500,
              padding: '20px 30px',
              borderRadius: 12,
              background: minimal ? '#111b15e8' : p.panel,
              borderLeft: `4px solid ${style.accent}`,
              color: minimal ? '#f2f5ed' : p.text,
              fontSize: portrait ? 28 : 30,
              lineHeight: 1.5,
              textAlign: 'center',
              boxShadow: '0 6px 30px #00000012',
            }}
          >
            {captionAt(scene.narration, narrationProgress(scene, frame, fps))}
          </div>
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          height: 4,
          width: `${Math.min(100, (frame / (scene.duration * fps)) * 100)}%`,
          background: style.accent,
        }}
      />
    </AbsoluteFill>
  );
}
function captionAt(text: string, progress: number) {
  const words = text.split(/\s+/);
  const groups = Array.from({ length: Math.ceil(words.length / 22) }, (_, i) =>
    words.slice(i * 22, i * 22 + 22).join(' '),
  );
  return groups[Math.min(groups.length - 1, Math.floor(progress * groups.length))] || text;
}
export function Tutorial({ plan, style }: TutorialProps) {
  let from = 0;
  return (
    <AbsoluteFill>
      <Soundtrack plan={plan} settings={style.sound} />
      {plan.scenes.map((scene, index) => {
        const start = from;
        from += scene.duration * style.fps;
        return (
          <Sequence key={scene.id} from={start} durationInFrames={scene.duration * style.fps}>
            <Slide scene={scene} index={index} count={plan.scenes.length} style={style} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
