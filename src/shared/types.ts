import { z } from 'zod';
import { productionSchema } from './production';
export const imageDataSchema = z
  .string()
  .max(2800000)
  .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/);
export const audioAssetSchema = z.object({
  assetId: z.string().uuid(),
  src: z.string().max(500).optional(),
  name: z.string().min(1).max(200),
  duration: z.number().positive().max(3600),
});
export const soundSchema = z.object({
  musicPreset: z.enum(['none', 'ambient', 'pulse', 'custom']),
  music: audioAssetSchema.optional(),
  musicVolume: z.number().min(0).max(1),
  musicLoop: z.boolean(),
  fadeSeconds: z.number().min(0).max(10),
  transition: z.enum(['none', 'soft', 'chime']),
  effectsVolume: z.number().min(0).max(1),
  cues: z
    .array(
      z.object({
        id: z.string().uuid(),
        audio: audioAssetSchema,
        sceneId: z.string().min(1).max(100),
        at: z.number().min(0).max(60),
        volume: z.number().min(0).max(1),
      }),
    )
    .max(30),
});
export const voiceoverSchema = z
  .object({
    audio: audioAssetSchema,
    script: z.string().trim().min(1).max(900),
    source: z.enum(['ai', 'microphone', 'import']),
    voice: z.string().max(100).optional(),
    speed: z.number().min(0.75).max(1.5).optional(),
    volume: z.number().min(0).max(1),
    offset: z.number().min(0).max(59),
    trimStart: z.number().min(0).max(3600),
    trimEnd: z.number().positive().max(3600),
    muted: z.boolean(),
  })
  .refine((v) => v.trimEnd > v.trimStart && v.trimEnd <= v.audio.duration + 0.01, {
    message: 'Invalid voice-over trim.',
  });
export type Voiceover = z.infer<typeof voiceoverSchema>;
export const sceneSchema = z.object({
  voiceover: voiceoverSchema.optional(),
  id: z.string().min(1).max(100),
  kind: z.enum(['intro', 'code', 'chapter', 'demo', 'outro']),
  title: z.string().min(1).max(100),
  narration: z.string().min(1).max(900),
  file: z.string().max(300),
  code: z.string().max(5000),
  image: imageDataSchema.optional(),
  video: z
    .object({
      assetId: z.string().uuid(),
      src: z.string().max(500).optional(),
      start: z.number().min(0),
      duration: z.number().positive().max(600),
      width: z.number().int().positive().max(16384).optional(),
      height: z.number().int().positive().max(16384).optional(),
    })
    .optional(),
  steps: z
    .array(z.object({ label: z.string().max(200), at: z.number().min(0) }))
    .max(20)
    .optional(),
  duration: z.number().int().min(4).max(60),
});
export const planSchema = z
  .object({
    title: z.string().min(1).max(120),
    summary: z.string().max(600),
    scenes: z.array(sceneSchema).min(2).max(20),
  })
  .refine((plan) => new Set(plan.scenes.map((s) => s.id)).size === plan.scenes.length, {
    message: 'Every scene must have a unique id.',
  });
export const styleSchema = z.object({
  theme: z.enum(['midnight', 'paper', 'forest']),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  logo: imageDataSchema.optional(),
  logoPosition: z.enum(['left', 'right']).optional(),
  background: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  textColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  walkthroughLayout: z.enum(['spotlight', 'studio', 'minimal', 'editorial']).optional(),
  editorialTextScale: z.number().min(0.8).max(1.25).optional(),
  sound: soundSchema.optional(),
  showStepNumbers: z.boolean().optional(),
  cornerRadius: z.number().min(0).max(40).optional(),
  font: z.enum(['sans', 'mono']),
  brand: z.string().max(40),
  captions: z.boolean(),
  format: z.enum(['landscape', 'portrait', 'square']),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
});
export const documentSchema = z.object({
  version: z.literal(1),
  production: productionSchema.optional(),
  prompt: z.string().max(6000),
  projectName: z.string().max(200),
  plan: planSchema,
  style: styleSchema,
  revisions: z
    .array(
      z.object({
        id: z.string().uuid(),
        at: z.string().datetime(),
        instruction: z.string().max(3000),
        summary: z.string().max(1000),
        mode: z.enum(['edit', 'record']),
        sceneId: z.string().max(100).nullable(),
      }),
    )
    .max(20)
    .optional(),
});
export type Scene = z.infer<typeof sceneSchema>;
export type Plan = z.infer<typeof planSchema>;
export type VideoStyle = z.infer<typeof styleSchema>;
export type AudioAsset = z.infer<typeof audioAssetSchema>;
export type SoundSettings = z.infer<typeof soundSchema>;
export const defaultSound: SoundSettings = {
  musicPreset: 'none',
  musicVolume: 0.14,
  musicLoop: true,
  fadeSeconds: 1.5,
  transition: 'none',
  effectsVolume: 0.3,
  cues: [],
};
export type TutorialDocument = z.infer<typeof documentSchema>;
export type ProjectFile = { path: string; size: number };
export type Project = { name: string; root: string; files: ProjectFile[]; truncated: boolean };
export type SourceFile = { path: string; content: string };
export type RenderStatus = {
  phase: 'preparing' | 'rendering' | 'complete' | 'error' | 'cancelled';
  progress: number;
  message: string;
  output?: string;
};
export const defaultStyle: VideoStyle = {
  theme: 'paper',
  background: '#F1F7FC',
  textColor: '#102B46',
  accent: '#4DA6FF',
  logoPosition: 'right',
  walkthroughLayout: 'spotlight',
  showStepNumbers: true,
  cornerRadius: 28,
  font: 'sans',
  brand: 'TUTORIAL STUDIO',
  captions: true,
  format: 'portrait',
  fps: 30,
};
export const modernWalkthroughStyle = (style: VideoStyle): VideoStyle => ({
  ...defaultStyle,
  brand: style.brand,
  logo: style.logo,
  logoPosition: style.logoPosition ?? defaultStyle.logoPosition,
  format: style.format,
  fps: style.fps,
  sound: style.sound,
});
export const dimensions = (format: VideoStyle['format']) =>
  format === 'portrait'
    ? { width: 1080, height: 1920 }
    : format === 'square'
      ? { width: 1080, height: 1080 }
      : { width: 1920, height: 1080 };
