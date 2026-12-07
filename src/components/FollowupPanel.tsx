import { useState } from 'react';
import { Player } from '@remotion/player';
import { MessageSquarePlus, Sparkles, Video, Undo2, Check, X, Loader2 } from 'lucide-react';
import { Tutorial } from '../video/Tutorial';
import { dimensions, totalFrames, type StudioAPI, type TutorialDocument } from '../shared/types';
import type { RevisionResult } from '../shared/revisions';
import type { WalkthroughOptions } from '../shared/walkthrough';
import {
  loadFollowupDraft,
  saveFollowupDraft,
  clearFollowupDraft,
  desktopRestartMessage,
  needsDesktopRestart,
} from '../shared/followup-draft';
export function FollowupPanel({
  document: doc,
  options,
  hasProject,
  disabled,
  api,
  onApply,
  onBusy,
  onError,
}: {
  document: TutorialDocument;
  options: WalkthroughOptions;
  hasProject: boolean;
  disabled: boolean;
  api: () => StudioAPI;
  onApply: (doc: TutorialDocument) => void;
  onBusy: (busy: boolean) => void;
  onError: (e: unknown) => void;
}) {
  const [instruction, setInstruction] = useState(() => loadFollowupDraft(doc).instruction);
  const [mode, setMode] = useState<'edit' | 'record'>(() => loadFollowupDraft(doc).mode);
  const [sceneId, setSceneId] = useState(() => loadFollowupDraft(doc).sceneId);
  const [pending, setPending] = useState(false);
  const [candidate, setCandidate] = useState<{
    base: string;
    result: RevisionResult;
    desktopError?: boolean;
  } | null>(null);
  const [undo, setUndo] = useState<{ before: TutorialDocument; after: string }[]>([]);
  async function submit() {
    saveFollowupDraft(doc, instruction, mode, sceneId);
    setPending(true);
    onBusy(true);
    setCandidate(null);
    const base = JSON.stringify(doc);
    try {
      const bridge = api();
      if (typeof bridge.revise !== 'function') throw new Error('revise is not a function');
      const result = await bridge.revise({
        document: doc,
        instruction,
        sceneId: sceneId || null,
        mode,
        walkthrough: options,
      });
      setCandidate({ base, result });
    } catch (e) {
      if (needsDesktopRestart(e))
        setCandidate({
          base,
          desktopError: true,
          result: {
            document: doc,
            summary: desktopRestartMessage,
            changes: [],
            requiresRecording: false,
            method: 'local',
          },
        });
      else onError(e);
    } finally {
      setPending(false);
      onBusy(false);
    }
  }
  function apply() {
    if (!candidate) return;
    if (JSON.stringify(doc) !== candidate.base) {
      onError(
        new Error(
          'The tutorial changed while this edit was being prepared. Send the follow-up again to keep your latest changes.',
        ),
      );
      return;
    }
    setUndo((previous) =>
      [
        ...previous,
        { before: structuredClone(doc), after: JSON.stringify(candidate.result.document) },
      ].slice(-5),
    );
    onApply(candidate.result.document);
    clearFollowupDraft();
    setCandidate(null);
    setInstruction('');
  }
  function undoLast() {
    const last = undo.at(-1);
    if (!last) return;
    if (JSON.stringify(doc) !== last.after) {
      onError(
        new Error(
          'Other edits were made after this follow-up. Undo is paused to avoid replacing those edits.',
        ),
      );
      return;
    }
    onApply(last.before);
    setUndo((previous) => previous.slice(0, -1));
    setCandidate(null);
  }
  const result = candidate?.result;
  const preview = result?.document;
  const previewSize = preview ? dimensions(preview.style.format) : null;
  const changes =
    result?.document.plan.scenes.filter((s) => {
      const original = doc.plan.scenes.find((old) => old.id === s.id);
      return !original || JSON.stringify(original) !== JSON.stringify(s);
    }) || [];
  const focus =
    preview?.plan.scenes.find((s) => changes.some((c) => c.id === s.id) && s.video) ||
    preview?.plan.scenes.find((s) => s.video);
  const initialFrame =
    preview && focus
      ? preview.plan.scenes
          .slice(0, preview.plan.scenes.indexOf(focus))
          .reduce((sum, s) => sum + s.duration * preview.style.fps, 0) +
        Math.min(preview.style.fps, focus.duration * preview.style.fps - 1)
      : 0;
  return (
    <section className="followup-panel card" id="followups">
      <div className="panel-heading">
        <span>
          <MessageSquarePlus size={17} />
          Refine with a follow-up
        </span>
        <button
          className="text-button"
          onClick={undoLast}
          disabled={!undo.length || disabled || pending}
        >
          <Undo2 size={14} />
          Undo last change
        </button>
      </div>
      <div className="followup-body">
        <p className="followup-intro">
          Keep building on this tutorial. Change the wording, pacing or presentation, or record just
          the next part.
        </p>
        <div className="followup-fields">
          <label htmlFor="followup-mode">
            Action
            <select
              id="followup-mode"
              aria-label="Action"
              value={mode}
              disabled={disabled || pending}
              onChange={(e) => {
                const next = e.target.value as typeof mode;
                setMode(next);
                saveFollowupDraft(
                  doc,
                  instruction,
                  next,
                  next === 'record' && !doc.plan.scenes.find((s) => s.id === sceneId)?.video
                    ? ''
                    : sceneId,
                );
                setCandidate(null);
                if (next === 'record' && !doc.plan.scenes.find((s) => s.id === sceneId)?.video)
                  setSceneId('');
              }}
            >
              <option value="edit">Edit existing video · Reuse footage</option>
              <option value="record">Record new steps · Targeted capture</option>
            </select>
          </label>
          <label htmlFor="followup-scope">
            Apply to
            <select
              id="followup-scope"
              aria-label="Apply to"
              value={sceneId}
              disabled={disabled || pending}
              onChange={(e) => {
                setSceneId(e.target.value);
                saveFollowupDraft(doc, instruction, mode, e.target.value);
                setCandidate(null);
              }}
            >
              <option value="">
                {mode === 'edit' ? 'Whole tutorial' : 'Add chapters before the closing screen'}
              </option>
              {doc.plan.scenes
                .filter((s) => mode === 'edit' || s.video)
                .map((s, i) => (
                  <option key={s.id} value={s.id}>
                    {i + 1}. {s.title}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <p className="followup-cost">
          {mode === 'edit'
            ? 'No launch or recording. Simple timing, exact text and preset changes run locally; other edits use one compact AI request. Style changes apply to the whole video.'
            : 'Only the new or selected chapters are recorded. Existing footage, branding and sound stay in place. Capture continues from the app’s current session.'}
        </p>
        <label className="field-label" htmlFor="followup-prompt">
          What would you like to change?
        </label>
        <textarea
          id="followup-prompt"
          rows={3}
          value={instruction}
          maxLength={3000}
          disabled={disabled || pending}
          onChange={(e) => {
            setInstruction(e.target.value);
            saveFollowupDraft(doc, e.target.value, mode, sceneId);
            setCandidate(null);
          }}
          placeholder={
            mode === 'edit'
              ? 'e.g. Make this chapter shorter and explain the next step more clearly.'
              : 'e.g. Add a chapter showing how to check the status of the request from this screen.'
          }
        />
        {mode === 'edit' && (
          <div className="followup-examples">
            {[
              'Use split layout',
              'Add soft music',
              ...(sceneId ? ['Make this 8 seconds'] : []),
            ].map((text) => (
              <button
                key={text}
                className="text-button"
                disabled={disabled || pending}
                onClick={() => {
                  setInstruction(text);
                  saveFollowupDraft(doc, text, mode, sceneId);
                  setCandidate(null);
                }}
              >
                {text}
              </button>
            ))}
          </div>
        )}
        {mode === 'record' && !hasProject && (
          <p className="followup-cost">
            Choose the source project folder to capture new steps. Saved tutorials can be edited
            without reconnecting their source.
          </p>
        )}
        <div className="followup-actions">
          <button
            className="primary"
            onClick={submit}
            disabled={
              disabled ||
              pending ||
              instruction.trim().length < 3 ||
              (mode === 'record' && !hasProject)
            }
          >
            {pending ? (
              <Loader2 size={15} className="spin" />
            ) : mode === 'edit' ? (
              <Sparkles size={15} />
            ) : (
              <Video size={15} />
            )}{' '}
            {pending
              ? 'Preparing follow-up…'
              : mode === 'edit'
                ? 'Send follow-up'
                : sceneId
                  ? 'Re-record this chapter'
                  : 'Record additional steps'}
          </button>
          {pending && (
            <button className="secondary" onClick={() => api().cancelGeneration().catch(onError)}>
              Cancel follow-up
            </button>
          )}
        </div>
        {mode === 'edit' && (
          <p className="followup-cost">
            Send your request, review the proposed changes, then choose Update tutorial. Your
            current video stays in place until you apply the update.
          </p>
        )}
        {result && (
          <div className="revision-review" aria-live="polite">
            <div className="revision-method">
              {candidate?.desktopError
                ? 'DESKTOP UPDATE REQUIRED'
                : result.requiresRecording
                  ? 'NEW FOOTAGE NEEDED'
                  : result.method === 'local'
                    ? 'LOCAL EDIT · NO AI CALL'
                    : result.method === 'recording'
                      ? 'TARGETED RECORDING'
                      : 'AI EDIT · FOOTAGE REUSED'}
            </div>
            <p>{result.summary}</p>
            {result.changes.length > 0 && (
              <ul>
                {result.changes.map((change, i) => (
                  <li key={i}>{change}</li>
                ))}
              </ul>
            )}
            {changes
              .filter(
                (s) => doc.plan.scenes.find((old) => old.id === s.id)?.narration !== s.narration,
              )
              .map((scene) => (
                <div className="revision-copy" key={scene.id}>
                  <strong>{scene.title}</strong>
                  {doc.plan.scenes.find((old) => old.id === scene.id) && (
                    <div>
                      <small>Before</small>
                      <p>{doc.plan.scenes.find((old) => old.id === scene.id)?.narration}</p>
                    </div>
                  )}
                  <div>
                    <small>After</small>
                    <p>{scene.narration}</p>
                  </div>
                </div>
              ))}
            {!result.requiresRecording && result.changes.length > 0 && preview && previewSize && (
              <details className="revision-preview">
                <summary>Preview revised video</summary>
                <Player
                  key={preview.revisions?.at(-1)?.id || 'preview'}
                  component={Tutorial}
                  inputProps={{ plan: preview.plan, style: preview.style }}
                  compositionWidth={previewSize.width}
                  compositionHeight={previewSize.height}
                  fps={preview.style.fps}
                  durationInFrames={totalFrames(preview.plan, preview.style.fps)}
                  initialFrame={initialFrame}
                  controls
                  acknowledgeRemotionLicense
                  style={{
                    width: '100%',
                    maxHeight: 400,
                    aspectRatio: `${previewSize.width}/${previewSize.height}`,
                  }}
                />
              </details>
            )}
            <div className="followup-actions">
              {result.requiresRecording ? (
                <button
                  className="secondary"
                  onClick={() => {
                    setMode('record');
                    saveFollowupDraft(
                      doc,
                      instruction,
                      'record',
                      sceneId && !doc.plan.scenes.find((s) => s.id === sceneId)?.video
                        ? ''
                        : sceneId,
                    );
                    if (sceneId && !doc.plan.scenes.find((s) => s.id === sceneId)?.video)
                      setSceneId('');
                    setCandidate(null);
                  }}
                >
                  Switch to targeted recording
                </button>
              ) : result.changes.length > 0 ? (
                <button className="primary" onClick={apply} disabled={disabled || pending}>
                  <Check size={15} />
                  Update tutorial
                </button>
              ) : null}
              <button className="secondary" onClick={() => setCandidate(null)}>
                <X size={14} />
                Discard
              </button>
            </div>
          </div>
        )}
        {!!doc.revisions?.length && (
          <details className="followup-history">
            <summary>Applied follow-ups · {doc.revisions.length}</summary>
            <ol>
              {doc.revisions
                .slice(-5)
                .reverse()
                .map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.instruction}</strong>
                    <p>{entry.summary}</p>
                  </li>
                ))}
            </ol>
          </details>
        )}
      </div>
    </section>
  );
}
