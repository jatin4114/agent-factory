import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, wsPath, wsRel } from '../store.ts';
import { type Plugin, schema, str } from './types.ts';

const MEM_FILE = path.join(DATA_DIR, 'memory.json');
function loadMem(): Record<string, { value: string; at: number }> {
  try {
    return JSON.parse(fs.readFileSync(MEM_FILE, 'utf8'));
  } catch {
    return {};
  }
}

export const filesPlugin: Plugin = {
  id: 'files',
  name: 'Files',
  icon: 'folder',
  description: 'Read and write files in the workspace folder (sandboxed).',
  credentials: [],
  tools: [
    {
      name: 'list_files',
      description: 'List files in a workspace folder. Folders: inbox/ (your uploads), outputs/, media/, apps/.',
      parameters: schema({ dir: ['string', 'Folder relative to workspace, e.g. "inbox" (default root)'] }),
      async run(a) {
        const dir = wsPath(str(a.dir, '.'));
        const walk = (d: string, depth: number): string[] =>
          fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
            const p = path.join(d, e.name);
            if (e.isDirectory()) return depth < 2 && e.name !== 'node_modules' && !e.name.startsWith('.') ? [wsRel(p) + '/', ...walk(p, depth + 1)] : [wsRel(p) + '/'];
            return [`${wsRel(p)} (${(fs.statSync(p).size / 1024).toFixed(1)} KB)`];
          });
        return walk(dir, 0).slice(0, 300).join('\n') || '(empty)';
      },
    },
    {
      name: 'read_file',
      description: 'Read a text file from the workspace.',
      parameters: schema({ path: ['string', 'Path relative to workspace'] }, ['path']),
      async run(a) {
        const t = fs.readFileSync(wsPath(str(a.path)), 'utf8');
        return t.length > 30000 ? t.slice(0, 30000) + '\n…(truncated)' : t;
      },
    },
    {
      name: 'write_file',
      description: 'Create or overwrite a text file in the workspace (e.g. outputs/blog.md). Returns the saved path.',
      parameters: schema({ path: ['string', 'Path relative to workspace, e.g. outputs/post.md'], content: ['string', 'File contents'], append: ['boolean', 'Append instead of overwrite'] }, ['path', 'content']),
      async run(a) {
        const p = wsPath(str(a.path));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        if (a.append) fs.appendFileSync(p, str(a.content));
        else fs.writeFileSync(p, str(a.content));
        return `Saved workspace/${wsRel(p)}`;
      },
    },
  ],
};

export const memoryPlugin: Plugin = {
  id: 'memory',
  name: 'Memory',
  icon: 'brain',
  description: 'Long-term notes shared by all agents: brand voice, what worked, ideas backlog.',
  credentials: [],
  tools: [
    {
      name: 'remember',
      description: 'Save a note to long-term memory under a key (e.g. "brand_voice", "post_ideas"). Overwrites unless append is true.',
      parameters: schema({ key: ['string', 'Short key'], value: ['string', 'What to remember'], append: ['boolean', 'Append to the existing note'] }, ['key', 'value']),
      async run(a) {
        const mem = loadMem();
        const key = str(a.key).toLowerCase().replace(/\s+/g, '_');
        const prev = mem[key]?.value;
        mem[key] = { value: a.append && prev ? `${prev}\n${str(a.value)}` : str(a.value), at: Date.now() };
        fs.writeFileSync(MEM_FILE, JSON.stringify(mem, null, 2));
        return `Remembered "${key}"`;
      },
    },
    {
      name: 'recall',
      description: 'Read long-term memory. Without a key, lists all keys with a preview.',
      parameters: schema({ key: ['string', 'Key to read (optional)'] }),
      async run(a) {
        const mem = loadMem();
        if (a.key) return mem[str(a.key).toLowerCase().replace(/\s+/g, '_')]?.value ?? '(nothing saved under that key)';
        const keys = Object.entries(mem);
        return keys.length ? keys.map(([k, v]) => `- ${k}: ${v.value.slice(0, 120)}`).join('\n') : '(memory is empty)';
      },
    },
  ],
};

export function readMemory() {
  return loadMem();
}
export function writeMemory(m: Record<string, { value: string; at: number }>) {
  fs.writeFileSync(MEM_FILE, JSON.stringify(m, null, 2));
}
