import type { TutorialDocument } from './types';
const key = 'tutorial-studio-followup-draft-v1';
type Draft = { tutorial: string; instruction: string; mode: 'edit' | 'record'; sceneId: string };
function tutorialKey(doc: TutorialDocument) {
  return `${doc.projectName}|${doc.plan.scenes.find((s) => s.video)?.video?.assetId || doc.plan.scenes.map((s) => s.id).join(',')}`;
}
export function saveFollowupDraft(
  doc: TutorialDocument,
  instruction: string,
  mode: 'edit' | 'record',
  sceneId: string,
) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ tutorial: tutorialKey(doc), instruction, mode, sceneId }),
    );
  } catch {}
}
export function clearFollowupDraft() {
  try {
    localStorage.removeItem(key);
  } catch {}
}
export function loadFollowupDraft(doc: TutorialDocument): Omit<Draft, 'tutorial'> {
  const empty = { instruction: '', mode: 'edit' as const, sceneId: '' };
  try {
    // Fast Refresh can replace the component while an older desktop bridge is still loaded.
    // Read a visible draft before React replaces that DOM, scoped to the autosaved tutorial.
    const input = document.getElementById('followup-prompt') as HTMLTextAreaElement | null;
    const saved = JSON.parse(localStorage.getItem('tutorial-studio-document-v1') || 'null');
    if (input?.value.trim() && saved && tutorialKey(saved) === tutorialKey(doc)) {
      const mode =
        (document.getElementById('followup-mode') as HTMLSelectElement | null)?.value === 'record'
          ? 'record'
          : 'edit';
      saveFollowupDraft(
        doc,
        input.value,
        mode,
        (document.getElementById('followup-scope') as HTMLSelectElement | null)?.value || '',
      );
    }
    const draft: Draft = JSON.parse(localStorage.getItem(key) || 'null');
    if (!draft || draft.tutorial !== tutorialKey(doc) || typeof draft.instruction !== 'string')
      return empty;
    const mode = draft.mode === 'record' ? 'record' : 'edit';
    const sceneId = doc.plan.scenes.some(
      (s) => s.id === draft.sceneId && (mode === 'edit' || s.video),
    )
      ? draft.sceneId
      : '';
    return { instruction: draft.instruction.slice(0, 3000), mode, sceneId };
  } catch {
    return empty;
  }
}
export const desktopRestartMessage =
  'The desktop backend needs an update. Your follow-up request is saved. Quit Tutorial Studio and reopen it (npm run dev if you use the development launcher), then send the request again. Reloading only the page does not update the Electron backend.';
export function needsDesktopRestart(error: unknown) {
  const message =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object' && 'message' in error
        ? String(error.message)
        : '';
  return /revise is not a function|No handler registered for ['"]plan:revise['"]/.test(message);
}
