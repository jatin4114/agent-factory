import type { Provider } from '../../shared/types.ts';
import { getSettings } from '../store.ts';

/** USD per 1M tokens. cacheRead defaults to 10% of input, cacheWrite to 125%. */
export interface Price {
  in: number;
  out: number;
  cacheRead?: number;
  cacheWrite?: number;
}

// Anthropic first-party API prices (checked 2026-12). Order matters: first match wins.
const CLAUDE: [RegExp, Price][] = [
  [/(fable|mythos)-5-2/, { in: 8, out: 40, cacheRead: 0.2 }],
  [/(fable|mythos)-5/, { in: 10, out: 50 }],
  [/opus-5-5/, { in: 4, out: 20, cacheRead: 0.2 }],
  [/opus-(5|4-[5-8])/, { in: 5, out: 25 }],
  [/sonnet-5-5/, { in: 2, out: 10, cacheRead: 0.1 }],
  [/sonnet-5/, { in: 2, out: 10 }],
  [/sonnet-4/, { in: 3, out: 15 }],
  [/haiku-5-5/, { in: 0.1, out: 0.5 }],
  [/haiku-4-5/, { in: 1, out: 5 }],
];

export interface UsageIn {
  inputTokens: number; // uncached input
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd?: number; // when the provider reports the cost itself (OpenRouter, Claude Code)
}

// Models running on this PC cost nothing. A localhost URL alone is not enough: it may be a gateway in front of paid APIs.
const isLocal = (p: Provider) => p.kind === 'openai' && (/ollama|lm ?studio/i.test(`${p.name} ${p.baseUrl ?? ''}`) || /:(11434|1234)\b/.test(p.baseUrl ?? ''));

export function priceFor(model: string): Price | null {
  const own = getSettings().prices?.[model];
  if (own) return own;
  const m = model.toLowerCase();
  return CLAUDE.find(([re]) => re.test(m))?.[1] ?? null;
}

/** API value in USD of one Claude message's raw usage (as the Messages API reports it), or null if unknown. */
export function apiValue(model: string, u: Record<string, number>): number | null {
  const pr = priceFor(model);
  if (!pr) return null;
  const read = pr.cacheRead ?? pr.in * 0.1;
  const write = pr.cacheWrite ?? pr.in * 1.25;
  return ((u.input_tokens ?? 0) * pr.in + (u.output_tokens ?? 0) * pr.out + (u.cache_read_input_tokens ?? 0) * read + (u.cache_creation_input_tokens ?? 0) * write) / 1e6;
}

/** What a model call cost in USD: a number, 0 for local models, or null when the price is unknown. */
export function costOf(p: Provider, model: string, u: UsageIn): number | null {
  if (typeof u.costUsd === 'number') return u.costUsd;
  if (isLocal(p)) return 0;
  const pr = priceFor(model);
  if (!pr) return null;
  const read = pr.cacheRead ?? pr.in * 0.1;
  const write = pr.cacheWrite ?? pr.in * 1.25;
  return (u.inputTokens * pr.in + u.outputTokens * pr.out + (u.cacheReadTokens ?? 0) * read + (u.cacheWriteTokens ?? 0) * write) / 1e6;
}
