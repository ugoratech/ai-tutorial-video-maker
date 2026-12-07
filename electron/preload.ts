import { contextBridge, ipcRenderer } from 'electron';
import type { StudioAPI, RenderStatus } from '../src/shared/types';
const api: StudioAPI = {
  researchPrompt: (prompt) => ipcRenderer.invoke('prompt:research', prompt),
  generateVoice: (input) => ipcRenderer.invoke('voice:generate', input),
  cancelVoice: () => ipcRenderer.invoke('voice:cancel'),
  saveVoiceRecording: (input) => ipcRenderer.invoke('voice:recording', input),
  selectProject: () => ipcRenderer.invoke('project:select'),
  readFile: (path) => ipcRenderer.invoke('project:read', path),
  generate: (input) => ipcRenderer.invoke('plan:generate', input),
  revise: (input) => ipcRenderer.invoke('plan:revise', input),
  config: () => ipcRenderer.invoke('app:config'),
  selectAgent: (provider) => ipcRenderer.invoke('agents:select', provider),
  setupAgent: (provider) => ipcRenderer.invoke('agents:setup', provider),
  locateAgent: (provider) => ipcRenderer.invoke('agents:locate', provider),
  cancelGeneration: () => ipcRenderer.invoke('plan:cancel'),
  chooseLogo: () => ipcRenderer.invoke('brand:logo'),
  chooseAudio: () => ipcRenderer.invoke('sound:choose'),
  runtimeConfig: () => ipcRenderer.invoke('project:runtime'),
  startProject: (options) => ipcRenderer.invoke('project:start', options),
  stopProject: () => ipcRenderer.invoke('project:stop'),
  prepareWalkthrough: (options) => ipcRenderer.invoke('walkthrough:prepare', options),
  recordWalkthrough: (input) => ipcRenderer.invoke('walkthrough:record', input),
  resolveMedia: (doc) => ipcRenderer.invoke('document:resolve-media', doc),
  captureProject: (route) => ipcRenderer.invoke('project:capture', route),
  onResearch: (callback) => {
    const listener = (_: unknown, event: import('../src/shared/types').ResearchEvent) =>
      callback(event);
    ipcRenderer.on('plan:activity', listener);
    return () => ipcRenderer.removeListener('plan:activity', listener);
  },
  onRunner: (callback) => {
    const listener = (_: unknown, status: import('../src/shared/types').RunnerStatus) =>
      callback(status);
    ipcRenderer.on('project:status', listener);
    return () => ipcRenderer.removeListener('project:status', listener);
  },
  save: (doc) => ipcRenderer.invoke('document:save', doc),
  load: () => ipcRenderer.invoke('document:load'),
  render: (doc) => ipcRenderer.invoke('video:render', doc),
  cancelRender: () => ipcRenderer.invoke('video:cancel'),
  revealOutput: () => ipcRenderer.invoke('video:reveal'),
  onRender: (callback) => {
    const listener = (_: unknown, status: RenderStatus) => callback(status);
    ipcRenderer.on('video:progress', listener);
    return () => ipcRenderer.removeListener('video:progress', listener);
  },
};
contextBridge.exposeInMainWorld('studio', api);
