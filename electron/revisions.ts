import { askAgent, type DirectorContext } from './agent-planner';
import {
  revisionContext,
  revisionPatchSchema,
  applyRevision,
  type RevisionRequest,
} from '../src/shared/revisions';
export async function editTutorial(context: DirectorContext, request: RevisionRequest) {
  context.report({
    kind: 'planning',
    message:
      'Making one compact edit request. Existing footage is reused; source research and recording are skipped.',
  });
  const patch = await askAgent(
    context,
    revisionPatchSchema,
    `PHASE: EDIT_TUTORIAL
CURRENT TUTORIAL: ${JSON.stringify(revisionContext(request))}
Return a minimal patch: include only chapters that actually change, keep their exact IDs, and use null for unchanged fields. Respect the selected chapter scope. Preserve the tutorial's goal and established facts. Do not change other chapter scripts when a single chapter was selected. Style changes are global and must be listed in your summary. Preserve passwords and operational identifiers outside presentation text; never introduce credentials in captions.
This is editing existing footage, not inventing a new walkthrough. A title/caption rewrite, timing adjustment, format, layout, branding or music change reuses footage. Lengthening a recorded chapter holds its final frame; it does not create new app interactions. If the user wants new/different app actions, additional process steps, a longer interaction recording, or an outcome not shown by the existing chapter descriptions, set requiresRecording=true, explain what needs recording, and leave all edits empty/null. Do not claim an unrecorded action has happened. No automatic re-recording, no source research, and no extra requests.`,
    true,
  );
  return applyRevision(request, patch, 'ai');
}
