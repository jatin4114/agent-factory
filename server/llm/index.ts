import type { ModelRef, Provider } from '../../shared/types.ts';
import { getSettings } from '../store.ts';
import { friendlyClaudeError, spawnClaude } from '../claude/cli.ts';
import { costOf } from './pricing.ts';

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}
export interface ChatMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
}
export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}
export interface ChatRequest {
  model?: ModelRef;
  system: string;
  messages: ChatMessage[];
  tools?: ToolSpec[];
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
  signal?: AbortSignal;
  onDelta?: (text: string) => void; // stream the reply as it is written
}
export interface ChatUsage {
  inputTokens: number; // all input, cached included
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number | null; // null when the model's price is unknown
  planUsd?: number; // Claude-plan usage at API value (no money spent)
}
export interface ChatResponse {
  text: string;
  toolCalls: ToolCall[];
  usage: ChatUsage;
}

export function resolveModel(ref?: ModelRef): { provider: Provider; model: string } {
  const s = getSettings();
  const want = ref?.provider && ref.model ? ref : s.defaultModel;
  const provider = s.providers.find((p) => p.id === want.provider);
  if (!provider) throw new Error(`Model provider "${want.provider}" is not configured. Open Settings → Models.`);
  if (!provider.enabled) throw new Error(`Model provider "${provider.name}" is disabled in Settings.`);
  return { provider, model: want.model };
}

export async function chat(req: ChatRequest): Promise<ChatResponse> {
  const { provider, model } = resolveModel(req.model);
  if (provider.kind === 'anthropic') return anthropicChat(provider, model, req);
  if (provider.kind === 'claude-cli') return claudeCliChat(model, req);
  return openaiChat(provider, model, req);
}

/** POST with retries on rate limits and server errors; returns the ok response unread. */
async function post(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<Response> {
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
    if (res.ok) return res;
    lastErr = new Error(`${res.status} from ${new URL(url).host}: ${(await res.text()).slice(0, 600)}`);
    if (![429, 500, 502, 503, 504, 529].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1) ** 2));
  }
  throw lastErr;
}
const postJson = async (url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal) => (await post(url, headers, body, signal)).json();

/** Read a server-sent event stream: yields each event's name and data. */
async function* sse(res: Response): AsyncGenerator<{ event: string; data: string }> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = 'message';
      const data: string[] = [];
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (data.length) yield { event, data: data.join('\n') };
    }
  }
}

// Claude 4.7 and later reject non-default sampling settings.
const takesTemperature = (model: string) => !/claude/i.test(model) || /claude-(3|instant)|-4-[0-6]\b|haiku-4-5|sonnet-4-5|opus-4-[015]\b/i.test(model);