export const totalFrames = (plan: Plan, fps: number) =>
  plan.scenes.reduce((sum, s) => sum + s.duration * fps, 0);
export type AgentProvider = 'codex' | 'gemini';
export type AgentConnection = {
  id: AgentProvider;
  name: string;
  installed: boolean;
  ready: boolean;
  status: 'connected' | 'sign-in' | 'missing' | 'session-found';
  version: string;
  detail: string;
};
export type AIConfig = {
  aiAvailable: boolean;
  provider: AgentProvider;
  model: string;
  connections: AgentConnection[];
};
export type ResearchEvent = {
  message: string;
  kind: 'search' | 'read' | 'runtime' | 'capture' | 'planning';
  file?: string;
};
export type RunnerStatus = {
  phase: 'stopped' | 'starting' | 'running' | 'error';
  url: string;
  logs: string;
  message: string;
};
export type RunOptions = { script: string; url: string };
export type RuntimeConfig = {
  scripts: { name: string; command: string }[];
  status: RunnerStatus;
  toolchain?: import('./walkthrough').Toolchain;
  framework?: string;
};
export type Capture = {
  id: string;
  image: string;
  url: string;
  title: string;
  text: string;
  links: { text: string; path: string }[];
};
export interface StudioAPI {
  researchPrompt(prompt: string): Promise<import('./prompt-research').PromptResearch>;
  generateVoice(input: { text: string; voice: string; speed: number }): Promise<AudioAsset>;
  cancelVoice(): Promise<void>;
  saveVoiceRecording(input: { samples: ArrayBuffer; sampleRate: number }): Promise<AudioAsset>;
  selectProject(): Promise<Project | null>;
  readFile(path: string): Promise<string>;
  generate(input: {
    prompt: string;
    useAI: boolean;
    production?: import('./production').ProductionSettings;
    run?: RunOptions;
    walkthrough?: import('./walkthrough').WalkthroughOptions;
  }): Promise<{ plan: Plan; mode: 'ai' | 'local'; filesRead?: string[]; warnings?: string[] }>;
  config(): Promise<AIConfig>;
  revise(
    input: import('./revisions').RevisionRequest & {
      walkthrough?: import('./walkthrough').WalkthroughOptions;
    },
  ): Promise<import('./revisions').RevisionResult>;
  selectAgent(provider: AgentProvider): Promise<AIConfig>;
  setupAgent(provider: AgentProvider): Promise<string>;
  locateAgent(provider: AgentProvider): Promise<AIConfig>;
  cancelGeneration(): Promise<void>;
  chooseLogo(): Promise<string | null>;
  chooseAudio(): Promise<AudioAsset | null>;
  runtimeConfig(): Promise<RuntimeConfig>;
  startProject(options: RunOptions): Promise<RunnerStatus>;
  stopProject(): Promise<void>;
  prepareWalkthrough(options: import('./walkthrough').WalkthroughOptions): Promise<RunnerStatus>;
  recordWalkthrough(input: {
    recipe: import('./walkthrough').LaunchRecipe;
    walkthrough: import('./walkthrough').Walkthrough;
    options: import('./walkthrough').WalkthroughOptions;
  }): Promise<Plan>;
  captureProject(route: string): Promise<Capture>;
  onResearch(callback: (event: ResearchEvent) => void): () => void;
  onRunner(callback: (status: RunnerStatus) => void): () => void;
  resolveMedia(document: TutorialDocument): Promise<TutorialDocument>;
  save(document: TutorialDocument): Promise<string | null>;
  load(): Promise<TutorialDocument | null>;
  render(document: TutorialDocument): Promise<boolean>;
  cancelRender(): Promise<void>;
  revealOutput(): Promise<void>;
  onRender(callback: (status: RenderStatus) => void): () => void;
}
declare global {
  interface Window {
    studio?: StudioAPI;
  }
}
