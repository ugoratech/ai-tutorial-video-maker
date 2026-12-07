import { readdir, readFile, stat, realpath } from 'node:fs/promises';
import path from 'node:path';
import ignore from 'ignore';
import type { Project, SourceFile } from '../src/shared/types';
const excluded = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  'vendor',
  'release',
  '.idea',
  '.vscode',
]);
const supported =
  /\.(tsx?|jsx?|mjs|cjs|json|md|mdx|css|scss|html|py|rs|go|java|kt|swift|vue|svelte|ya?ml|toml|sql|sh|dart|xml|plist|pbxproj|gradle|properties)$/i;
export const isSafeFile = (name: string) =>
  !/(^|\/)(\.env[^/]*|[^/]*(secret|credential|private[._-]?key)[^/]*|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i.test(
    name,
  ) && supported.test(name);
export async function scanProject(root: string): Promise<Project> {
  root = await realpath(root);
  const files: Project['files'] = [];
  let visited = 0,
    truncated = false;
  const rules = ignore();
  try {
    rules.add(await readFile(path.join(root, '.gitignore'), 'utf8'));
  } catch {}
  async function walk(dir: string, depth: number) {
    if (depth > 10) {
      truncated = true;
      return;
    }
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (++visited > 12000 || files.length >= 1500) {
        truncated = true;
        return;
      }
      if (entry.isSymbolicLink() || entry.name.startsWith('.') || excluded.has(entry.name))
        continue;
      const absolute = path.join(dir, entry.name),
        relative = path.relative(root, absolute).split(path.sep).join('/');
      if (rules.ignores(relative + (entry.isDirectory() ? '/' : ''))) continue;
      if (entry.isDirectory()) {
        await walk(absolute, depth + 1);
        continue;
      }
      if (entry.isFile() && isSafeFile(relative)) {
        const info = await stat(absolute);
        if (info.size <= 100000) files.push({ path: relative, size: info.size });
      }
    }
  }
  await walk(root, 0);
  return { name: path.basename(root), root, files, truncated };
}
export async function readProjectFile(project: Project, relative: string): Promise<string> {
  if (!project.files.some((f) => f.path === relative))
    throw new Error('This file is not part of the selected project.');
  const absolute = await realpath(path.resolve(project.root, relative));
  if (!absolute.startsWith(project.root + path.sep))
    throw new Error('File is outside the selected project.');
  const info = await stat(absolute);
  if (info.size > 100000) throw new Error('File is too large.');
  return (await readFile(absolute, 'utf8')).replace(/\u0000/g, '').slice(0, 16000);
}
export async function collectSources(project: Project, prompt: string): Promise<SourceFile[]> {
  const words = prompt
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);
  const ranked = [...project.files].sort((a, b) => score(b.path) - score(a.path));
  function score(file: string) {
    return (
      words.reduce((s, w) => s + (file.toLowerCase().includes(w) ? 5 : 0), 0) +
      (/(^|\/)(readme\.md|package\.json)$/i.test(file) ? 10 : 0) +
      (/(index|app|main)\.(tsx?|jsx?|py)$/i.test(file) ? 3 : 0)
    );
  }
  const sources: SourceFile[] = [];
  let budget = 65000;
  for (const file of ranked.slice(0, 18)) {
    try {
      const content = (await readProjectFile(project, file.path)).slice(0, Math.min(budget, 6000));
      if (content) {
        sources.push({ path: file.path, content });
        budget -= content.length;
      }
      if (budget <= 0) break;
    } catch {}
  }
  return sources;
}

// Full bounded reads support later line ranges, not only a file's opening section.
export async function readSource(project: Project, relative: string): Promise<string> {
  await readProjectFile(project, relative);
  const absolute = await realpath(path.resolve(project.root, relative));
  if (!absolute.startsWith(project.root + path.sep))
    throw new Error('File is outside the selected project.');
  const info = await stat(absolute);
  if (info.size > 100000) throw new Error('File is too large.');
  return (await readFile(absolute, 'utf8')).replace(/\u0000/g, '');
}
export async function projectScripts(project: Project) {
  if (!project.files.some((file) => file.path === 'package.json')) return [];
  const manifest = JSON.parse(await readSource(project, 'package.json'));
  return Object.entries(manifest.scripts || {})
    .filter(
      ([name, value]) => /^[a-zA-Z0-9][a-zA-Z0-9:_-]*$/.test(name) && typeof value === 'string',
    )
    .map(([name, command]) => ({ name, command: String(command).slice(0, 1500) }));
}
