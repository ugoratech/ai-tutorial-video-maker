import { useRef, useState } from 'react';
import { Loader2, Sparkles, Check } from 'lucide-react';
import { promptFromResearch, type PromptResearch } from '../shared/prompt-research';
import type { StudioAPI } from '../shared/types';
export function PromptAssistant({
  prompt,
  projectKey,
  disabled,
  api,
  onPrompt,
  onBusy,
  onError,
}: {
  prompt: string;
  projectKey: string;
  disabled: boolean;
  api: () => StudioAPI;
  onPrompt: (value: string) => void;
  onBusy: (value: boolean) => void;
  onError: (error: unknown) => void;
}) {
  const [result, setResult] = useState<{
    prompt: string;
    project: string;
    research: PromptResearch;
  } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const identity = useRef({ prompt, projectKey });
  identity.current = { prompt, projectKey };
  const current = result?.prompt === prompt && result.project === projectKey;
  async function research() {
    const snapshot = { prompt, projectKey };
    setPending(true);
    onBusy(true);
    try {
      const bridge = api();
      if (typeof bridge.researchPrompt !== 'function')
        throw new Error(
          'Restart Tutorial Studio to load the new planning tools. Your prompt is preserved.',
        );
      const research = await bridge.researchPrompt(prompt);
      if (
        identity.current.prompt !== snapshot.prompt ||
        identity.current.projectKey !== snapshot.projectKey
      )
        return;
      setResult({ prompt, project: projectKey, research });
      setSelected(research.features.slice(0, 1).map((f) => f.id));
    } catch (e) {
      onError(e);
    } finally {
      setPending(false);
      onBusy(false);
    }
  }
  return (
    <div className="prompt-assistant">
      <button
        className="secondary"
        disabled={disabled || !projectKey || prompt.trim().length < 10}
        onClick={research}
      >
        {pending ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}{' '}
        {pending ? 'Studying the app…' : 'Research & suggest'}
      </button>
      <p className="sound-description">
        Understand the app first. Review relevant features before any app launch or recording.
      </p>
      {pending && (
        <button className="text-button" onClick={() => api().cancelGeneration().catch(onError)}>
          Cancel research
        </button>
      )}
      {result && (
        <div className="research-brief" aria-live="polite">
          <strong>Suggested tutorial brief</strong>
          {!current && (
            <p className="voice-warning">
              The prompt or project changed. Research again for current suggestions.
            </p>
          )}
          <p>{result.research.understanding}</p>
          {result.research.features.length === 0 && (
            <p className="voice-warning">
              No matching feature was confirmed in the source. Adjust the prompt or choose the
              correct project.
            </p>
          )}
          {result.research.features.map((feature) => (
            <label className="feature-option" key={feature.id}>
              <input
                type="checkbox"
                checked={selected.includes(feature.id)}
                disabled={disabled || !current}
                onChange={(e) =>
                  setSelected((s) =>
                    e.target.checked ? [...s, feature.id] : s.filter((id) => id !== feature.id),
                  )
                }
              />
              <span>
                <strong>{feature.title}</strong>
                <span>{feature.relevance}</span>
                <small>{feature.steps.join(' → ')}</small>
                <details>
                  <summary>Source evidence</summary>
                  {feature.files.map((file) => (
                    <code key={file}>{file}</code>
                  ))}
                </details>
              </span>
            </label>
          ))}
          {result.research.prerequisites.length > 0 && (
            <>
              <strong>Before recording</strong>
              <ul>
                {result.research.prerequisites.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          )}
          {result.research.questions.length > 0 && (
            <>
              <strong>Details to clarify in your prompt</strong>
              <ul>
                {result.research.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </>
          )}
          <button
            className="secondary"
            disabled={disabled || !current || !selected.length}
            onClick={() => {
              try {
                onPrompt(promptFromResearch(result.research, selected, prompt));
                setResult(null);
              } catch (e) {
                onError(e);
              }
            }}
          >
            <Check size={15} />
            Use selected suggestions
          </button>
          <p className="sound-description">
            Updates your editable prompt. Review the sequence and answer any questions, then
            generate when ready. Source evidence still needs confirmation in the running app.
          </p>
        </div>
      )}
    </div>
  );
}
