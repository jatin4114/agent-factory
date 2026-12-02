import fs from 'node:fs';
import path from 'node:path';
import { schedule, validate, type ScheduledTask } from 'node-cron';
import { startRun } from './engine/runner.ts';
import { flows, wsPath, wsRel } from './store.ts';

const tasks = new Map<string, ScheduledTask>();

export function syncSchedules() {
  for (const t of tasks.values()) void t.stop();
  tasks.clear();
  for (const f of flows.all()) {
    const trig = f.nodes.find((n) => n.type === 'trigger' && n.data.mode === 'schedule' && n.data.scheduleEnabled && n.data.cron);
    if (!trig || !validate(trig.data.cron!)) continue;
    const task = schedule(trig.data.cron!, () => {
      const flow = flows.get(f.id);
      if (!flow) return;
      const t = flow.nodes.find((n) => n.id === trig.id);
      startRun(flow, t?.data.defaultInput ?? '', 'schedule');
    }, { name: `flow-${f.id}`, noOverlap: true });
    tasks.set(f.id, task);
  }
  syncWatchers();
}

export function nextRuns(): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [id, t] of tasks) out[id] = t.getNextRun()?.toISOString() ?? null;
  return out;
}

export const isValidCron = (c: string) => validate(c);

// ---------- watch-folder triggers: a new file in workspace/<folder> starts the team ----------
interface Watch {
  folder: string;
  types: string[];
  seen: Set<string>;
  pending: Map<string, number>; // file -> size at last poll (start once it stops growing)
}
const watches = new Map<string, Watch>();
let poller: NodeJS.Timeout | null = null;

const listFiles = (dir: string, types: string[]) => {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.') && !/\.(tmp|part|crdownload)$/i.test(e.name))
      .filter((e) => !types.length || types.includes(path.extname(e.name).slice(1).toLowerCase()))
      .map((e) => e.name);
  } catch {
    return [];
  }
};

export function syncWatchers() {
  const keep = new Set<string>();
  for (const f of flows.all()) {
    const trig = f.nodes.find((n) => n.type === 'trigger' && n.data.mode === 'watch' && n.data.watchEnabled);
    if (!trig) continue;
    let dir: string;
    try {
      dir = wsPath(trig.data.watchFolder || 'inbox');
    } catch {
      continue; // outside the workspace
    }
    const types = (trig.data.watchTypes ?? '').split(/[\s,]+/).map((t) => t.replace(/^\*?\./, '').toLowerCase()).filter(Boolean);
    const prev = watches.get(f.id);
    keep.add(f.id);
    if (prev && prev.folder === dir && prev.types.join() === types.join()) continue;
    fs.mkdirSync(dir, { recursive: true });
    // Files already there when watching starts don't trigger; only new arrivals do.
    watches.set(f.id, { folder: dir, types, seen: new Set(listFiles(dir, types)), pending: new Map() });
  }
  for (const id of [...watches.keys()]) if (!keep.has(id)) watches.delete(id);
  if (watches.size && !poller) poller = setInterval(pollWatches, 4000);
  if (!watches.size && poller) {
    clearInterval(poller);
    poller = null;
  }
}

function pollWatches() {
  for (const [flowId, w] of watches) {
    for (const name of listFiles(w.folder, w.types)) {
      if (w.seen.has(name)) continue;
      let size = -1;
      try {
        size = fs.statSync(path.join(w.folder, name)).size;
      } catch {
        continue;
      }
      // Wait until the file stops growing (an export or copy may still be writing it).
      if (w.pending.get(name) !== size || size === 0) {
        w.pending.set(name, size);
        continue;
      }
      w.pending.delete(name);
      w.seen.add(name);
      const flow = flows.get(flowId);
      const trig = flow?.nodes.find((n) => n.type === 'trigger');
      if (!flow || !trig) continue;
      const rel = wsRel(path.join(w.folder, name));
      const tpl = trig.data.defaultInput ?? '';
      startRun(flow, tpl.includes('{{file}}') ? tpl.replaceAll('{{file}}', rel) : `${tpl ? `${tpl}\n\n` : ''}New file: ${rel}`, 'watch');
    }
  }
}
