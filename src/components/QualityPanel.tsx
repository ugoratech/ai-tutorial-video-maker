import { CheckCircle2, AlertCircle } from 'lucide-react';
import { qualityReview, fixProduction, type QualityIssue } from '../shared/production';
import type { TutorialDocument } from '../shared/types';
export function QualityPanel({
  document,
  disabled,
  onApply,
  onScene,
  onVoice,
}: {
  document: TutorialDocument;
  disabled: boolean;
  onApply: (doc: TutorialDocument) => void;
  onScene: (id: string) => void;
  onVoice: () => void;
}) {
  const issues = qualityReview(document);
  const fixes: Record<NonNullable<QualityIssue['fix']>, string> = {
    timing: 'Fit reading & voice timing',
    contrast: 'Improve contrast',
    captions: 'Enable captions',
    mix: 'Lower music bed',
  };
  return (
    <section id="quality" className="panel quality-panel">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">PRODUCTION REVIEW</span>
          <h2>Ready for your audience?</h2>
        </div>
        {issues.some((i) => i.level === 'error') ? (
          <AlertCircle size={20} />
        ) : (
          <CheckCircle2 size={20} />
        )}
      </div>
      <p className="sound-description">
        Checks pacing, readable text, narration timing, audio mix and source footage. Preview the
        complete tutorial to confirm that the app actions and outcome are correct.
      </p>
      <div role="status" className="quality-summary">
        {issues.length
          ? `${issues.filter((i) => i.level === 'error').length} export blockers · ${issues.filter((i) => i.level === 'review').length} items to review`
          : 'Technical checks passed. Review the complete playback before sharing.'}
      </div>
      <div className="quality-issues">
        {issues.map((issue) => (
          <article key={issue.id} className={`quality-issue ${issue.level}`}>
            <div>
              <strong>{issue.title}</strong>
              <p>{issue.detail}</p>
            </div>
            <div className="sound-actions">
              {issue.fix && (
                <button
                  className="secondary compact"
                  disabled={disabled}
                  onClick={() => onApply(fixProduction(document, issue.fix!, issue.sceneId))}
                >
                  {fixes[issue.fix]}
                </button>
              )}
              {issue.sceneId && (
                <button
                  className="text-button"
                  disabled={disabled}
                  onClick={() => onScene(issue.sceneId!)}
                >
                  Review scene
                </button>
              )}
              {(issue.id === 'missing-voice' || issue.id.startsWith('voice-')) && (
                <button className="text-button" onClick={onVoice}>
                  Voice-over studio
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
