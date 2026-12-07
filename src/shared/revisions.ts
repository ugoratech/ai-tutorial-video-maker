import { z } from 'zod';
import { documentSchema, defaultSound, type TutorialDocument } from './types';
export const revisionRequestSchema = z.object({
  document: documentSchema,
  instruction: z.string().trim().min(3).max(3000),
  sceneId: z.string().max(100).nullable(),
  mode: z.enum(['edit', 'record']),
});
export type RevisionRequest = z.infer<typeof revisionRequestSchema>;
const nullableColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .nullable();
export const revisionPatchSchema = z.object({
  summary: z.string().min(1).max(1000),
  requiresRecording: z.boolean(),
  title: z.string().min(1).max(120).nullable(),
  summaryText: z.string().max(600).nullable(),
  scenes: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        title: z.string().min(1).max(100).nullable(),
        narration: z.string().min(1).max(900).nullable(),
        duration: z.number().int().min(4).max(60).nullable(),
      }),
    )
    .max(20),
  style: z.object({
    walkthroughLayout: z.enum(['spotlight', 'studio', 'minimal', 'editorial']).nullable(),
    theme: z.enum(['midnight', 'paper', 'forest']).nullable(),
    accent: nullableColor,
    background: nullableColor,
    textColor: nullableColor,
    format: z.enum(['landscape', 'portrait', 'square']).nullable(),
    captions: z.boolean().nullable(),
    musicPreset: z.enum(['none', 'ambient', 'pulse']).nullable(),
    musicVolume: z.number().min(0).max(1).nullable(),
    transition: z.enum(['none', 'soft', 'chime']).nullable(),
  }),
});
export type RevisionPatch = z.infer<typeof revisionPatchSchema>;
export type RevisionResult = {
  document: TutorialDocument;
  summary: string;
  changes: string[];
  requiresRecording: boolean;
  method: 'local' | 'ai' | 'recording';
};
export function blankPatch(summary: string): RevisionPatch {
  return {
    summary,
    requiresRecording: false,
    title: null,
    summaryText: null,
    scenes: [],
    style: {
      walkthroughLayout: null,
      theme: null,
      accent: null,
      background: null,
      textColor: null,
      format: null,
      captions: null,
      musicPreset: null,
      musicVolume: null,
      transition: null,
    },
  };
}
export function applyRevision(
  request: RevisionRequest,
  patch: RevisionPatch,
  method: 'local' | 'ai',
): RevisionResult {
  const original = request.document;
  if (patch.requiresRecording)
    return {
      document: original,
      summary: patch.summary,
      changes: [],
      requiresRecording: true,
      method,
    };
  const doc = structuredClone(original);
  if (
    request.sceneId &&
    ((patch.title !== null && patch.title !== doc.plan.title) ||
      (patch.summaryText !== null && patch.summaryText !== doc.plan.summary))
  )
    throw new Error('A chapter-scoped edit cannot change the tutorial title or summary.');
  const changes: string[] = [];
  const seen = new Set<string>();
  if (request.sceneId && !doc.plan.scenes.some((s) => s.id === request.sceneId))
    throw new Error('The selected chapter no longer exists.');
  for (const edit of patch.scenes) {
    if (seen.has(edit.id)) throw new Error('A chapter was edited more than once.');
    seen.add(edit.id);
    if (request.sceneId && edit.id !== request.sceneId)
      throw new Error('The revision attempted to change an unselected chapter.');
    const scene = doc.plan.scenes.find((s) => s.id === edit.id);
    if (!scene) throw new Error('The revision referenced an unknown chapter.');
    for (const key of ['title', 'narration', 'duration'] as const) {
      const value = edit[key];
      if (value === null || value === scene[key]) continue;
      if (key === 'duration') {
        scene.duration = value as number;
        changes.push(`${scene.title}: timing → ${value}s (footage reused).`);
      } else if (key === 'title') {
        changes.push(`Rename “${scene.title}” → “${value}”.`);
        scene.title = value as string;
      } else {
        scene.narration = value as string;
        changes.push(`Update captions for “${scene.title}”.`);
        if (scene.voiceover)
          changes.push(`Replace the voice-over for “${scene.title}” to match the updated script.`);
      }
    }
  }
  if (patch.title !== null && patch.title !== doc.plan.title) {
    doc.plan.title = patch.title;
    changes.push('Update the tutorial title.');
  }
  if (patch.summaryText !== null && patch.summaryText !== doc.plan.summary) {
    doc.plan.summary = patch.summaryText;
    changes.push('Update the tutorial summary.');
  }
  for (const key of [
    'walkthroughLayout',
    'theme',
    'accent',
    'background',
    'textColor',
    'format',
    'captions',
  ] as const) {
    const value = patch.style[key];
    if (value === null || value === doc.style[key]) continue;
    if (key === 'theme') {
      doc.style.background = undefined;
      doc.style.textColor = undefined;
    }
    Object.assign(doc.style, { [key]: value });
    changes.push(`Set ${key === 'walkthroughLayout' ? 'layout' : key} to ${value}.`);
  }
  for (const key of ['musicPreset', 'musicVolume', 'transition'] as const) {
    const value = patch.style[key];
    if (value === null) continue;
    const sound = doc.style.sound || structuredClone(defaultSound);
    if (sound[key] === value) continue;
    doc.style.sound = { ...sound, [key]: value };
    changes.push(
      `Set ${key === 'musicPreset' ? 'background music' : key === 'musicVolume' ? 'music volume' : 'transition sound'} to ${value}.`,
    );
  }
  if (changes.length)
    doc.revisions = [
      ...(doc.revisions || []),
      {
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        instruction: request.instruction,
        summary: patch.summary,
        mode: 'edit' as const,
        sceneId: request.sceneId,
      },
    ].slice(-20);
  return {
    document: documentSchema.parse(doc),
    summary: patch.summary,
    changes,
    requiresRecording: false,
    method,
  };
}
export function localRevision(request: RevisionRequest): RevisionResult | null {
  if (request.mode !== 'edit') return null;
  const raw = request.instruction.trim();
  const input = raw.replace(/[.!]$/, '').trim();
  const patch = blankPatch(
    'Updated locally. Existing footage is reused; no AI request or recording was needed.',
  );
  if (
    /^(?:use|switch to)(?: the)? (?:editorial(?: split)?|split(?: screen)?)(?: layout)?$/i.test(
      input,
    )
  )
    patch.style.walkthroughLayout = 'editorial';
  else if (/^(?:hide|turn off|disable) (?:the )?captions$/i.test(input))
    patch.style.captions = false;
  else if (/^(?:show|turn on|enable) (?:the )?captions$/i.test(input)) patch.style.captions = true;
  else if (/^(?:remove|turn off|disable)(?: the)? (?:background )?music$/i.test(input))
    patch.style.musicPreset = 'none';
  else if (/^(?:add|use|enable)(?: some)? (?:soft|ambient)(?: background)? music$/i.test(input))
    patch.style.musicPreset = 'ambient';
  else {
    const timing = input.match(
      /^(?:make|set)(?: this| it| the chapter)?(?: to)? (\d+)\s*(?:s|seconds)(?: long)?$/i,
    );
    const rename = raw.match(
      /^(?:rename(?: this| it| the chapter)? to|set (?:the )?title to) ["“]?(.+?)["”]?$/i,
    );
    const caption = raw.match(/^set (?:the )?caption(?:s)? to ["“]?(.+?)["”]?$/i);
    if (!request.sceneId || (!timing && !rename && !caption)) return null;
    patch.scenes = [
      {
        id: request.sceneId,
        title: rename?.[1] || null,
        narration: caption?.[1] || null,
        duration: timing ? Number(timing[1]) : null,
      },
    ];
  }
  return applyRevision(request, revisionPatchSchema.parse(patch), 'local');
}
export function revisionContext(request: RevisionRequest) {
  const doc = request.document;
  const targets = doc.plan.scenes.filter((s) => !request.sceneId || s.id === request.sceneId);
  return {
    title: doc.plan.title,
    summary: doc.plan.summary,
    scope: request.sceneId || 'all',
    outline: doc.plan.scenes.map((s) => ({
      id: s.id,
      title: s.title,
      duration: s.duration,
      hasRecording: !!s.video,
    })),
    chapters: targets.map((s) => ({
      id: s.id,
      title: s.title,
      narration: s.narration,
      duration: s.duration,
      recordedDuration: s.video?.duration,
      hasRecording: !!s.video,
      hasVoiceover: !!s.voiceover,
    })),
    style: {
      theme: doc.style.theme,
      accent: doc.style.accent,
      background: doc.style.background,
      textColor: doc.style.textColor,
      format: doc.style.format,
      walkthroughLayout: doc.style.walkthroughLayout,
      captions: doc.style.captions,
      sound: doc.style.sound
        ? {
            musicPreset: doc.style.sound.musicPreset,
            musicVolume: doc.style.sound.musicVolume,
            transition: doc.style.sound.transition,
          }
        : undefined,
    },
    recentChanges: doc.revisions
      ?.slice(-3)
      .map((r) => ({ instruction: r.instruction, summary: r.summary })),
  };
}
export function mergeRecordedRevision(
  request: RevisionRequest,
  recorded: TutorialDocument['plan'],
): RevisionResult {
  const doc = structuredClone(request.document);
  const clips: TutorialDocument['plan']['scenes'] = recorded.scenes
    .filter((s) => s.video)
    .map((s) => ({ ...s, id: crypto.randomUUID() }));
  if (!clips.length) throw new Error('The follow-up produced no recorded chapters.');
  if (request.sceneId) {
    const index = doc.plan.scenes.findIndex((s) => s.id === request.sceneId);
    if (index < 0) throw new Error('The selected chapter no longer exists.');
    clips[0].id = request.sceneId;
    doc.plan.scenes.splice(index, 1, ...clips);
  } else {
    const index = doc.plan.scenes.findIndex((s) => s.kind === 'outro');
    doc.plan.scenes.splice(index < 0 ? doc.plan.scenes.length : index, 0, ...clips);
  }
  if (doc.plan.scenes.length > 20)
    throw new Error('The follow-up would exceed 20 chapters. Remove a chapter before adding more.');
  const summary = request.sceneId
    ? `Re-recorded the selected chapter with ${clips.length} new clip(s). Other footage was reused.`
    : `Added ${clips.length} recorded chapter(s) before the closing screen. Existing footage was reused.`;
  doc.revisions = [
    ...(doc.revisions || []),
    {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      instruction: request.instruction,
      summary,
      mode: 'record' as const,
      sceneId: request.sceneId,
    },
  ].slice(-20);
  return {
    document: documentSchema.parse(doc),
    summary,
    changes: [summary],
    requiresRecording: false,
    method: 'recording',
  };
}
