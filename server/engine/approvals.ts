import type { Approval } from '../../shared/types.ts';
import { bus } from '../bus.ts';
import { approvals, runs, uid } from '../store.ts';

const waiters = new Map<string, (a: Approval) => void>();

/**
 * Ask the owner to approve something. If a pending approval with the same run + key already
 * exists (the run was resumed after a restart), wait on that one instead of asking twice.
 */
export function requestApproval(input: Omit<Approval, 'id' | 'status' | 'createdAt'>, signal?: AbortSignal): Promise<Approval> {
  const existing = input.key ? approvals.all().find((a) => a.status === 'pending' && a.runId === input.runId && a.key === input.key) : undefined;
  const a: Approval = existing ?? { ...input, id: uid('ap_'), status: 'pending', createdAt: Date.now() };
  if (!existing) {
    approvals.put(a);
    approvals.flush(); // survive a crash while we wait
    bus.emit({ type: 'approval', approval: a });
  }
  return new Promise((resolve) => {
    waiters.set(a.id, resolve);
    signal?.addEventListener('abort', () => resolveApproval(a.id, 'expired'), { once: true });
  });
}

export function resolveApproval(id: string, decision: 'approved' | 'rejected' | 'expired', content?: string, note?: string, chosen?: string[]) {
  const a = approvals.get(id);
  if (!a || a.status !== 'pending') return a;
  a.status = decision;
  if (content !== undefined) a.content = content;
  if (note) a.note = note;
  if (chosen) a.chosen = chosen.map(String);
  a.resolvedAt = Date.now();
  approvals.put(a);
  bus.emit({ type: 'approval', approval: a });
  waiters.get(id)?.(a);
  waiters.delete(id);
  return a;
}

/** Expire approvals nobody can answer any more: their run has ended (or no longer exists). */
export function expireOrphanedApprovals() {
  for (const a of approvals.all()) {
    if (a.status !== 'pending' || waiters.has(a.id)) continue;
    const r = runs.get(a.runId);
    if (r && (r.status === 'running' || r.status === 'waiting')) continue;
    a.status = 'expired';
    approvals.put(a);
    bus.emit({ type: 'approval', approval: a });
  }
}

export function expireRunApprovals(runId: string) {
  for (const a of approvals.all()) if (a.runId === runId && a.status === 'pending') resolveApproval(a.id, 'expired');
}