// ---------- Anthropic Messages API ----------
async function anthropicChat(p: Provider, model: string, req: ChatRequest): Promise<ChatResponse> {
  if (!p.apiKey) throw new Error('Anthropic API key missing. Add it in Settings → Models.');
  type Block = Record<string, unknown>;
  const messages: { role: 'user' | 'assistant'; content: Block[] }[] = [];
  const push = (role: 'user' | 'assistant', block: Block) => {
    const last = messages[messages.length - 1];
    if (last && last.role === role) last.content.push(block);
    else messages.push({ role, content: [block] });
  };
  for (const m of req.messages) {
    if (m.role === 'user') push('user', { type: 'text', text: m.content || '(empty)' });
    else if (m.role === 'tool') push('user', { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content || '(no output)' });
    else {
      if (m.content) push('assistant', { type: 'text', text: m.content });
      for (const c of m.toolCalls ?? []) push('assistant', { type: 'tool_use', id: c.id, name: c.name, input: c.args ?? {} });
    }
  }
  const body: Record<string, unknown> = {
    model,
    max_tokens: req.maxTokens ?? (req.onDelta ? 32000 : 8192),
    system: req.system,
    messages,
  };
  if (takesTemperature(model)) body.temperature = req.temperature ?? 0.7;
  if (req.tools?.length) body.tools = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  const base = (p.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '');
  const headers = { 'x-api-key': p.apiKey, 'anthropic-version': '2023-06-01' };
  const usageOf = (u: Record<string, number> = {}): ChatUsage => {
    const raw = { inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 };
    return { inputTokens: raw.inputTokens + raw.cacheReadTokens + raw.cacheWriteTokens, outputTokens: raw.outputTokens, cacheReadTokens: raw.cacheReadTokens, costUsd: costOf(p, model, raw) };
  };

  if (!req.onDelta) {
    const data = await postJson(`${base}/v1/messages`, headers, body, req.signal);
    const text = (data.content ?? []).filter((b: Block) => b.type === 'text').map((b: Block) => b.text).join('\n');
    const toolCalls = (data.content ?? [])
      .filter((b: Block) => b.type === 'tool_use')
      .map((b: Block) => ({ id: String(b.id), name: String(b.name), args: (b.input as Record<string, unknown>) ?? {} }));
    return { text, toolCalls, usage: usageOf(data.usage) };
  }

  // Streaming: text arrives as text_delta events, tool inputs as partial JSON.
  const res = await post(`${base}/v1/messages`, headers, { ...body, stream: true }, req.signal);
  const blocks: { type: string; text: string; id?: string; name?: string; json: string }[] = [];
  let u: Record<string, number> = {};
  for await (const { event, data } of sse(res)) {
    const ev = JSON.parse(data);
    if (event === 'error' || ev.type === 'error') throw new Error(`Anthropic stream error: ${ev.error?.message ?? data.slice(0, 300)}`);
    if (ev.type === 'message_start') u = { ...(ev.message?.usage ?? {}) };
    else if (ev.type === 'content_block_start') blocks[ev.index] = { type: ev.content_block.type, text: '', id: ev.content_block.id, name: ev.content_block.name, json: '' };
    else if (ev.type === 'content_block_delta') {
      const b = blocks[ev.index];
      if (!b) continue;
      if (ev.delta.type === 'text_delta') {
        b.text += ev.delta.text;
        req.onDelta(ev.delta.text);
      } else if (ev.delta.type === 'input_json_delta') b.json += ev.delta.partial_json;
    } else if (ev.type === 'message_delta' && ev.usage) u = { ...u, ...ev.usage };
  }
  const text = blocks.filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
  const toolCalls = blocks
    .filter((b) => b?.type === 'tool_use')
    .map((b) => {
      let args: Record<string, unknown> = {};
      try {
        args = b.json ? JSON.parse(b.json) : {};
      } catch {
        args = { _raw: b.json };
      }
      return { id: String(b.id), name: String(b.name), args };
    });
  return { text, toolCalls, usage: usageOf(u) };
}

// ---------- OpenAI-compatible (OpenAI, OpenRouter, Groq, Ollama, LM Studio, llm-gateway) ----------
async function openaiChat(p: Provider, model: string, req: ChatRequest): Promise<ChatResponse> {
  const messages: Record<string, unknown>[] = [{ role: 'system', content: req.system }];
  for (const m of req.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.content });
    else if (m.role === 'tool') messages.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content || '(no output)' });
    else
      messages.push({
        role: 'assistant',
        content: m.content || null,
        ...(m.toolCalls?.length
          ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) } })) }
          : {}),
      });
  }
  const body: Record<string, unknown> = { model, messages, temperature: req.temperature ?? 0.7 };
  if (req.maxTokens) body.max_tokens = req.maxTokens;
  if (req.tools?.length) body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
  if (req.json && !req.tools?.length) body.response_format = { type: 'json_object' };
  const base = (p.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const headers: Record<string, string> = {};
  if (p.apiKey) headers.authorization = `Bearer ${p.apiKey}`;
  const usageOf = (u: Record<string, unknown> = {}): ChatUsage => {
    const input = Number(u.prompt_tokens ?? 0);
    const cached = Number((u.prompt_tokens_details as Record<string, number> | undefined)?.cached_tokens ?? 0);
    const out = Number(u.completion_tokens ?? 0);
    const reported = typeof u.cost === 'number' ? u.cost : undefined; // OpenRouter reports the cost itself
    return { inputTokens: input, outputTokens: out, cacheReadTokens: cached, costUsd: costOf(p, model, { inputTokens: input - cached, outputTokens: out, cacheReadTokens: cached, costUsd: reported }) };
  };
  const parseCalls = (raw: { id?: string; function: { name: string; arguments: string | object } }[]): ToolCall[] =>
    raw.map((c, i) => {
      let args: Record<string, unknown> = {};
      try {
        args = typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : (c.function.arguments as Record<string, unknown>);
      } catch {
        args = { _raw: c.function.arguments };
      }
      return { id: c.id || `call_${Date.now()}_${i}`, name: c.function.name, args };
    });
  // Strip <think> blocks some local reasoning models emit.
  const clean = (t: string) => t.replace(/<think>[\s\S]*?<\/think>/g, '').trim();

  if (!req.onDelta) {
    const data = await postJson(`${base}/chat/completions`, headers, body, req.signal);
    const msg = data.choices?.[0]?.message ?? {};
    return { text: clean(msg.content ?? ''), toolCalls: parseCalls(msg.tool_calls ?? []), usage: usageOf(data.usage) };
  }

  const res = await post(`${base}/chat/completions`, headers, { ...body, stream: true, stream_options: { include_usage: true } }, req.signal);
  let text = '';
  const calls: { id?: string; function: { name: string; arguments: string } }[] = [];
  let usage: Record<string, unknown> | undefined;
  for await (const { data } of sse(res)) {
    if (data.trim() === '[DONE]') break;
    const ch = JSON.parse(data);
    if (ch.error) throw new Error(`Stream error from ${new URL(base).host}: ${ch.error.message ?? data.slice(0, 300)}`);
    if (ch.usage) usage = ch.usage;
    const d = ch.choices?.[0]?.delta;
    if (!d) continue;
    if (d.content) {
      text += d.content;
      req.onDelta(d.content);
    }
    for (const tc of d.tool_calls ?? []) {
      const c = (calls[tc.index ?? calls.length] ??= { function: { name: '', arguments: '' } });
      if (tc.id) c.id = tc.id;
      if (tc.function?.name) c.function.name += tc.function.name;
      if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
    }
  }
  return { text: clean(text), toolCalls: parseCalls(calls.filter(Boolean)), usage: usageOf(usage) };
}

