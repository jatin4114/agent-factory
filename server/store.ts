import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentDef, Approval, CustomTool, Flow, OutboxItem, Run, Settings } from '../shared/types.ts';
import type { ChatMessage } from './llm/index.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.AF_DATA_DIR ? path.resolve(process.env.AF_DATA_DIR) : path.join(ROOT, 'data');
export const WORKSPACE = process.env.AF_WORKSPACE ? path.resolve(process.env.AF_WORKSPACE) : path.join(ROOT, 'workspace');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(WORKSPACE, { recursive: true });
for (const d of ['inbox', 'outputs', 'apps', 'media']) fs.mkdirSync(path.join(WORKSPACE, d), { recursive: true });

export const PORT = Number(process.env.AF_PORT ?? 4317);

export const uid = (prefix = '') => prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

function writeAtomic(file: string, data: string) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/** A JSON-file backed collection kept in memory, written with a short debounce. */
export class Collection<T extends { id: string }> {
  private items = new Map<string, T>();
  private timer: NodeJS.Timeout | null = null;
  private file: string;

  constructor(name: string, private limit = 0, private sortKey?: (t: T) => number) {
    this.file = path.join(DATA_DIR, name + '.json');
    try {
      const arr = JSON.parse(fs.readFileSync(this.file, 'utf8')) as T[];
      for (const it of arr) this.items.set(it.id, it);
    } catch {
      /* first run */
    }
  }

  all(): T[] {
    const arr = [...this.items.values()];
    return this.sortKey ? arr.sort((a, b) => this.sortKey!(b) - this.sortKey!(a)) : arr;
  }
  get(id: string) {
    return this.items.get(id);
  }
  put(item: T) {
    this.items.set(item.id, item);
    this.prune();
    this.save();
    return item;
  }
  remove(id: string) {
    const ok = this.items.delete(id);
    this.save();
    return ok;
  }
  touch() {
    this.save();
  }
  private prune() {
    if (!this.limit || !this.sortKey || this.items.size <= this.limit) return;
    const sorted = this.all();
    for (const it of sorted.slice(this.limit)) this.items.delete(it.id);
  }
  private save() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 250);
  }
  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    writeAtomic(this.file, JSON.stringify(this.all(), null, 1));
  }
}

export const flows = new Collection<Flow>('flows', 0, (f) => f.updatedAt);
export const agents = new Collection<AgentDef>('agents', 0, (a) => a.updatedAt);
export const runs = new Collection<Run>('runs', 300, (r) => r.startedAt);
export const approvals = new Collection<Approval>('approvals', 500, (a) => a.createdAt);
export const outbox = new Collection<OutboxItem>('outbox', 1000, (o) => o.createdAt);
export const customTools = new Collection<CustomTool>('custom-tools', 0, (t) => t.updatedAt);
/** Agent conversations of active runs, so a run can resume mid-agent after the app restarts. */
export interface Checkpoint {
  id: string; // run id
  updatedAt: number;
  agents: Record<string, ChatMessage[]>;
  sessions?: Record<string, string>; // Claude Code session id per agent key
  done?: Record<string, string>; // results of side-effect calls already made (dedupe after resume)
}
export const checkpoints = new Collection<Checkpoint>('checkpoints', 0, (c) => c.updatedAt);

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export function defaultSettings(): Settings {
  return {
    providers: [
      { id: 'anthropic', name: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: '', enabled: true, models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'] },
      { id: 'openai', name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: '', enabled: true, models: ['gpt-5', 'gpt-5-mini'] },
      { id: 'openrouter', name: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', enabled: false, models: [] },
      { id: 'ollama', name: 'Ollama (local)', kind: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: 'ollama', enabled: true, models: ['qwen3:8b', 'llama3.1:8b'] },
      { id: 'gateway', name: 'My LLM Gateway', kind: 'openai', baseUrl: 'http://127.0.0.1:8080/v1', apiKey: '', enabled: false, models: ['smart', 'fast'] },
      { id: 'claude-cli', name: 'Claude plan (Claude Code)', kind: 'claude-cli', enabled: true, models: ['sonnet', 'opus', 'haiku', 'fable'] },
    ],
    defaultModel: { provider: 'claude-cli', model: 'sonnet' }, // Claude Pro/Max plan via Claude Code; no API key needed
    credentials: {},
    mcpServers: [],
    claudePath: 'claude',
    claudeAllowedTools: 'WebSearch,WebFetch',
    transcription: 'local-whisper',
    whisperModel: 'turbo', // large-v3-turbo: far better than base on Hindi and mixed speech, fast on a GPU
    transcriptLanguage: 'auto',
    carouselPack: 'auto',
    setupDone: false,
  };
}

let settingsCache: Settings | null = null;
export function getSettings(): Settings {
  if (settingsCache) return settingsCache;
  const def = defaultSettings();
  try {
    const s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) as Partial<Settings>;
    settingsCache = { ...def, ...s, credentials: s.credentials ?? {}, mcpServers: s.mcpServers ?? [] };
  } catch {
    settingsCache = def;
  }
  return settingsCache!;
}
export function saveSettings(s: Settings) {
  settingsCache = s;
  writeAtomic(SETTINGS_FILE, JSON.stringify(s, null, 2));
}

export function flushAll() {
  for (const c of [flows, agents, runs, approvals, outbox, customTools, checkpoints]) c.flush();
}

/** Resolve a user/agent supplied path inside the workspace. Throws if it escapes. */
export function wsPath(p: string): string {
  const clean = (p || '.').replace(/^workspace[\\/]/, '').replace(/^[\\/]+/, '');
  const abs = path.resolve(WORKSPACE, clean);
  const rel = path.relative(WORKSPACE, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Path "${p}" is outside the workspace`);
  return abs;
}
export const wsRel = (abs: string) => path.relative(WORKSPACE, abs).split(path.sep).join('/');
