import fs from 'node:fs';
import path from 'node:path';
import type { AgentConfig, ModelRef } from '../shared/types.ts';
import { ROOT } from './store.ts';

/**
 * Agents defined in plain-English files (teams/<team>/agents/<name>.md), so a person can read and tweak
 * one agent without touching the canvas or JSON. The file is read on every run, so a saved change applies
 * to the next run.
 *
 *   ---
 *   name: Social Writer
 *   model: sonnet            # haiku | sonnet | opus | default | provider/model
 *   tools: read_file, write_file
 *   skills: humanizer
 *   runs_for: linkedin-post, x-thread
 *   ---
 *   ## Instructions   (what the agent is, its rules)
 *   ## Task           (the message it gets each run; {{input}}, {{node.<Label>}} work here)
 *   Any other section is notes for people and is not sent to the agent.
 */

export const TEAMS_DIR = path.join(ROOT, 'teams');

export function teamPath(rel: string): string {
  const clean = rel.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^teams\//, '');
  const abs = path.resolve(TEAMS_DIR, clean);
  const r = path.relative(TEAMS_DIR, abs);
  if (r.startsWith('..') || path.isAbsolute(r) || !abs.endsWith('.md')) throw new Error(`"${rel}" is not a .md file inside teams/`);
  return abs;
}

export interface AgentFile {
  label: string;
  cfg: Partial<AgentConfig>;
  prompt?: string;
  runsFor: string[];
  summary: string; // the first paragraph under the title, for people
}

const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const yes = (v?: string) => /^(yes|true|on|1)$/i.test((v ?? '').trim());

function model(v?: string): ModelRef | undefined {
  const m = (v ?? '').trim().toLowerCase();
  if (!m || m === 'default') return undefined;
  if (m.includes('/')) {
    const [provider, ...rest] = (v ?? '').trim().split('/');
    return { provider, model: rest.join('/') };
  }
  return { provider: 'claude-cli', model: m };
}

export function parseAgentFile(md: string): AgentFile {
  const src = md.replace(/\r/g, '');
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  const meta: Record<string, string> = {};
  for (const line of (fm?.[1] ?? '').split('\n')) {
    const kv = /^([A-Za-z_ -]+?)\s*:\s*(.*)$/.exec(line);
    if (kv) meta[kv[1].trim().toLowerCase().replace(/[ -]/g, '_')] = kv[2].replace(/(^|\s+)#\s.*$/, '').trim();
  }
  const body = fm ? src.slice(fm[0].length) : src;
  const sections = new Map<string, string>();
  let cur = '_intro';
  for (const line of body.split('\n')) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) {
      cur = h[1].toLowerCase();
      continue;
    }
    sections.set(cur, (sections.get(cur) ?? '') + line + '\n');
  }
  const pick = (...names: string[]) => names.map((n) => sections.get(n)?.trim()).find(Boolean);
  const intro = (sections.get('_intro') ?? '').replace(/^#\s.*$/m, '').trim();
  const instructions = pick('instructions', 'what it does', 'rules') ?? intro;
  const prompt = pick('task', 'task each run', 'message each run');

  const cfg: Partial<AgentConfig> = { instructions };
  if (meta.name) cfg.name = meta.name;
  if (meta.role) cfg.role = meta.role;
  const mr = model(meta.model);
  if (mr) cfg.model = mr;
  if ('tools' in meta) cfg.tools = list(meta.tools);
  if ('skills' in meta) cfg.skills = list(meta.skills);
  if ('shell' in meta) cfg.shell = yes(meta.shell);
  if (meta.max_steps) cfg.maxSteps = Math.max(1, parseInt(meta.max_steps, 10) || 6);
  if (meta.output) cfg.outputFormat = (['text', 'markdown', 'json'].includes(meta.output) ? meta.output : 'markdown') as AgentConfig['outputFormat'];
  if (meta.ask_before) cfg.approval = (['always', 'never', 'side-effects'].includes(meta.ask_before) ? meta.ask_before : 'side-effects') as AgentConfig['approval'];
  if (meta.temperature) cfg.temperature = Number(meta.temperature);
  if (meta.emoji) cfg.emoji = meta.emoji;
  if (meta.color) cfg.color = meta.color;
  return { label: meta.label || meta.name || 'Agent', cfg, prompt, runsFor: list(meta.runs_for), summary: intro.split('\n\n')[0] ?? '' };
}

export function readAgentFile(rel: string): AgentFile {
  return parseAgentFile(fs.readFileSync(teamPath(rel), 'utf8'));
}
