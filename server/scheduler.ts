import { schedule, validate, type ScheduledTask } from 'node-cron';
import { startRun } from './engine/runner.ts';
import { flows } from './store.ts';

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
}

export function nextRuns(): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [id, t] of tasks) out[id] = t.getNextRun()?.toISOString() ?? null;
  return out;
}

export const isValidCron = (c: string) => validate(c);
