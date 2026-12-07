import { z } from 'zod';
import type { Plan, TutorialDocument, VideoStyle } from './types';
import { neuralVoices, voiceIssue, voiceLength } from './voiceover';
import { codeIsRequested } from './walkthrough';
export const productionSchema = z.object({
  preset: z.enum(['quick', 'guided', 'detailed']),
  audience: z.string().trim().min(1).max(160),
  targetSeconds: z.number().int().min(20).max(600),
  narration: z.enum(['captions', 'ai']),
  voice: z.enum(neuralVoices.map((v) => v.id)),
  subtitles: z.boolean(),
});
export type ProductionSettings = z.infer<typeof productionSchema>;
export const defaultProduction: ProductionSettings = {
  preset: 'guided',
  audience: 'New users',
  targetSeconds: 90,
  narration: 'captions',
  voice: 'af_heart',
  subtitles: true,
};
export const productionPresets = {
  quick: { label: 'Quick guide', seconds: 45, detail: 'One task, only the essential steps.' },
  guided: {
    label: 'Guided tutorial',
    seconds: 90,
    detail: 'Explain each action and confirm the outcome.',
  },
  detailed: {
    label: 'In-depth walkthrough',
    seconds: 180,
    detail: 'More context and relevant feature details.',
  },
} as const;
export const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
export const readingSeconds = (text: string) => Math.ceil((words(text) / 145) * 60 + 1);
export function targetDuration(prompt: string, settings: ProductionSettings) {
  const match =
    prompt.match(
      /(?:duration|approximately|about|around|roughly|length)[\s:=-]{0,12}(\d{1,3})(?:\s*[–—-]\s*(\d{1,3}))?\s*(seconds?|secs?|s\b|minutes?|mins?)/i,
    ) ||
    prompt.match(
      /\b(\d{1,3})(?:\s*[–—-]\s*(\d{1,3}))?\s*(seconds?|secs?|s\b|minutes?|mins?)[ -]+(?:tutorial|video|walkthrough)/i,
    );
  return match
    ? Math.max(
        20,
        Math.min(
          600,
          ((Number(match[1]) + Number(match[2] || match[1])) / 2) *
            (match[3].toLowerCase().startsWith('m') ? 60 : 1),
        ),
      )
    : settings.targetSeconds;
}
export function productionDirection(settings: ProductionSettings) {
  return `PRODUCTION BRIEF: ${JSON.stringify(settings)}.
Aim for approximately ${settings.targetSeconds} seconds, but explicit duration, format, sequence and other requirements in the user's prompt take precedence. Actual interactions and a verified outcome matter more than an exact length: never skip required steps, accelerate interactions or add irrelevant chapters to hit a time target. For ${settings.preset} delivery, address ${JSON.stringify(settings.audience)} directly with plain, concise language. Open with the learning outcome in 8–14 words, then demonstrate one logical task per chapter, and end with a short, truthful recap. Use action-led titles and present-tense instructions. Explain what to do and what to look for, avoid filler, repeated introductions and implementation jargon. Budget narration for a comfortable 130–160 words per minute with brief reading pauses. Each chapter should include its necessary navigation, action and meaningful visible result. Keep captions and voice-over free of credentials. Any task stopped at a draft must be described as a draft in the outro. Preserve the current app session. Do not add artificial success screens or fabricate actions.`;
}
// Only extend timing. Existing recorded actions, media, scripts and user styling stay intact.
export function fitNarrationTiming(plan: Plan): Plan {
  return {
    ...plan,
    scenes: plan.scenes.map((s) => {
      const v = s.voiceover;
      const minimum =
        v && !v.muted && v.script.trim() === s.narration.trim()
          ? Math.ceil(v.offset + voiceLength(v) + 0.25)
          : readingSeconds(s.narration);
      return { ...s, duration: Math.min(60, Math.max(s.duration, minimum)) };
    }),
  };
}
export type QualityIssue = {
  id: string;
  level: 'error' | 'review';
  title: string;
  detail: string;
  sceneId?: string;
  fix?: 'timing' | 'contrast' | 'captions' | 'mix';
};
function luminance(hex: string) {
  const rgb = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
export function contrastRatio(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function textPalette(style: VideoStyle) {
  const palette =
    style.theme === 'paper'
      ? { bg: '#f0efe9', text: '#18251c' }
      : style.theme === 'forest'
        ? { bg: '#142d28', text: '#f1f4e7' }
        : { bg: '#101713', text: '#f0f3ed' };
  return { background: style.background || palette.bg, text: style.textColor || palette.text };
}
export function qualityReview(doc: TutorialDocument): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const settings = doc.production || defaultProduction;
  const scenes = doc.plan.scenes;
  const voiceScenes = scenes.filter((s) => s.voiceover && !s.voiceover.muted);
  for (const s of scenes) {
    const issue = voiceIssue(s);
    if (issue)
      issues.push({
        id: `voice-${s.id}`,
        level: 'error',
        title: `Narration: ${s.title}`,
        detail: issue,
        sceneId: s.id,
        fix:
          issue.includes('exceeds') && s.voiceover!.offset + voiceLength(s.voiceover!) <= 59.75
            ? 'timing'
            : undefined,
      });
    const seconds =
      s.voiceover && !s.voiceover.muted && !issue ? voiceLength(s.voiceover) : s.duration;
    if ((words(s.narration) / seconds) * 60 > 185)
      issues.push({
        id: `reading-${s.id}`,
        level: 'review',
        title: `Fast script: ${s.title}`,
        detail: 'The script exceeds 185 words per minute. Shorten it or allow more reading time.',
        sceneId: s.id,
        fix: !s.voiceover && readingSeconds(s.narration) <= 60 ? 'timing' : undefined,
      });
    if (s.video && s.duration - s.video.duration > 7 && !s.voiceover)
      issues.push({
        id: `hold-${s.id}`,
        level: 'review',
        title: `Long still ending: ${s.title}`,
        detail: `The final recorded frame is held for about ${Math.round(s.duration - s.video.duration)} seconds. Preview it and shorten the scene if the pause is unnecessary.`,
        sceneId: s.id,
      });
    if (s.video?.width && s.video.height && Math.min(s.video.width, s.video.height) < 480)
      issues.push({
        id: `resolution-${s.id}`,
        level: 'review',
        title: `Small recording: ${s.title}`,
        detail:
          'The source recording is below 480 pixels on its short edge. A larger simulator or browser recording may look sharper.',
        sceneId: s.id,
      });
    if (s.title.length > 65)
      issues.push({
        id: `title-${s.id}`,
        level: 'review',
        title: `Long title: ${s.title}`,
        detail: 'Consider a shorter action-led heading for easier reading on small screens.',
        sceneId: s.id,
      });
  }
  if (!scenes.some((s) => s.video))
    issues.push({
      id: 'footage',
      level: 'review',
      title: 'No app recording',
      detail:
        'This storyboard contains no app recording. Check that it demonstrates the requested process.',
    });
  if (scenes.some((s) => s.kind === 'code') && !codeIsRequested(doc.prompt))
    issues.push({
      id: 'code',
      level: 'review',
      title: 'Review source-code scenes',
      detail:
        'The prompt does not explicitly request code. Confirm these scenes belong in this tutorial.',
    });
  if (!doc.style.captions)
    issues.push({
      id: 'captions',
      level: 'review',
      title: 'Captions are off',
      detail: 'Enable captions so viewers can follow instructions with the sound off.',
      fix: 'captions',
    });
  const palette = textPalette(doc.style);
  if (contrastRatio(palette.background, palette.text) < 4.5)
    issues.push({
      id: 'contrast',
      level: 'review',
      title: 'Low text contrast',
      detail:
        'The selected text and background are difficult to distinguish. Improve contrast for readable titles and instructions.',
      fix: 'contrast',
    });
  if (
    voiceScenes.length &&
    (doc.style.sound?.musicVolume || 0) > 0.25 &&
    doc.style.sound?.musicPreset !== 'none'
  )
    issues.push({
      id: 'mix',
      level: 'review',
      title: 'Music may compete with narration',
      detail: 'Lower the music bed. Automatic ducking is also applied during speech.',
      fix: 'mix',
    });
  if (settings.narration === 'ai') {
    const missing = scenes.filter((s) => !s.voiceover || s.voiceover.muted);
    if (missing.length)
      issues.push({
        id: 'missing-voice',
        level: 'review',
        title: `${missing.length} scene${missing.length === 1 ? ' needs' : 's need'} narration`,
        detail:
          'Generate missing voices in the Voice-over studio, or choose captions-only delivery.',
      });
  }
  const duration = scenes.reduce((sum, s) => sum + s.duration, 0),
    target = targetDuration(doc.prompt, settings);
  if (duration > target * 1.4 + 10 || duration < target * 0.55)
    issues.push({
      id: 'duration',
      level: 'review',
      title: 'Review the total running time',
      detail: `The tutorial is ${duration}s; the brief aims for about ${target}s. Keep the complete task and adjust pacing if needed.`,
    });
  return issues;
}
export function fixProduction(
  doc: TutorialDocument,
  fix: NonNullable<QualityIssue['fix']>,
  sceneId?: string,
): TutorialDocument {
  const next = structuredClone(doc);
  if (fix === 'timing') {
    const fitted = fitNarrationTiming(next.plan);
    next.plan = {
      ...next.plan,
      scenes: next.plan.scenes.map((scene, i) =>
        !sceneId || scene.id === sceneId ? fitted.scenes[i] : scene,
      ),
    };
  }
  if (fix === 'captions') next.style.captions = true;
  if (fix === 'contrast') {
    const { background } = textPalette(next.style);
    next.style.textColor =
      contrastRatio(background, '#102B46') >= 4.5
        ? '#102B46'
        : contrastRatio(background, '#FFFFFF') >= 4.5
          ? '#FFFFFF'
          : '#000000';
  }
  if (fix === 'mix' && next.style.sound) next.style.sound.musicVolume = 0.12;
  return next;
}
export function subtitleCues(plan: Plan) {
  let boundary = 0;
  return plan.scenes.flatMap((scene) => {
    const at = boundary;
    boundary += scene.duration;
    const voice = scene.voiceover;
    const spoken = voice && !voice.muted && !voiceIssue(scene);
    const start = at + (spoken ? voice.offset : 0),
      length = spoken ? voiceLength(voice) : scene.duration;
    const tokens = scene.narration.trim().split(/\s+/).filter(Boolean);
    const groups = Array.from({ length: Math.ceil(tokens.length / 14) }, (_, i) =>
      tokens.slice(i * 14, (i + 1) * 14).join(' '),
    );
    return groups.map((text, i) => ({
      start: start + (i / groups.length) * length,
      end: start + ((i + 1) / groups.length) * length,
      text: text.replace(/[\r\n]+/g, ' '),
    }));
  });
}
export function subtitlesSrt(plan: Plan) {
  const stamp = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
  };
  return subtitleCues(plan)
    .map((cue, i) => `${i + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`)
    .join('\n');
}

