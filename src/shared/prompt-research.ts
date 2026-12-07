import { z } from 'zod';
export const promptResearchSchema = z.object({
  understanding: z.string().min(1).max(1200),
  refinedPrompt: z.string().min(10).max(3500),
  features: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        title: z.string().min(1).max(100),
        relevance: z.string().min(1).max(400),
        steps: z.array(z.string().min(1).max(200)).min(1).max(6),
        files: z.array(z.string().min(1).max(300)).min(1).max(6),
      }),
    )
    .max(6),
  prerequisites: z.array(z.string().max(250)).max(8),
  questions: z.array(z.string().max(250)).max(5),
});
export type PromptResearch = z.infer<typeof promptResearchSchema>;
export function promptFromResearch(
  research: PromptResearch,
  selected: string[],
  originalPrompt?: string,
) {
  const features = research.features.filter((f) => selected.includes(f.id));
  if (!features.length) throw new Error('Select at least one feature.');
  const prompt = `${originalPrompt ? `Original tutorial request (preserve these requirements):\n${originalPrompt}\n\nSuggested approach:\n` : ''}${research.refinedPrompt}\n\nInclude these selected app features:\n${features.map((f) => `${f.title}: ${f.steps.join(' → ')}`).join('\n')}\n\nUse the real app interface. Keep credentials out of captions and narration. Confirm the outcome of each step.`;
  if (prompt.length > 6000)
    throw new Error('This brief is too long. Select fewer features before applying.');
  return prompt;
}
