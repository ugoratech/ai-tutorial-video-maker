import { narrationProgress } from '../shared/voiceover';
import {
  AbsoluteFill,
  Freeze,
  Img,
  OffthreadVideo,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { Scene, VideoStyle } from '../shared/types';
export function EditorialScene({
  scene,
  index,
  count,
  style,
  palette: p,
}: {
  scene: Scene;
  index: number;
  count: number;
  style: VideoStyle;
  palette: { bg: string; panel: string; text: string; muted: string; line: string };
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const portrait = height > width,
    wide = width / height > 1.3;
  const margin = wide ? 72 : 48,
    gap = wide ? 68 : 32;
  const available = width - margin * 2 - gap;
  const textWidth = available * (portrait ? 0.43 : 0.42);
  const videoLeft = margin + textWidth + gap;
  const paneWidth = width - margin - videoLeft;
  const paneHeight = height - 216;
  const ratio =
    scene.video?.width && scene.video.height ? scene.video.width / scene.video.height : 16 / 9;
  const frameWidth = Math.min(paneWidth, (paneHeight - 52) * ratio);
  const frameHeight = frameWidth / ratio + 52;
  const enter = spring({ frame, fps, config: { damping: 200, stiffness: 140 } });
  const words = scene.narration.split(/\s+/);
  const groupSize = portrait ? 24 : wide ? 42 : 30;
  const groups = Array.from({ length: Math.max(1, Math.ceil(words.length / groupSize)) }, (_, i) =>
    words.slice(i * groupSize, (i + 1) * groupSize).join(' '),
  );
  const progress = frame / (scene.duration * fps);
  const paragraph =
    groups[
      Math.min(groups.length - 1, Math.floor(narrationProgress(scene, frame, fps) * groups.length))
    ];
  const clipFrames = Math.max(1, Math.floor(scene.video!.duration * fps));
  const scale = style.editorialTextScale ?? 1;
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
          backgroundImage: `radial-gradient(ellipse at 95% 30%,${style.accent}20,transparent 60%)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 44,
          left: margin,
          right: margin,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 24,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            fontSize: wide ? 20 : 18,
            letterSpacing: 4,
            color: p.muted,
          }}
        >
          {style.logo && style.logoPosition !== 'right' ? (
            <Img src={style.logo} style={{ width: 110, height: 44, objectFit: 'contain' }} />
          ) : (
            <span style={{ width: 12, height: 30, background: style.accent, borderRadius: 5 }} />
          )}
          {style.brand || 'TUTORIAL STUDIO'}
        </div>
        {style.logo && style.logoPosition === 'right' && (
          <Img src={style.logo} style={{ width: 140, height: 48, objectFit: 'contain' }} />
        )}
      </div>
      <div
        style={{
          position: 'absolute',
          left: margin,
          top: 138,
          bottom: 80,
          width: textWidth,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          opacity: enter,
          transform: `translateY(${(1 - enter) * 18}px)`,
        }}
      >
        {style.showStepNumbers !== false && (
          <div
            style={{
              fontSize: wide ? 18 : 16,
              letterSpacing: 3,
              fontWeight: 700,
              color: p.text,
              marginBottom: 30,
              display: 'flex',
              alignItems: 'center',
              gap: 14,
            }}
          >
            <span style={{ width: 32, height: 3, background: style.accent }} />
            STEP {String(Math.max(1, index)).padStart(2, '0')} /{' '}
            {String(Math.max(1, count - 2)).padStart(2, '0')}
          </div>
        )}
        <div
          style={{
            fontSize: wide ? (scene.title.length > 65 ? 46 : 56) : portrait ? 38 : 40,
            fontWeight: 700,
            lineHeight: 1.12,
            letterSpacing: -1.6,
            overflowWrap: 'anywhere',
          }}
        >
          {scene.title}
        </div>
        <div
          style={{
            width: 56,
            height: 4,
            borderRadius: 4,
            background: style.accent,
            margin: '32px 0',
          }}
        />
        {style.captions && (
          <div
            style={{
              fontSize: (wide ? 34 : portrait ? 30 : 28) * scale,
              lineHeight: 1.48,
              letterSpacing: -0.3,
              overflowWrap: 'anywhere',
            }}
          >
            {paragraph}
          </div>
        )}
        {groups.length > 1 && style.captions && (
          <div style={{ display: 'flex', gap: 7, marginTop: 30 }}>
            {groups.map((_, i) => (
              <div
                key={i}
                style={{
                  height: 4,
                  width: 24,
                  borderRadius: 4,
                  background:
                    Math.floor(narrationProgress(scene, frame, fps) * groups.length) === i
                      ? style.accent
                      : p.line,
                }}
              />
            ))}
          </div>
        )}
      </div>
      <div
        style={{
          position: 'absolute',
          left: videoLeft + (paneWidth - frameWidth) / 2,
          top: 136 + (paneHeight - frameHeight) / 2,
          width: frameWidth,
          height: frameHeight,
          display: 'flex',
          flexDirection: 'column',
          borderRadius: style.cornerRadius ?? 28,
          border: `1px solid ${p.line}`,
          background: p.panel,
          boxShadow: '0 24px 80px #102B4620',
          overflow: 'hidden',
          opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' }),
        }}
      >
        <div
          style={{
            height: 52,
            flexShrink: 0,
            padding: '0 20px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            borderBottom: `1px solid ${p.line}`,
            fontSize: 12,
            letterSpacing: 2,
            color: p.muted,
          }}
        >
          <span style={{ height: 6, width: 6, borderRadius: '50%', background: style.accent }} />
          APP WALKTHROUGH
        </div>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Freeze frame={clipFrames - 1} active={frame >= clipFrames}>
            <OffthreadVideo
              src={scene.video!.src || ''}
              trimBefore={Math.floor(scene.video!.start * fps)}
              muted
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </Freeze>
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          height: 4,
          width: `${Math.min(100, progress * 100)}%`,
          background: style.accent,
        }}
      />
    </AbsoluteFill>
  );
}