// ---------- Claude Code CLI: plain completions on the user's Claude plan (agents use server/claude/agent.ts) ----------
function claudeCliChat(model: string, req: ChatRequest): Promise<ChatResponse> {
  const transcript = req.messages
    .map((m) => (m.role === 'user' ? m.content : m.role === 'assistant' ? `[your earlier reply]\n${m.content}` : `[tool ${m.toolName} result]\n${m.content}`))
    .join('\n\n');
  const args = ['-p', '--output-format', 'json', '--model', model, '--system-prompt', req.system, '--tools', '', '--setting-sources', '', '--no-session-persistence', '--max-turns', '2'];
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnClaude(args, { signal: req.signal });
    } catch (e) {
      return reject(e);
    }
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => reject(new Error(`Could not start Claude Code: ${e.message}`)));
    child.on('close', (code) => {
      try {
        const j = JSON.parse(out.trim().split('\n').pop() || '{}');
        if (j.is_error) return reject(new Error(friendlyClaudeError(String(j.result || 'Claude Code error'))));
        const u = j.usage ?? {};
        resolve({
          text: String(j.result ?? ''),
          toolCalls: [],
          usage: {
            inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
            outputTokens: u.output_tokens ?? 0,
            cacheReadTokens: u.cache_read_input_tokens ?? 0,
            costUsd: 0, // runs on the Claude plan: no money spent
            planUsd: Number(j.total_cost_usd ?? 0),
          },
        });
      } catch {
        reject(new Error(friendlyClaudeError(`Claude Code exited ${code}: ${(err || out).slice(0, 500)}`)));
      }
    });
    child.stdin.write(transcript);
    child.stdin.end();
  });
}

/** Ask a model for plain text. */
export async function complete(system: string, prompt: string, opts: { model?: ModelRef; json?: boolean; temperature?: number; signal?: AbortSignal } = {}) {
  return (await completeWithUsage(system, prompt, opts)).text;
}
export function completeWithUsage(system: string, prompt: string, opts: { model?: ModelRef; json?: boolean; temperature?: number; signal?: AbortSignal } = {}) {
  return chat({ system, messages: [{ role: 'user', content: prompt }], model: opts.model, json: opts.json, temperature: opts.temperature ?? 0.4, signal: opts.signal });
}

/** Pull the first JSON object/array out of a model reply. */
export function extractJson<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced ? fenced[1] : text;
  const start = src.search(/[[{]/);
  if (start < 0) throw new Error('Model reply had no JSON');
  const open = src[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inStr = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return JSON.parse(src.slice(start, i + 1));
  }
  return JSON.parse(src.slice(start));
}

export async function listModels(p: Provider): Promise<string[]> {
  if (p.kind === 'claude-cli') return ['sonnet', 'opus', 'haiku', 'fable'];
  if (p.kind === 'anthropic') {
    const base = (p.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '');
    const r = await fetch(`${base}/v1/models?limit=100`, { headers: { 'x-api-key': p.apiKey ?? '', 'anthropic-version': '2023-06-01' } });
    if (!r.ok) throw new Error(`${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    return (j.data ?? []).map((m: { id: string }) => m.id);
  }
  const base = (p.baseUrl || '').replace(/\/$/, '');
  const r = await fetch(`${base}/models`, { headers: p.apiKey ? { authorization: `Bearer ${p.apiKey}` } : {} });
  if (!r.ok) throw new Error(`${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return (j.data ?? []).map((m: { id: string }) => m.id).sort();
}
