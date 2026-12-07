import { z } from 'zod';
export const targetSchema = z.enum(['auto', 'web', 'ios', 'android']);
export const commandSchema = z.object({
  program: z.enum(['npm', 'pnpm', 'yarn', 'bun', 'npx', 'node', 'flutter', 'pod', 'bundle']),
  args: z.array(z.string().max(500)).min(1).max(20),
  cwd: z.string().max(300),
});
export const launchRecipeSchema = z.object({
  framework: z.enum(['web', 'flutter', 'react-native']),
  target: z.enum(['web', 'ios', 'android']),
  reason: z.string().max(800),
  url: z.string().max(500),
  appId: z.string().max(200),
  preparation: z.array(commandSchema).max(3),
  launch: commandSchema,
  filesRead: z.array(z.string().max(300)).max(40),
});
export const actionSchema = z.object({
  type: z.enum([
    'goto',
    'click',
    'fill',
    'press',
    'select',
    'check',
    'scroll',
    'wait',
    'assert',
    'back',
    'hideKeyboard',
  ]),
  by: z.enum(['role', 'label', 'text', 'testId', 'css', 'id', 'point']),
  target: z.string().max(500),
  role: z.string().max(40),
  value: z.string().max(1000),
  seconds: z.number().min(0).max(15),
  index: z.number().int().min(0).max(100).nullable().default(null),
  tapPoint: z
    .string()
    .regex(/^(?:100|\d{1,2})%,(?:100|\d{1,2})%$/)
    .nullable()
    .default(null),
});
export const chapterSchema = z.object({
  title: z.string().min(1).max(100),
  narration: z.string().min(1).max(600),
  duration: z.number().int().min(4).max(45),
  actions: z.array(actionSchema).min(1).max(16),
});
export const walkthroughSchema = z.object({
  title: z.string().min(1).max(120),
  summary: z.string().max(600),
  intro: z.string().max(600),
  outro: z.string().max(600),
  chapters: z.array(chapterSchema).min(1).max(10),
  codeScenes: z
    .array(
      z.object({
        title: z.string().max(100),
        narration: z.string().max(600),
        file: z.string().max(300),
        code: z.string().max(5000),
        duration: z.number().int().min(4).max(30),
      }),
    )
    .max(3),
});
export type LaunchCommand = z.infer<typeof commandSchema>;
export type LaunchRecipe = z.infer<typeof launchRecipeSchema>;
export type Walkthrough = z.input<typeof walkthroughSchema>;
export type WalkthroughAction = z.input<typeof actionSchema>;
export type WalkthroughOptions = {
  target: z.infer<typeof targetSchema>;
  deviceId?: string;
  includeCode: boolean;
  installDependencies: boolean;
  captureOpening?: boolean;
  pace: 'relaxed' | 'standard' | 'quick';
};
export type Device = { id: string; name: string; platform: 'ios' | 'android'; booted: boolean };
export type Toolchain = {
  freeDiskGB?: number;
  flutter: boolean;
  maestro: boolean;
  ios: boolean;
  android: boolean;
  devices: Device[];
};
export function prefersExistingSession(prompt: string) {
  return /\b(?:already|currently)\s+(?:logged|signed)\s+in\b|\b(?:app|application)\b[^.!?\n]{0,70}\b(?:already|currently)\s+(?:open|running)\b|\b(?:continue|start|resume|record)\s+from\s+(?:the\s+)?(?:current|existing)\s+(?:screen|session|state)\b/i.test(
    prompt,
  );
}
export function codeIsRequested(prompt: string, enabled = false) {
  return (
    enabled ||
    (!/\b(no code|without code|don['’]?t show.*code|do not show.*code)\b/i.test(prompt) &&
      /\b(show|include|explain|display|walk\s*(?:me\s*)?through)\b.{0,30}\b(source\s+code|code|implementation)\b/i.test(
        prompt,
      ))
  );
}
