import { stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { askAgent, type DirectorContext } from './agent-planner';
import { promptResearchSchema, type PromptResearch } from '../src/shared/prompt-research';
const cache = new Map<string, PromptResearch>();
export async function researchPrompt(context: DirectorContext) {
  const stamps = await Promise.all(
    context.project.files.map(async (f) => {
      const info = await stat(path.join(context.project.root, f.path)).catch(() => null);
      return [f.path, info?.mtimeMs, info?.size];
    }),
  );
  const key = createHash('sha256')
    .update(JSON.stringify([context.project.root, context.provider, context.prompt, stamps]))
    .digest('hex');
  const cached = cache.get(key);
  if (cached) {
    context.report({
      kind: 'planning',
      message: 'Reusing project research for this unchanged prompt and source.',
    });
    return structuredClone(cached);
  }
  context.report({
    kind: 'planning',
    message: 'Studying app routes, screens and feature flows before suggesting a tutorial scope…',
  });
  const research = await askAgent(
    context,
    promptResearchSchema,
    `PHASE: RESEARCH_TUTORIAL_BRIEF
First understand what this application does and how its users accomplish the requested goal. Read the relevant indexed source files, routes, screen widgets, form labels, navigation and validation logic. Then suggest 0–6 concrete user-facing features closely related to the request, each backed by actual indexed source paths. If the requested capability is not present, return no features and explain the missing capability in understanding and questions. Avoid unrelated feature tours. Do not invent screens or outcomes. List prerequisites (session/account/test data), and unresolved questions where source is insufficient. This phase DOES NOT launch, record or change the app. Distinguish source evidence from runtime assumptions. refinedPrompt must preserve the user's intent, supplied operational details and constraints while clarifying audience, start state, sequence and success outcome. Do not include passwords or tokens in the feature descriptions, understanding, questions or prerequisites. Features need unique ids. No extra model requests.`,
  );
  const indexed = new Set(context.project.files.map((f) => f.path));
  if (
    new Set(research.features.map((f) => f.id)).size !== research.features.length ||
    research.features.some((f) => f.files.some((file) => !indexed.has(file)))
  )
    throw new Error('Research returned unsupported source references. Please research again.');
  context.signal?.throwIfAborted();
  cache.set(key, structuredClone(research));
  if (cache.size > 5) cache.delete(cache.keys().next().value!);
  return research;
}