export function productionFromPrompt(
  prompt: string,
  settings: ProductionSettings,
): ProductionSettings {
  if (/\b(?:no|without|disable)\s+(?:ai\s+)?(?:voice[- ]?over|narration)\b/i.test(prompt))
    return { ...settings, narration: 'captions' };
  if (
    /\b(?:include|add|generate|with)\s+(?:an?\s+)?(?:(?:ai|professional)\s+)?voice[- ]?over\b/i.test(
      prompt,
    )
  )
    return { ...settings, narration: 'ai' };
  return settings;
}
export function presentationFromPrompt(prompt: string, style: VideoStyle): VideoStyle {
  const next = { ...style };
  if (
    /\b1080\s*[×x]\s*1920\b|\b(?:vertical|portrait)(?:\s+(?:mobile|tutorial|walkthrough))?\s+video\b|\b(?:video\s+)?(?:format|orientation)\s*[:=-]?\s*(?:vertical|portrait)\b/i.test(
      prompt,
    )
  )
    next.format = 'portrait';
  else if (
    /\b1920\s*[×x]\s*1080\b|\b(?:horizontal|landscape)(?:\s+(?:tutorial|walkthrough))?\s+video\b|\b(?:video\s+)?(?:format|orientation)\s*[:=-]?\s*(?:horizontal|landscape)\b/i.test(
      prompt,
    )
  )
    next.format = 'landscape';
  else if (/\b1080\s*[×x]\s*1080\b|\bsquare\s+video\b|\bformat\s*[:=-]?\s*square\b/i.test(prompt))
    next.format = 'square';
  const fps = prompt.match(/\b(?:frame rate|fps)\s*[:=]?\s*(24|30|60)\b|\b(24|30|60)\s*fps\b/i);
  if (fps) next.fps = Number(fps[1] || fps[2]) as VideoStyle['fps'];
  if (
    /\btext\s+(?:on\s+)?(?:the\s+)?left\b/i.test(prompt) &&
    /\b(?:video|walkthrough|app)\s+(?:on\s+)?(?:the\s+)?right\b/i.test(prompt)
  )
    next.walkthroughLayout = 'editorial';
  if (/\b(?:no|without|disable)\s+(?:background\s+)?music\b/i.test(prompt) && next.sound)
    next.sound = { ...next.sound, musicPreset: 'none' };
  return next;
}
