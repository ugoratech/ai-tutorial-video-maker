import { Loader2, MonitorPlay, Play, Square, Smartphone, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { RunnerStatus, StudioAPI } from '../shared/types';
import type { WalkthroughOptions, Toolchain } from '../shared/walkthrough';
export function RuntimePanel({
  status,
  options,
  onOptions,
  api,
  onError,
  disabled,
  capabilities,
  framework,
  onRefresh,
}: {
  status: RunnerStatus;
  options: WalkthroughOptions;
  onOptions: (options: WalkthroughOptions) => void;
  api: () => StudioAPI;
  onError: (error: unknown) => void;
  disabled: boolean;
  capabilities?: Toolchain;
  framework?: string;
  onRefresh: () => void;
}) {
  const [pending, setPending] = useState('');
  async function action(name: string, run: () => Promise<unknown>) {
    setPending(name);
    try {
      await run();
    } catch (e) {
      onError(e);
    } finally {
      setPending('');
    }
  }
  const native =
    options.target === 'ios' ||
    options.target === 'android' ||
    (options.target === 'auto' && framework && framework !== 'web');
  return (
    <section className="runtime-panel card">
      <div className="panel-heading">
        <span>
          {native ? <Smartphone size={16} /> : <MonitorPlay size={16} />}App launcher & recording
        </span>
        <span className={`runner-badge ${status.phase}`}>{status.phase}</span>
      </div>
      <div className="runtime-body">
        <p className="runtime-explanation">
          Your agent checks the project’s run instructions, opens the app, and plans the requested
          user journey. The tutorial records real interactions in the browser or simulator.
        </p>
        <div className="runtime-fields">
          <div>
            <label className="field-label" htmlFor="walkthrough-target">
              Run target
            </label>
            <select
              id="walkthrough-target"
              value={options.target}
              disabled={disabled || !!pending}
              onChange={(e) =>
                onOptions({
                  ...options,
                  target: e.target.value as WalkthroughOptions['target'],
                  deviceId: undefined,
                })
              }
            >
              <option value="auto">Auto-detect from project</option>
              <option value="web">Web · Playwright browser</option>
              <option value="ios">iOS · Simulator</option>
              <option value="android">Android · Emulator</option>
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="walkthrough-device">
              Simulator / emulator
            </label>
            <select
              id="walkthrough-device"
              disabled={disabled || !!pending || !native}
              value={options.deviceId || ''}
              onChange={(e) => onOptions({ ...options, deviceId: e.target.value || undefined })}
            >
              <option value="">Choose automatically</option>
              {capabilities?.devices
                .filter((d) => options.target === 'auto' || d.platform === options.target)
                .map((device) => (
                  <option key={device.id} value={device.id}>
                    {device.name}
                    {device.booted ? ' · running' : ''}
                  </option>
                ))}
            </select>
          </div>
          <div className="runtime-buttons">
            <button
              className="secondary"
              disabled={disabled || !!pending}
              onClick={() => action('prepare', () => api().prepareWalkthrough(options))}
            >
              {pending === 'prepare' ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
              Check & launch app
            </button>
            <button
              className="secondary"
              disabled={status.phase !== 'running' && status.phase !== 'starting'}
              onClick={() => action('stop', () => api().stopProject())}
            >
              <Square size={13} />
              Stop
            </button>
          </div>
        </div>
        <div className="recording-preferences">
          {native && (
            <label>
              <input
                type="checkbox"
                checked={options.captureOpening !== false}
                disabled={disabled || !!pending}
                onChange={(e) => onOptions({ ...options, captureOpening: e.target.checked })}
              />
              Record app opening
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={options.installDependencies}
              disabled={disabled || !!pending}
              onChange={(e) => onOptions({ ...options, installDependencies: e.target.checked })}
            />
            Prepare project dependencies
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.includeCode}
              disabled={disabled || !!pending}
              onChange={(e) => onOptions({ ...options, includeCode: e.target.checked })}
            />
            Include source code in the video
          </label>
          <label htmlFor="walkthrough-pace">
            Walkthrough pace{' '}
            <select
              id="walkthrough-pace"
              disabled={disabled || !!pending}
              value={options.pace}
              onChange={(e) =>
                onOptions({ ...options, pace: e.target.value as WalkthroughOptions['pace'] })
              }
            >
              <option value="relaxed">Relaxed</option>
              <option value="standard">Standard</option>
              <option value="quick">Quick</option>
            </select>
          </label>
        </div>
        {native && (
          <p className="runtime-help">
            {options.captureOpening !== false
              ? 'Records one restart before planning, then continues in that same app session. App data is retained. Onboarding appears only when the app still offers it; use a fresh demo install for a first-run tutorial.'
              : 'Continues from the current screen without restarting the app.'}
          </p>
        )}
        <div className="runtime-status" role="status">
          {status.message}
          {status.phase === 'running' && status.url && <span>{status.url}</span>}
        </div>
        {native && (
          <div className="native-tools">
            <span className={capabilities?.maestro ? 'ready' : 'missing'}>
              Maestro: {capabilities?.maestro ? 'ready' : 'not installed'}
            </span>
            <span>Flutter: {capabilities?.flutter ? 'ready' : 'not found'}</span>
            {capabilities?.freeDiskGB !== undefined && (
              <span>Free disk: {capabilities.freeDiskGB.toFixed(1)} GB</span>
            )}
            <button className="text-button" onClick={onRefresh}>
              <RefreshCw size={12} />
              Refresh devices
            </button>
            <p>
              Native recordings use Maestro against app accessibility labels. Install Maestro and
              the platform SDK if shown as missing.
            </p>
          </div>
        )}
        <p className="runtime-help">
          Code stays out of the video unless you request it. Generation launches the app
          automatically; the button above is useful for checking setup first.
        </p>
        {status.logs && (
          <details className="runner-logs">
            <summary>Run terminal · commands and live output</summary>
            <pre>{status.logs}</pre>
          </details>
        )}
      </div>
    </section>
  );
}
