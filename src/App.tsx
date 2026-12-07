import { useEffect, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  Code2,
  Download,
  FileCode2,
  Folder,
  FolderOpen,
  Layers3,
  KeyRound,
  Loader2,
  MonitorPlay,
  Music2,
  Palette,
  Plus,
  Save,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { AIConnectionsDialog } from './components/AIConnectionsDialog';
import { BrandControls } from './components/BrandControls';
import { ProductionControls, studioPresentation } from './components/ProductionControls';
import { QualityPanel } from './components/QualityPanel';
import {
  defaultProduction,
  productionSchema,
  productionFromPrompt,
  presentationFromPrompt,
  qualityReview,
  type ProductionSettings,
} from './shared/production';
import { VoiceoverPanel } from './components/VoiceoverPanel';
import { PromptAssistant } from './components/PromptAssistant';
import { SoundPanel } from './components/SoundPanel';
import { FollowupPanel } from './components/FollowupPanel';
import type { WalkthroughOptions, Toolchain } from './shared/walkthrough';
import { RuntimePanel } from './components/RuntimePanel';
import type { AIConfig, ResearchEvent, RunnerStatus } from './shared/types';
import { Tutorial } from './video/Tutorial';
import { examplePlan } from './shared/example';
import {
  defaultStyle,
  defaultSound,
  modernWalkthroughStyle,
  dimensions,
  documentSchema,
  totalFrames,
  type Plan,
  type Project,
  type RenderStatus,
  type Scene,
  type TutorialDocument,
  type VideoStyle,
} from './shared/types';
const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const storageKey = 'tutorial-studio-document-v1';
const promptDraftKey = 'tutorial-studio-prompt-draft-v1';
const productionDraftKey = 'tutorial-studio-production-draft-v1';
function restoreProduction(): ProductionSettings {
  try {
    return productionSchema.parse(JSON.parse(localStorage.getItem(productionDraftKey) || 'null'));
  } catch {
    return { ...defaultProduction };
  }
}
function restorePrompt(fallback: string) {
  try {
    return localStorage.getItem(promptDraftKey) || fallback;
  } catch {
    return fallback;
  }
}
function restore(): TutorialDocument | null {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? documentSchema.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}
export function App() {
  const [initial] = useState(restore);
  const [project, setProject] = useState<Project | null>(null);
  const [plan, setPlan] = useState<Plan>(initial?.plan || examplePlan);
  const [production, setProduction] = useState<ProductionSettings>(
    initial?.production || restoreProduction(),
  );
  useEffect(() => {
    try {
      localStorage.setItem(productionDraftKey, JSON.stringify(production));
    } catch {}
  }, [production]);
  const [style, setStyle] = useState<VideoStyle>(initial?.style || defaultStyle);
  const [prompt, setPrompt] = useState(() => restorePrompt(initial?.prompt || ''));
  useEffect(() => {
    try {
      localStorage.setItem(promptDraftKey, prompt);
    } catch {}
  }, [prompt]);
  const [projectName, setProjectName] = useState(initial?.projectName || '');
  const [hasPlan, setHasPlan] = useState(!!initial);
  const [revisions, setRevisions] = useState<TutorialDocument['revisions']>(initial?.revisions);
  const [revisionEpoch, setRevisionEpoch] = useState(0);
  const [tab, setTab] = useState('workspace');
  const [busy, setBusy] = useState<'folder' | 'plan' | 'revise' | 'research' | 'voice' | null>(
    null,
  );
  const [config, setConfig] = useState<AIConfig>({
    aiAvailable: false,
    model: 'Codex',
    provider: 'codex',
    connections: [],
  });
  const [aiSettingsOpen, setAISettingsOpen] = useState(false);
  const [research, setResearch] = useState<ResearchEvent[]>([]);
  const [walkthroughOptions, setWalkthroughOptions] = useState<WalkthroughOptions>({
    target: 'auto',
    includeCode: false,
    installDependencies: true,
    captureOpening: true,
    pace: 'standard',
  });
  const [capabilities, setCapabilities] = useState<Toolchain>();
  const [framework, setFramework] = useState<string>();
  const [runner, setRunner] = useState<RunnerStatus>({
    phase: 'stopped',
    url: 'http://127.0.0.1:5173',
    logs: '',
    message: 'Choose a project to discover its launch scripts.',
  });
  const [useAI, setUseAI] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [render, setRender] = useState<RenderStatus | null>(null);
  const [exportSnapshot, setExportSnapshot] = useState<TutorialDocument | null>(null);
  const [exportDialog, setExportDialog] = useState(false);
  const [editing, setEditing] = useState<Scene | null>(null);
  const [source, setSource] = useState<{ path: string; content: string } | null>(null);
  const player = useRef<PlayerRef>(null);
  const [active, setActive] = useState(0);
  const rendering = render?.phase === 'preparing' || render?.phase === 'rendering';
  const exportedSize = dimensions((exportSnapshot?.style || style).format);
  const seconds = plan.scenes.reduce((s, x) => s + x.duration, 0);
  const size = dimensions(style.format);
  const doc: TutorialDocument = {
    version: 1,
    production,
    prompt,
    projectName: project?.name || projectName,
    plan,
    style,
    revisions,
  };
  const qualityIssues = qualityReview(doc);
  const exportBlockers = qualityIssues.filter((issue) => issue.level === 'error');
  useEffect(() => {
    window.studio
      ?.config()
      .then((next) => {
        setConfig(next);
        setUseAI(next.aiAvailable);
      })
      .catch((e) => error(e));
    if (initial)
      window.studio
        ?.resolveMedia(initial)
        .then((doc) => {
          setPlan(doc.plan);
          setStyle(doc.style);
        })
        .catch(error);
    const removeRender = window.studio?.onRender(setRender);
    const removeResearch = window.studio?.onResearch((event) =>
      setResearch((events) => [...events, event].slice(-100)),
    );
    const removeRunner = window.studio?.onRunner(setRunner);
    return () => {
      removeRender?.();
      removeResearch?.();
      removeRunner?.();
    };
  }, []);
  useEffect(() => {
    if (!hasPlan) return;
    const persist = () => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(doc));
      } catch {}
    };
    const timer = setTimeout(persist, 400);
    window.addEventListener('beforeunload', persist);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('beforeunload', persist);
    };
  }, [plan, style, prompt, projectName, hasPlan, project, revisions, production]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditing(null);
        setSource(null);
        setExportDialog(false);
        setAISettingsOpen(false);
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  useEffect(() => {
    if (
      tab === 'storyboard' ||
      tab === 'appearance' ||
      tab === 'sound' ||
      tab === 'voiceover' ||
      tab === 'quality' ||
      tab === 'followups'
    )
      document.getElementById(tab)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [tab]);
  const modalOpen = !!editing || !!source || exportDialog || aiSettingsOpen;
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const modal = document.querySelector<HTMLElement>('[role=dialog]');
    const background = [...document.querySelectorAll<HTMLElement>('.sidebar,.main-shell')];
    background.forEach((element) => (element.inert = true));
    const focusable = () => [
      ...(modal?.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),select,textarea,[tabindex="0"]',
      ) || []),
    ];
    (modal?.querySelector<HTMLElement>('[autofocus]') || focusable()[0])?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const elements = focusable();
      const first = elements[0],
        last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener('keydown', trap);
    return () => {
      background.forEach((element) => (element.inert = false));
      window.removeEventListener('keydown', trap);
      previous?.focus();
    };
  }, [modalOpen]);
  function error(e: unknown) {
    setNotice({ text: e instanceof Error ? e.message : String(e), error: true });
  }
  function api() {
    if (!window.studio)
      throw new Error(
        'Folder access and video export are available in the Electron app. Run npm run dev to open the desktop studio.',
      );
    return window.studio;
  }
  async function chooseProject() {
    setBusy('folder');
    try {
      const result = await api().selectProject();
      if (result) {
        setProject(result);
        setProjectName(result.name);
        const runtime = await api().runtimeConfig();
        setCapabilities(runtime.toolchain);
        setFramework(runtime.framework);
        if (!project && !hasPlan) {
          setStyle((current) => ({
            ...current,
            format: runtime.framework === 'web' ? 'landscape' : 'portrait',
          }));
        }
        setRunner(runtime.status);
        setNotice({
          text: `${result.files.length} source files ready for research.`,
        });
      }
    } catch (e) {
      error(e);
    } finally {
      setBusy(null);
    }
  }
  async function generate() {
    setBusy('plan');
    setResearch([]);
    try {
      const settings = productionFromPrompt(prompt, production);
      const result = await api().generate({
        prompt,
        useAI,
        production: settings,
        walkthrough: walkthroughOptions,
      });
      setPlan(result.plan);
      setProduction(settings);
      setStyle((current) => presentationFromPrompt(prompt, current));
      setRevisions(undefined);
      setRevisionEpoch((value) => value + 1);
      setHasPlan(true);
      setActive(0);
      player.current?.seekTo(20);
      setNotice({
        text: result.warnings?.length
          ? result.warnings.join(' ')
          : result.mode === 'ai'
            ? 'Walkthrough recorded. Review the steps and presentation before exporting.'
            : 'Recorded an app introduction. Connect an agent to demonstrate your requested user journey.',
      });
    } catch (e) {
      error(e);
    } finally {
      setBusy(null);
    }
  }
  async function save() {
    try {
      const result = await api().save(doc);
      if (result) setNotice({ text: 'Tutorial project saved.' });
    } catch (e) {
      error(e);
    }
  }
  async function load() {
    try {
      const result = await api().load();
      if (result) {
        setPlan(result.plan);
        setRevisions(result.revisions);
        setRevisionEpoch((value) => value + 1);
        setStyle(result.style);
        setProduction(result.production || defaultProduction);
        setPrompt(result.prompt);
        setProjectName(result.projectName);
        setProject(null);
        setCapabilities(undefined);
        setFramework(undefined);
        setHasPlan(true);
        setActive(0);
        player.current?.seekTo(20);
        setNotice({
          text: 'Tutorial opened. Select the source folder again if you want to regenerate.',
        });
      }
    } catch (e) {
      error(e);
    }
  }
  async function startExport() {
    try {
      setExportDialog(false);
      setExportSnapshot(doc);
      setRender({ phase: 'preparing', progress: 0, message: 'Choose where to save your video…' });
      const started = await api().render(doc);
      if (!started) setRender(null);
      else setTab('exports');
    } catch (e) {
      setRender(null);
      error(e);
    }
  }
  function selectScene(index: number) {
    setActive(index);
    player.current?.pause();
    player.current?.seekTo(
      plan.scenes.slice(0, index).reduce((n, s) => n + s.duration * style.fps, 0) +
        Math.min(25, style.fps),
    );
  }
  function updateStyle<K extends keyof VideoStyle>(key: K, value: VideoStyle[K]) {
    setStyle((s) => ({ ...s, [key]: value }));
  }
  function move(index: number, by: number) {
    setPlan((p) => {
      const scenes = [...p.scenes];
      [scenes[index], scenes[index + by]] = [scenes[index + by], scenes[index]];
      return { ...p, scenes };
    });
    setActive(index + by);
  }
  async function chooseLogo() {
    try {
      const logo = await api().chooseLogo();
      if (logo) updateStyle('logo', logo);
    } catch (e) {
      error(e);
    }
  }
  function addScene() {
    const scene: Scene = {
      id: crypto.randomUUID(),
      kind: 'chapter',
      title: 'A new chapter',
      narration: 'Explain the next step and what your audience should learn.',
      file: '',
      code: '',
      duration: 12,
    };
    setPlan((p) => ({ ...p, scenes: [...p.scenes, scene] }));
    setEditing(scene);
    setHasPlan(true);
  }
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <Clapperboard size={21} />
          </div>
          <span>
            tutorial<span className="brand-light">studio</span>
            <span className="brand-dot">.</span>
          </span>
        </div>
        <div className="workspace-label">
          YOUR WORKSPACE <span>01</span>
        </div>
        <nav aria-label="Studio navigation">
          {[
            { id: 'workspace', icon: Layers3, label: 'Video workspace' },
            { id: 'storyboard', icon: Clapperboard, label: 'Storyboard' },
            { id: 'followups', icon: Sparkles, label: 'Follow-up prompts' },
            { id: 'appearance', icon: Palette, label: 'Appearance' },
            { id: 'quality', icon: CheckCircle2, label: 'Production review' },
            { id: 'voiceover', icon: Music2, label: 'Voice-over' },
            { id: 'sound', icon: Music2, label: 'Sound & music' },
            { id: 'exports', icon: Download, label: 'Exports' },
          ].map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              className={`nav-button ${tab === id ? 'active' : ''}`}
              onClick={() => {
                setTab(id);
                if (id === 'storyboard')
                  document.getElementById('storyboard')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              <Icon size={18} />
              {label}
              {id === 'exports' && render?.phase === 'complete' && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-project">
          <div className="tiny-label">CURRENT PROJECT</div>
          <Folder size={22} />
          <strong>{project?.name || projectName || 'A fresh canvas'}</strong>
          <p>
            {project
              ? 'Connected to your local folder'
              : projectName
                ? 'Saved storyboard'
                : 'Your next tutorial starts with a project.'}
          </p>
          <button className="text-button" disabled={!!busy} onClick={chooseProject}>
            {project ? 'Switch project' : 'Choose a folder'}
            <ArrowUpRight size={14} />
          </button>
        </div>
        <div className="sidebar-bottom">
          <div className="local-indicator">
            <span />
            Local rendering
          </div>
          <p>Made for knowledge worth sharing.</p>
          <div className="version">
            TUTORIAL STUDIO <span>v0.1</span>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <ChevronRight size={13} />
            <span>{project?.name || projectName || 'Untitled tutorial'}</span>
          </div>
          <div className="top-actions">
            <button
              className="secondary compact"
              disabled={!!busy}
              onClick={() => setAISettingsOpen(true)}
            >
              <KeyRound size={15} />
              AI connections
            </button>
            <span className="autosave">
              <span />
              {hasPlan ? 'Draft saved locally' : 'Local workspace'}
            </span>
            <button
              className="icon-button"
              title="Open tutorial project"
              disabled={!!busy}
              aria-label="Open tutorial project"
              onClick={load}
            >
              <Upload size={17} />
            </button>
            <button className="secondary compact" onClick={save} disabled={!hasPlan}>
              <Save size={15} />
              Save project
            </button>
          </div>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <div className="eyebrow">THE CREATOR’S WORKSPACE</div>
              <h1>
                Your app. A clear walkthrough<span>.</span>
              </h1>
              <p>Turn a real app journey into a tutorial people can follow.</p>
            </div>
            <button
              className="primary"
              disabled={rendering || !hasPlan || !!busy}
              onClick={() => setExportDialog(true)}
            >
              {rendering ? <Loader2 size={17} className="spin" /> : <Download size={17} />}Export
              video
              <ArrowUpRight size={16} />
            </button>
          </div>
          <div className="workflow">
            <span className={project ? 'done' : 'current'}>
              {project ? <Check size={13} /> : <b>1</b>}Connect project
            </span>
            <i />
            <span className={hasPlan ? 'done' : project ? 'current' : ''}>
              {hasPlan ? <Check size={13} /> : <b>2</b>}Shape your story
            </span>
            <i />
            <span className={render?.phase === 'complete' ? 'done' : ''}>
              {render?.phase === 'complete' ? <Check size={13} /> : <b>3</b>}Make it a video
            </span>
            <span className="workflow-note">Your ideas, in motion.</span>
          </div>
          {tab === 'exports' ? (
            <section className="exports-view card">
              <div className="section-heading">
                <div>
                  <div className="eyebrow">THE FINAL CUT</div>
                  <h2>Your exports</h2>
                </div>
                <button className="secondary" onClick={() => setTab('workspace')}>
                  Back to workspace
                </button>
              </div>
              {!render ? (
                <div className="empty-export">
                  <MonitorPlay size={44} />
                  <h3>Ready when your story is.</h3>
                  <p>Generate and review a storyboard, then export your first MP4.</p>
                  <button
                    className="primary"
                    disabled={!hasPlan}
                    onClick={() => setExportDialog(true)}
                  >
                    Export video
                    <ArrowUpRight size={16} />
                  </button>
                </div>
              ) : (
                <div className="export-status">
                  <div className={`export-icon ${render.phase === 'complete' ? 'complete' : ''}`}>
                    {rendering ? (
                      <Loader2 size={30} className="spin" />
                    ) : render.phase === 'complete' ? (
                      <CheckCircle2 size={30} />
                    ) : (
                      <Video size={30} />
                    )}
                  </div>
                  <h2>{render.message}</h2>
                  <p>
                    {exportSnapshot?.plan.title || plan.title} · H.264 MP4 · {exportedSize.width} ×{' '}
                    {exportedSize.height}
                  </p>
                  {rendering && (
                    <>
                      <div className="progress-track">
                        <div style={{ width: `${Math.round(render.progress * 100)}%` }} />
                      </div>
                      <div className="progress-label">
                        {Math.round(render.progress * 100)}%
                        <button
                          className="text-button"
                          onClick={() => api().cancelRender().catch(error)}
                        >
                          Cancel export
                        </button>
                      </div>
                      <p className="muted">
                        The first export may download Remotion’s rendering browser.
                      </p>
                    </>
                  )}
                  {render.phase === 'complete' && (
                    <>
                      <p className="output-path">{render.output}</p>
                      <button className="primary" onClick={() => api().revealOutput().catch(error)}>
                        <FolderOpen size={16} />
                        Show in folder
                      </button>
                    </>
                  )}
                  {(render.phase === 'error' || render.phase === 'cancelled') && (
                    <button className="primary" onClick={() => setExportDialog(true)}>
                      Try again
                    </button>
                  )}
                </div>
              )}
            </section>
          ) : (
            <>
              <div className={`studio-grid ${tab === 'appearance' ? 'appearance-focus' : ''}`}>
                <section className="project-panel card">
                  <div className="panel-heading">
                    <span>
                      <FolderOpen size={17} />
                      Source project
                    </span>
                    <span className="step-label">01</span>
                  </div>
                  <button
                    className={`folder-picker ${project ? 'connected' : ''}`}
                    disabled={!!busy}
                    onClick={chooseProject}
                  >
                    {busy === 'folder' ? (
                      <Loader2 className="spin" size={24} />
                    ) : (
                      <FolderOpen size={25} />
                    )}
                    <strong>{project?.name || 'Choose your project'}</strong>
                    <span>
                      {project
                        ? `${project.files.length} source files · Click to change`
                        : 'Select a local project folder'}
                      <ArrowUpRight size={12} />
                    </span>
                  </button>
                  {project ? (
                    <>
                      <div className="folder-path" title={project.root}>
                        {project.root}
                      </div>
                      <div className="file-tree" aria-label="Project source files">
                        {project.files.slice(0, 80).map((file) => (
                          <button
                            key={file.path}
                            title={file.path}
                            onClick={async () => {
                              try {
                                setSource({
                                  path: file.path,
                                  content: await api().readFile(file.path),
                                });
                              } catch (e) {
                                error(e);
                              }
                            }}
                          >
                            <FileCode2 size={13} />
                            <span>{file.path}</span>
                          </button>
                        ))}
                        {!project.files.length && (
                          <p>
                            No supported source files found. Choose a folder with code or
                            documentation.
                          </p>
                        )}
                      </div>
                      {(project.truncated || project.files.length > 80) && (
                        <div className="tree-note">
                          Showing {Math.min(80, project.files.length)} of {project.files.length}{' '}
                          indexed files{project.truncated ? ' · scan limit reached' : ''}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="source-empty">
                      <div className="skeleton-file">
                        <span />
                        <i />
                      </div>
                      <div className="skeleton-file">
                        <span />
                        <i />
                      </div>
                      <div className="skeleton-file">
                        <span />
                        <i />
                      </div>
                      <p>
                        Give your story some context.
                        <br />
                        We’ll learn how to run your app.
                      </p>
                    </div>
                  )}
                  <div className="prompt-area">
                    <label htmlFor="prompt">
                      What do you want to teach?
                      <Sparkles size={14} />
                    </label>
                    <textarea
                      id="prompt"
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      disabled={!!busy}
                      maxLength={6000}
                      placeholder="e.g. Walk a new user through creating an account, adding their first project, and inviting a teammate."
                      rows={6}
                    />
                    <div className="prompt-footer">
                      <span>Describe the audience, start state and outcome.</span>
                      <span>{prompt.length}/6000</span>
                    </div>
                    <label className="ai-toggle">
                      <input
                        type="checkbox"
                        checked={useAI}
                        disabled={!config.aiAvailable || !!busy}
                        onChange={(e) => setUseAI(e.target.checked)}
                      />
                      <span>AI walkthrough</span>
                      <span className="badge">{config.aiAvailable ? 'AVAILABLE' : 'OPTIONAL'}</span>
                    </label>
                    <button
                      className="agent-selector text-button"
                      disabled={!!busy}
                      onClick={() => setAISettingsOpen(true)}
                    >
                      {config.model}
                      <ChevronRight size={12} />
                      <span>{config.aiAvailable ? 'Connected' : 'Set up'}</span>
                    </button>
                    <p className="privacy-note">
                      {useAI
                        ? `Your signed-in ${config.model} CLI studies the project. Remotion renders the tutorial on your computer.`
                        : config.aiAvailable
                          ? 'Enable to plan and record the app journey described in your prompt.'
                          : 'Connect Codex or Google Gemini to use your existing AI subscription.'}
                    </p>
                    <ProductionControls
                      settings={production}
                      onChange={setProduction}
                      disabled={!!busy}
                      onPresentation={() => {
                        setStyle((current) => studioPresentation(current));
                        setNotice({
                          text: 'Studio presentation applied. Review your branding, layout and audio in the preview.',
                        });
                      }}
                    />
                    <PromptAssistant
                      prompt={prompt}
                      projectKey={project?.root || ''}
                      disabled={!!busy || !useAI || !config.aiAvailable}
                      api={api}
                      onPrompt={setPrompt}
                      onBusy={(value) => {
                        setBusy(value ? 'research' : null);
                        if (value) setResearch([]);
                      }}
                      onError={error}
                    />
                    <button
                      className="primary generate"
                      onClick={generate}
                      disabled={!project || prompt.trim().length < 10 || !!busy}
                    >
                      {busy === 'plan' ? (
                        <Loader2 className="spin" size={16} />
                      ) : (
                        <Sparkles size={16} />
                      )}{' '}
                      {busy === 'plan' ? 'Producing tutorial…' : 'Generate walkthrough'}
                      {busy !== 'plan' && <ArrowUpRight size={15} />}
                    </button>
                  </div>
                  {busy === 'plan' && (
                    <button
                      className="configure-ai text-button"
                      onClick={() => api().cancelGeneration().catch(error)}
                    >
                      Cancel generation
                    </button>
                  )}
                  {!config.aiAvailable && (
                    <button
                      className="configure-ai text-button"
                      onClick={() => setAISettingsOpen(true)}
                    >
                      <KeyRound size={12} />
                      Connect your AI agent
                    </button>
                  )}
                  <div className="read-only">
                    <span />
                    Source research is read-only
                  </div>
                </section>
                <section className="preview-panel">
                  <div className="preview-heading">
                    <div>
                      <span className="preview-dot" />
                      LIVE PREVIEW
                    </div>
                    <span>
                      {hasPlan ? 'YOUR TUTORIAL' : 'SAMPLE TUTORIAL'}
                      <MonitorPlay size={14} />
                    </span>
                  </div>
                  <div className={`player-wrap ${style.format}`}>
                    <Player
                      initialFrame={20}
                      ref={player}
                      component={Tutorial}
                      inputProps={{ plan, style }}
                      compositionWidth={size.width}
                      compositionHeight={size.height}
                      durationInFrames={totalFrames(plan, style.fps)}
                      fps={style.fps}
                      controls
                      style={{
                        width: '100%',
                        maxHeight: 520,
                        aspectRatio: `${size.width}/${size.height}`,
                      }}
                      acknowledgeRemotionLicense
                    />
                  </div>
                  <div className="preview-details">
                    <div>
                      <h2>{plan.title}</h2>
                      <span>
                        {plan.scenes.length} scenes <i /> {time(seconds)} <i /> {style.fps} fps
                      </span>
                    </div>
                    <span className="resolution">
                      {size.width} × {size.height}
                    </span>
                  </div>
                  <div className="story-note">
                    <div className="note-icon">
                      <Sparkles size={16} />
                    </div>
                    <div>
                      <strong>
                        {hasPlan
                          ? 'A clear journey, one step at a time.'
                          : 'The possibilities start here.'}
                      </strong>
                      <p>
                        {hasPlan
                          ? plan.summary
                          : 'This is a sample of what your tutorial can look like. Connect a project, describe your idea, and make it yours.'}
                      </p>
                    </div>
                  </div>
                  {research.length > 0 && (
                    <details className="research-trail" open={busy === 'plan' ? true : undefined}>
                      <summary>
                        {busy === 'plan'
                          ? 'Research in progress'
                          : `Research activity · ${research.filter((e) => e.kind === 'read').length} file reads`}
                      </summary>
                      <ol>
                        {research.map((event, i) => (
                          <li key={i}>
                            <span className={`research-kind ${event.kind}`}>{event.kind}</span>
                            {event.message}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                  <div className="preview-bottom">
                    <span>
                      <CheckCircle2 size={14} /> Preview and export use the same composition
                    </span>
                    <span>
                      Powered by Remotion <ArrowUpRight size={12} />
                    </span>
                  </div>
                </section>
                <section id="appearance" className="style-panel card">
                  <div className="panel-heading">
                    <span>
                      <Settings2 size={17} />
                      Make it yours
                    </span>
                    <span className="step-label">02</span>
                  </div>
                  <div className="style-body">
                    <button
                      className="secondary"
                      onClick={() => setStyle((current) => modernWalkthroughStyle(current))}
                    >
                      Apply Modern walkthrough
                    </button>
                    <p className="hint">
                      Clean light background, blue accents and a rounded spotlight frame.
                    </p>
                    <BrandControls style={style} onChange={setStyle} onChooseLogo={chooseLogo} />
                    <label className="field-label">Visual theme</label>
                    <div className="theme-list">
                      {(
                        [
                          { id: 'midnight', name: 'Studio dark', desc: 'Focused & cinematic' },
                          { id: 'paper', name: 'Editorial light', desc: 'Clean & considered' },
                          { id: 'forest', name: 'Evergreen', desc: 'Calm & distinctive' },
                        ] as const
                      ).map((theme) => (
                        <button
                          key={theme.id}
                          className={`theme-option ${style.theme === theme.id ? 'selected' : ''}`}
                          onClick={() =>
                            setStyle((current) => ({
                              ...current,
                              theme: theme.id,
                              background: undefined,
                              textColor: undefined,
                            }))
                          }
                        >
                          <span className={`theme-swatch ${theme.id}`}>
                            <span />
                            <i />
                          </span>
                          <span>
                            <strong>{theme.name}</strong>
                            <small>{theme.desc}</small>
                          </span>
                          {style.theme === theme.id && <CheckCircle2 size={16} />}
                        </button>
                      ))}
                    </div>
                    <label className="field-label" htmlFor="accent">
                      Accent color
                    </label>
                    <div className="accent-row">
                      <div className="color-input">
                        <input
                          id="accent"
                          aria-label="Custom accent color"
                          type="color"
                          value={style.accent}
                          onChange={(e) => updateStyle('accent', e.target.value)}
                        />
                        <span>{style.accent.toUpperCase()}</span>
                      </div>
                      {['#4DA6FF', '#bcf27c', '#b9a3f7', '#f5ae85'].map((c) => (
                        <button
                          key={c}
                          className={`color-swatch ${style.accent === c ? 'chosen' : ''}`}
                          style={{ background: c }}
                          aria-label={`Set accent ${c}`}
                          onClick={() => updateStyle('accent', c)}
                        />
                      ))}
                    </div>
                    <label className="field-label" htmlFor="brand">
                      Brand signature
                    </label>
                    <input
                      className="text-input"
                      id="brand"
                      value={style.brand}
                      maxLength={40}
                      onChange={(e) => updateStyle('brand', e.target.value)}
                      placeholder="Your brand name"
                    />
                    <label className="field-label" htmlFor="walkthrough-layout">
                      Walkthrough presentation
                    </label>
                    <select
                      id="walkthrough-layout"
                      value={style.walkthroughLayout || 'spotlight'}
                      onChange={(e) =>
                        updateStyle(
                          'walkthroughLayout',
                          e.target.value as VideoStyle['walkthroughLayout'],
                        )
                      }
                    >
                      <option value="spotlight">Spotlight · App takes center stage</option>
                      <option value="studio">Studio · Framed with chapter title</option>
                      <option value="minimal">Minimal · Full-screen recording</option>
                      <option value="editorial">Editorial split · Text left, app right</option>
                    </select>
                    {style.walkthroughLayout === 'editorial' && (
                      <>
                        <label className="field-label" htmlFor="editorial-text-size">
                          Instruction text size{' '}
                          <span>{Math.round((style.editorialTextScale ?? 1) * 100)}%</span>
                        </label>
                        <input
                          id="editorial-text-size"
                          type="range"
                          min={80}
                          max={125}
                          step={5}
                          value={(style.editorialTextScale ?? 1) * 100}
                          onChange={(e) =>
                            updateStyle('editorialTextScale', Number(e.target.value) / 100)
                          }
                        />
                        <p className="hint">
                          Large instructions on the left, real app footage on the right. Try 16:9
                          for the most room.
                        </p>
                      </>
                    )}
                    <label className="caption-toggle">
                      <span>
                        <strong>Step indicator</strong>
                        <small>Show progress through the journey</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={style.showStepNumbers !== false}
                        onChange={(e) => updateStyle('showStepNumbers', e.target.checked)}
                      />
                    </label>
                    <label className="field-label" htmlFor="font">
                      Typography
                    </label>
                    <select
                      id="font"
                      value={style.font}
                      onChange={(e) => updateStyle('font', e.target.value as VideoStyle['font'])}
                    >
                      <option value="sans">Modern sans</option>
                      <option value="mono">Developer mono</option>
                    </select>
                    <label className="field-label">Frame format</label>
                    <div className="format-options">
                      {(
                        [
                          { id: 'landscape', label: '16:9' },
                          { id: 'portrait', label: '9:16' },
                          { id: 'square', label: '1:1' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          className={style.format === f.id ? 'selected' : ''}
                          onClick={() => updateStyle('format', f.id)}
                        >
                          <span className={`format-icon ${f.id}`} />
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <label className="field-label" htmlFor="fps">
                      Frame rate
                    </label>
                    <select
                      id="fps"
                      value={style.fps}
                      onChange={(e) =>
                        updateStyle('fps', Number(e.target.value) as VideoStyle['fps'])
                      }
                    >
                      <option value={24}>24 fps · Cinematic</option>
                      <option value={30}>30 fps · Standard</option>
                      <option value={60}>60 fps · Smooth</option>
                    </select>
                    <label className="caption-toggle">
                      <span>
                        <strong>Walkthrough captions</strong>
                        <small>Keep the story accessible</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={style.captions}
                        onChange={(e) => updateStyle('captions', e.target.checked)}
                      />
                    </label>
                    <p className="style-footnote">
                      Recorded app walkthroughs. Caption-led.
                      <br />
                      Browser & simulator recordings.
                    </p>
                  </div>
                </section>
              </div>
              {hasPlan && (
                <QualityPanel
                  document={doc}
                  disabled={!!busy}
                  onApply={(next) => {
                    setPlan(next.plan);
                    setStyle(next.style);
                    setNotice({
                      text: 'Production adjustment applied. Preview the result before export.',
                    });
                  }}
                  onScene={(id) => {
                    const index = plan.scenes.findIndex((s) => s.id === id);
                    if (index >= 0) {
                      selectScene(index);
                      setEditing(plan.scenes[index]);
                    }
                  }}
                  onVoice={() => setTab('voiceover')}
                />
              )}
              {hasPlan && (
                <FollowupPanel
                  key={revisionEpoch}
                  document={doc}
                  options={walkthroughOptions}
                  hasProject={!!project}
                  disabled={!!busy}
                  api={api}
                  onBusy={(value) => {
                    setBusy(value ? 'revise' : null);
                    if (value) setResearch([]);
                  }}
                  onError={error}
                  onApply={(next) => {
                    setPlan(next.plan);
                    setStyle(next.style);
                    setRevisions(next.revisions);
                    setActive((index) => Math.min(index, next.plan.scenes.length - 1));
                    setNotice({
                      text: 'Follow-up applied. Existing footage and settings are preserved where unchanged.',
                    });
                  }}
                />
              )}
              {hasPlan && (
                <VoiceoverPanel
                  key={`voices-${revisionEpoch}`}
                  scenes={plan.scenes}
                  activeSceneId={plan.scenes[active]?.id}
                  disabled={!!busy}
                  api={api}
                  onScenes={(update) =>
                    setPlan((current) => ({ ...current, scenes: update(current.scenes) }))
                  }
                  onBusy={(value) => {
                    if (value) player.current?.pause();
                    setBusy(value ? 'voice' : null);
                  }}
                  onError={error}
                />
              )}
              <SoundPanel
                settings={style.sound || defaultSound}
                scenes={plan.scenes}
                activeSceneId={plan.scenes[active]?.id}
                onChange={(update) =>
                  setStyle((current) => ({
                    ...current,
                    sound: update(current.sound || defaultSound),
                  }))
                }
                chooseAudio={() => api().chooseAudio()}
                onError={error}
              />
              <RuntimePanel
                status={runner}
                options={walkthroughOptions}
                onOptions={setWalkthroughOptions}
                api={api}
                onError={error}
                disabled={!project || !!busy}
                capabilities={capabilities}
                framework={framework}
                onRefresh={async () => {
                  try {
                    const state = await api().runtimeConfig();
                    setCapabilities(state.toolchain);
                    setFramework(state.framework);
                    setRunner(state.status);
                  } catch (e) {
                    error(e);
                  }
                }}
              />
              <section className="storyboard-section" id="storyboard">
                <div className="section-heading">
                  <div>
                    <div className="eyebrow">A STORY, ONE SCENE AT A TIME</div>
                    <h2>
                      Your storyboard <span>{String(plan.scenes.length).padStart(2, '0')}</span>
                    </h2>
                  </div>
                  <div className="storyboard-actions">
                    <span>{time(seconds)} total runtime</span>
                    <button
                      className="secondary compact"
                      disabled={plan.scenes.length >= 20}
                      onClick={addScene}
                    >
                      <Plus size={15} />
                      Add scene
                    </button>
                  </div>
                </div>
                <div className="scene-list">
                  {plan.scenes.map((scene, index) => (
                    <article
                      className={`scene-card ${active === index ? 'selected' : ''}`}
                      key={scene.id}
                    >
                      <button
                        className={`scene-thumbnail ${scene.kind}`}
                        onClick={() => selectScene(index)}
                        aria-label={`Preview scene ${index + 1}: ${scene.title}`}
                      >
                        <span className="scene-number">{String(index + 1).padStart(2, '0')}</span>
                        {scene.kind === 'demo' && scene.image ? (
                          <img
                            className="scene-demo-image"
                            src={scene.image}
                            alt="Captured local app page"
                          />
                        ) : scene.kind === 'code' ? (
                          <>
                            <Code2 size={22} />
                            <div className="mini-code">
                              <i />
                              <i />
                              <i />
                            </div>
                          </>
                        ) : (
                          <>
                            <span className="mini-kicker">
                              {scene.kind === 'intro'
                                ? 'LET’S GET STARTED'
                                : scene.kind === 'outro'
                                  ? 'THE TAKEAWAY'
                                  : 'NEXT UP'}
                            </span>
                            <strong>{scene.title}</strong>
                            <div className="mini-line" />
                          </>
                        )}
                        <span className="scene-duration">{time(scene.duration)}</span>
                      </button>
                      <div className="scene-info">
                        <span className="scene-type">
                          {scene.kind === 'demo'
                            ? 'RECORDED WALKTHROUGH'
                            : scene.kind === 'code'
                              ? 'CODE WALKTHROUGH'
                              : scene.kind === 'intro'
                                ? 'INTRODUCTION'
                                : scene.kind === 'outro'
                                  ? 'CONCLUSION'
                                  : 'CHAPTER'}
                        </span>
                        <button className="scene-title" onClick={() => setEditing(scene)}>
                          {scene.title}
                        </button>
                        <div className="scene-actions">
                          <button className="text-button" onClick={() => setEditing(scene)}>
                            Edit scene <ChevronRight size={12} />
                          </button>
                          <div>
                            <button
                              className="icon-button small"
                              aria-label={`Move scene ${index + 1} earlier`}
                              disabled={index === 0}
                              onClick={() => move(index, -1)}
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              className="icon-button small"
                              aria-label={`Move scene ${index + 1} later`}
                              disabled={index === plan.scenes.length - 1}
                              onClick={() => move(index, 1)}
                            >
                              <ArrowDown size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}
          <footer className="workspace-footer">
            <span>
              <Square size={11} /> Built for the way you teach.
            </span>
            <span>LOCAL FIRST. CREATOR FOCUSED.</span>
          </footer>
        </main>
      </div>
      {notice && (
        <div
          className={`toast ${notice.error ? 'error' : ''}`}
          role={notice.error ? 'alert' : 'status'}
        >
          <span>{notice.text}</span>
          <button
            className="icon-button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
          >
            <X size={16} />
          </button>
        </div>
      )}
      {editing && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditing(null);
          }}
        >
          <section
            className="modal scene-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-title"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">MAKE EVERY SCENE COUNT</div>
                <h2 id="edit-title">Edit scene</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setEditing(null)}
                aria-label="Close scene editor"
              >
                <X size={20} />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPlan((p) => ({
                  ...p,
                  scenes: p.scenes.map((s) => (s.id === editing.id ? editing : s)),
                }));
                setHasPlan(true);
                setEditing(null);
              }}
            >
              <label className="field-label" htmlFor="scene-title">
                Scene title
              </label>
              <input
                autoFocus
                className="text-input"
                id="scene-title"
                required
                maxLength={100}
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
              />
              <div className="form-row">
                <div>
                  <label className="field-label" htmlFor="scene-kind">
                    Scene type
                  </label>
                  <select
                    id="scene-kind"
                    value={editing.kind}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        kind: e.target.value as Scene['kind'],
                        video: e.target.value === 'demo' ? editing.video : undefined,
                        steps: e.target.value === 'demo' ? editing.steps : undefined,
                      })
                    }
                  >
                    <option value="intro">Introduction</option>
                    <option value="chapter">Chapter</option>
                    <option value="code">Code walkthrough</option>
                    <option value="demo" disabled={!editing.image && !editing.video}>
                      App walkthrough (recorded)
                    </option>
                    <option value="outro">Conclusion</option>
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="scene-duration">
                    Duration (seconds)
                  </label>
                  <input
                    className="text-input"
                    type="number"
                    min={4}
                    max={60}
                    required
                    id="scene-duration"
                    value={editing.duration}
                    onChange={(e) => setEditing({ ...editing, duration: Number(e.target.value) })}
                  />
                </div>
              </div>
              <label className="field-label" htmlFor="scene-caption">
                Explanation / captions
              </label>
              <textarea
                id="scene-caption"
                required
                maxLength={900}
                rows={4}
                value={editing.narration}
                onChange={(e) => setEditing({ ...editing, narration: e.target.value })}
              />
              {editing.kind === 'demo' && editing.image && (
                <img className="edit-demo-image" src={editing.image} alt="Captured demo scene" />
              )}
              {editing.kind === 'code' && (
                <>
                  <label className="field-label" htmlFor="scene-file">
                    Source label
                  </label>
                  <input
                    className="text-input"
                    id="scene-file"
                    maxLength={300}
                    value={editing.file}
                    onChange={(e) => setEditing({ ...editing, file: e.target.value })}
                  />
                  <label className="field-label" htmlFor="scene-code">
                    Code excerpt <span>First 13 lines appear in the video</span>
                  </label>
                  <textarea
                    className="code-input"
                    id="scene-code"
                    maxLength={5000}
                    rows={8}
                    value={editing.code}
                    onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                  />
                </>
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  className="danger text-button"
                  disabled={plan.scenes.length <= 2}
                  onClick={() => {
                    setPlan((p) => ({ ...p, scenes: p.scenes.filter((s) => s.id !== editing.id) }));
                    setActive(0);
                    setEditing(null);
                  }}
                >
                  <Trash2 size={15} />
                  Delete scene
                </button>
                <button className="primary" type="submit">
                  <Check size={16} />
                  Save scene
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {aiSettingsOpen && (
        <AIConnectionsDialog
          config={config}
          api={api}
          onConfig={(next) => {
            setConfig(next);
            setUseAI(next.aiAvailable);
          }}
          onClose={() => setAISettingsOpen(false)}
        />
      )}
      {source && (
        <div className="modal-backdrop">
          <section
            className="modal source-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="source-title"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">SOURCE PREVIEW · READ ONLY</div>
                <h2 id="source-title">{source.path}</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setSource(null)}
                aria-label="Close source preview"
              >
                <X size={20} />
              </button>
            </div>
            <pre>{source.content}</pre>
          </section>
        </div>
      )}
      {exportDialog && (
        <div className="modal-backdrop">
          <section
            className="modal export-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-title"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">LET YOUR WORK DO THE TALKING</div>
                <h2 id="export-title">Ready for the final cut?</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setExportDialog(false)}
                aria-label="Close export dialog"
              >
                <X size={20} />
              </button>
            </div>
            <p>Your current storyboard and style will be rendered into an MP4 on your computer.</p>
            <div className="export-specs">
              <span>
                FORMAT<strong>H.264 · MP4</strong>
              </span>
              <span>
                RESOLUTION
                <strong>
                  {size.width} × {size.height}
                </strong>
              </span>
              <span>
                DURATION
                <strong>
                  {time(seconds)} · {style.fps} fps
                </strong>
              </span>
            </div>
            <p className="muted">
              A recorded app walkthrough with captions, titles, and your branding. Choose the
              destination in the next step.
            </p>
            <label className="export-subtitles">
              <input
                type="checkbox"
                checked={production.subtitles}
                onChange={(e) =>
                  setProduction((current) => ({ ...current, subtitles: e.target.checked }))
                }
              />
              Save editable subtitles (.srt) alongside the MP4
            </label>
            <p className="sound-description">
              Subtitles use the scene scripts and approximate narration timing. Preview for accuracy
              before publishing.
            </p>
            <div className="export-quality-summary" role="status">
              {exportBlockers.length
                ? `${exportBlockers.length} narration issue(s) must be resolved before rendering.`
                : qualityIssues.length
                  ? `${qualityIssues.length} item(s) to review. Check pacing and complete playback before sharing.`
                  : 'Technical production checks passed.'}
              <button
                className="text-button"
                onClick={() => {
                  setExportDialog(false);
                  setTab('quality');
                }}
              >
                Review production checks
              </button>
            </div>
            <div className="modal-actions">
              <button className="secondary" onClick={() => setExportDialog(false)}>
                Keep editing
              </button>
              <button className="primary" disabled={!!exportBlockers.length} onClick={startExport}>
                <Download size={16} />
                Render video
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
