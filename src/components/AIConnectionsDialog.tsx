import { useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  FolderOpen,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { AIConfig, AgentProvider, StudioAPI } from '../shared/types';
export function AIConnectionsDialog({
  config,
  api,
  onConfig,
  onClose,
}: {
  config: AIConfig;
  api: () => StudioAPI;
  onConfig: (config: AIConfig) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  async function action(name: string, run: () => Promise<void>) {
    setBusy(name);
    setMessage('');
    setFailed(false);
    try {
      await run();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Could not update the connection.');
    } finally {
      setBusy('');
    }
  }
  const refresh = () => action('refresh', async () => onConfig(await api().config()));
  return (
    <div className="modal-backdrop">
      <section
        className="modal connections-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connections-title"
      >
        <div className="modal-heading">
          <div>
            <div className="eyebrow">YOUR TOOLS. YOUR SUBSCRIPTIONS.</div>
            <h2 id="connections-title">Connect your creative engine.</h2>
          </div>
          <button className="icon-button" aria-label="Close AI connections" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <p className="settings-intro">
          Use the coding agent you already subscribe to. It studies your project; Remotion brings
          the tutorial to life.
        </p>
        <div className="connection-list">
          {(['codex', 'gemini'] as AgentProvider[]).map((id) => {
            const connection = config.connections.find((item) => item.id === id);
            const active = config.provider === id;
            return (
              <article key={id} className={`connection-card ${active ? 'selected' : ''}`}>
                <div className="connection-top">
                  <span className={`provider-mark ${id}`}>{id === 'codex' ? 'C' : 'G'}</span>
                  <div>
                    <h3>{id === 'codex' ? 'Codex' : 'Google Gemini'}</h3>
                    <p>
                      {id === 'codex'
                        ? 'Your ChatGPT / Codex subscription'
                        : 'Your Google AI Pro / Ultra account'}
                    </p>
                  </div>
                  <span className={`connection-pill ${connection?.ready ? 'ready' : ''}`}>
                    {connection?.status === 'connected'
                      ? 'Connected'
                      : connection?.status === 'session-found'
                        ? 'Session found'
                        : connection?.installed
                          ? 'Sign in'
                          : 'Not installed'}
                  </span>
                </div>
                <p className="connection-detail">
                  {connection?.detail || 'Refresh to detect the CLI on this computer.'}
                </p>
                <div className="connection-actions">
                  <button
                    className={active ? 'primary compact' : 'secondary compact'}
                    disabled={!!busy}
                    onClick={() => action(id, async () => onConfig(await api().selectAgent(id)))}
                  >
                    {active ? <CheckCircle2 size={14} /> : <Sparkles size={14} />}{' '}
                    {active ? 'Selected' : 'Use this agent'}
                  </button>
                  <button
                    className="text-button"
                    disabled={!!busy}
                    onClick={() =>
                      action(`setup-${id}`, async () => setMessage(await api().setupAgent(id)))
                    }
                  >
                    {connection?.installed ? 'Sign in' : 'Install & sign in'}
                    <ChevronRight size={13} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={!!busy}
                    title="Choose installed CLI executable"
                    aria-label={`Locate ${id} executable`}
                    onClick={() =>
                      action(`locate-${id}`, async () => onConfig(await api().locateAgent(id)))
                    }
                  >
                    <FolderOpen size={15} />
                  </button>
                </div>
                {connection?.version && (
                  <span className="connection-version">{connection.version}</span>
                )}
              </article>
            );
          })}
        </div>
        <div className="remotion-connection-note">
          <span>
            <Sparkles size={17} />
          </span>
          <div>
            <strong>Official Remotion agent skills included</strong>
            <p>
              One connection for research. One local Remotion pipeline for preview and export. No
              API key to enter.
            </p>
          </div>
        </div>
        <p className="settings-help">
          Sign-in is handled by the official CLI. Subscription quotas and regional availability
          apply. A Google One storage-only plan does not establish Google AI access. Model choices
          stay in your agent’s own configuration.
        </p>
        {message && (
          <p
            role={failed ? 'alert' : 'status'}
            className={`settings-message ${failed ? 'failed' : ''}`}
          >
            {message}
          </p>
        )}
        <div className="modal-actions">
          <button className="secondary" disabled={!!busy} onClick={refresh}>
            {busy === 'refresh' ? <Loader2 className="spin" size={15} /> : <RefreshCw size={15} />}
            Refresh connections
          </button>
          <button className="primary" onClick={onClose}>
            Back to creating
            <ChevronRight size={15} />
          </button>
        </div>
      </section>
    </div>
  );
}
