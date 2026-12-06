import type { PluginInfo } from '../../shared/types.ts';
import type { ChatUsage } from '../llm/index.ts';

export interface ToolContext {
  runId?: string;
  flowName?: string;
  agent?: string;
  signal?: AbortSignal;
  cred(key: string): string;
  log(msg: string): void;
  onUsage?(u: ChatUsage): void; // a tool that calls a model reports it here, so the run's cost includes it
}

export interface ToolImpl {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  sideEffect?: boolean;
  needs?: string[]; // credential keys that must be set
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<unknown>;
}

export interface Plugin extends PluginInfo {
  tools: ToolImpl[];
}

/** Compact JSON-schema builder. */
export function schema(props: Record<string, [type: string, description: string, extra?: Record<string, unknown>]>, required: string[] = []) {
  const properties: Record<string, unknown> = {};
  for (const [k, [type, description, extra]] of Object.entries(props)) properties[k] = { type, description, ...(extra ?? {}) };
  return { type: 'object', properties, required };
}

export const str = (v: unknown, def = '') => (v === undefined || v === null ? def : String(v));
export const num = (v: unknown, def: number) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? def : Number(v));
