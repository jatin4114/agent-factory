import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SkillInfo } from '../shared/types.ts';
import { DATA_DIR, WORKSPACE } from './store.ts';

/**
 * Claude Code skills (folders with a SKILL.md) that agents on the Claude plan can use.
 * Found in workspace/skills (installed from GitHub here) and ~/.claude/skills (the user's own).
 */
export const SKILLS_DIR = path.join(WORKSPACE, 'skills');
const ROOTS: { dir: string; source: SkillInfo['source'] }[] = [
  { dir: SKILLS_DIR, source: 'workspace' },
  { dir: path.join(os.homedir(), '.claude', 'skills'), source: 'user' },
];

function frontmatter(md: string): Record<string, string> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  const out: Record<string, string> = {};
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2').replace(/\\(["'\\])/g, '$1').replace(/''/g, "'");
  }
  return out;
}

function walk(dir: string, depth: number, found: string[]) {
  if (depth < 0) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  if (entries.some((e) => e.isFile() && e.name === 'SKILL.md')) {
    found.push(dir);
    return; // a skill's own subfolders (scripts, examples) are not separate skills
  }
  for (const e of entries) if ((e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.') && e.name !== 'node_modules') walk(path.join(dir, e.name), depth - 1, found);
}

export function listSkills(): SkillInfo[] {
  const seen = new Set<string>();
  const out: SkillInfo[] = [];
  for (const root of ROOTS) {
    const dirs: string[] = [];
    walk(root.dir, 4, dirs);
    for (const dir of dirs) {
      let fm: Record<string, string> = {};
      try {
        fm = frontmatter(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'));
      } catch {
        continue;
      }
      const name = (fm.name || path.basename(dir)).replace(/[^\w.-]/g, '-');
      if (seen.has(name)) continue; // workspace copy wins over a same-named user skill
      seen.add(name);
      out.push({ name, description: fm.description ?? '', dir, source: root.source });
    }
  }
  return out.sort((a, b) => (a.source === b.source ? a.name.localeCompare(b.name) : a.source === 'workspace' ? -1 : 1));
}

/** Clone (or update) a GitHub repo of skills into workspace/skills. Returns the skills it contains. */
export async function installSkills(url: string): Promise<SkillInfo[]> {
  const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?(?:[?#].*)?$/.exec(url.trim());
  if (!m) throw new Error('Paste a GitHub repo link, like https://github.com/owner/repo');
  const dest = path.join(SKILLS_DIR, `${m[1]}__${m[2]}`);
  fs.mkdirSync(SKILLS_DIR, { recursive: true });
  const git = (args: string[], cwd?: string) =>
    new Promise<void>((resolve, reject) =>
      execFile('git', args, { cwd, timeout: 120_000, windowsHide: true }, (e, _o, err) => (e ? reject(new Error(String(err || e.message).trim())) : resolve())),
    );
  try {
    if (fs.existsSync(path.join(dest, '.git'))) await git(['pull', '--ff-only'], dest);
    else await git(['clone', '--depth', '1', `https://github.com/${m[1]}/${m[2]}.git`, dest]);
  } catch (e) {
    const msg = (e as Error).message;
    throw new Error(/ENOENT|not recognized/i.test(msg) ? 'Git is not installed. Install it from git-scm.com, then try again.' : msg);
  }
  const found = listSkills().filter((s) => s.dir.startsWith(dest));
  if (!found.length) throw new Error('That repo has no SKILL.md, so it has no Claude Code skills.');
  return found;
}

/**
 * Build a throwaway Claude Code plugin folder whose skills/ entries are junctions to the chosen skills,
 * so `--plugin-dir` loads exactly those skills and nothing else.
 */
export function skillPlugin(names: string[], token: string): { pluginDir: string; dirs: string[]; missing: string[]; cleanup(): void } {
  const all = listSkills();
  const pluginDir = path.join(DATA_DIR, 'tmp', `skills-${token}`);
  const skillsDir = path.join(pluginDir, 'skills');
  fs.mkdirSync(skillsDir, { recursive: true });
  const dirs: string[] = [];
  const missing: string[] = [];
  for (const n of names) {
    const s = all.find((x) => x.name === n);
    if (!s) {
      missing.push(n);
      continue;
    }
    fs.symlinkSync(s.dir, path.join(skillsDir, s.name), 'junction');
    dirs.push(s.dir);
  }
  return {
    pluginDir,
    dirs,
    missing,
    cleanup() {
      // Remove each link itself first so a recursive delete can never reach the real skill files.
      for (const e of fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir) : []) {
        const p = path.join(skillsDir, e);
        try {
          fs.unlinkSync(p);
        } catch {
          try {
            fs.rmdirSync(p);
          } catch {
            /* leave it; never recurse into a link */
          }
        }
      }
      try {
        fs.rmdirSync(skillsDir);
        fs.rmdirSync(pluginDir);
      } catch {
        /* not empty: leave for manual cleanup rather than risk deleting through a link */
      }
    },
  };
}
