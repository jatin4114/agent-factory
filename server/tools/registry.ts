import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { McpServer, PluginInfo, ToolInfo } from '../../shared/types.ts';
import { customTools, getSettings, wsPath, wsRel, WORKSPACE } from '../store.ts';
import { filesPlugin, memoryPlugin } from './files.ts';
import { builderPlugin, mediaPlugin } from './media.ts';
import { slidesPlugin } from './slides.ts';
import { socialPlugin } from './social.ts';
import type { Plugin, ToolContext, ToolImpl } from './types.ts';
import { videoPlugin } from './video.ts';
import { contentPlugin } from './content.ts';
import { trendsPlugin } from './trends.ts';
import { webPlugin } from './web.ts';

export const plugins: Plugin[] = [webPlugin, trendsPlugin, filesPlugin, memoryPlugin, videoPlugin, contentPlugin, mediaPlugin, socialPlugin, slidesPlugin, builderPlugin];

// ---------- Custom JS tools ----------
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (...a: unknown[]) => Promise<unknown>;

function customToolImpls(): (ToolImpl & { plugin: string })[] {
  return customTools.all().map((t) => {
    let parameters: Record<string, unknown> = { type: 'object', properties: {} };
    try {
      parameters = JSON.parse(t.parameters || '{}');
    } catch {
      /* keep default */
    }
    return {
      name: t.name,
      description: t.description,
      parameters,
      sideEffect: t.sideEffect,
      plugin: 'custom',
      async run(args: Record<string, unknown>, ctx: ToolContext) {
        const fn = new AsyncFunction('args', 'ctx', t.code);
        const helpers = {
          ...ctx,
          fetch,
          workspace: WORKSPACE,
          readFile: (p: string) => fs.readFileSync(wsPath(p), 'utf8'),
          writeFile: (p: string, c: string) => {
            const abs = wsPath(p);
            fs.mkdirSync(path.dirname(abs), { recursive: true });
            fs.writeFileSync(abs, c);
            return wsRel(abs);
          },
        };
        return fn(args, helpers);
      },
    };
  });
}

// ---------- MCP servers ----------
interface McpConn {
  client: Client;
  tools: (ToolImpl & { plugin: string })[];
  error?: string;
  key: string;
}
const mcpConns = new Map<string, McpConn>();
const mcpErrors = new Map<string, string>();
const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_');

async function connectMcp(s: McpServer): Promise<McpConn> {
  const key = JSON.stringify(s);
  const existing = mcpConns.get(s.id);
  if (existing && existing.key === key) return existing;
  if (existing) await existing.client.close().catch(() => {});
  const client = new Client({ name: 'agent-factory', version: '0.1.0' });
  const transport =
    s.transport === 'http'
      ? new StreamableHTTPClientTransport(new URL(s.url!), { requestInit: { headers: s.headers ?? {} } })
      : new StdioClientTransport({
          command: s.command!,
          args: s.args ?? [],
          env: { ...(process.env as Record<string, string>), ...(s.env ?? {}) },
          stderr: 'ignore',
        });
  await client.connect(transport);
  const list = await client.listTools();
  const tools = list.tools.map((t) => ({
    name: `mcp__${safe(s.name)}__${safe(t.name)}`.slice(0, 64),
    description: `[${s.name}] ${t.description ?? t.name}`,
    parameters: (t.inputSchema as Record<string, unknown>) ?? { type: 'object', properties: {} },
    sideEffect: !(t.annotations?.readOnlyHint ?? false),
    plugin: `mcp:${s.id}`,
    async run(args: Record<string, unknown>) {
      const r = await client.callTool({ name: t.name, arguments: args });
      const content = (r.content as { type: string; text?: string }[] | undefined) ?? [];
      const text = content.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n');
      if (r.isError) throw new Error(text || 'MCP tool error');
      return text || JSON.stringify(r.structuredContent ?? r);
    },
  }));
  const conn = { client, tools, key };
  mcpConns.set(s.id, conn);
  mcpErrors.delete(s.id);
  return conn;
}

export async function refreshMcp(onlyId?: string) {
  const servers = getSettings().mcpServers.filter((s) => s.enabled && (!onlyId || s.id === onlyId));
  await Promise.all(
    servers.map(async (s) => {
      try {
        await connectMcp(s);
      } catch (e) {
        mcpErrors.set(s.id, (e as Error).message);
        mcpConns.delete(s.id);
      }
    }),
  );
  for (const id of [...mcpConns.keys()]) if (!getSettings().mcpServers.find((s) => s.id === id && s.enabled)) {
    await mcpConns.get(id)?.client.close().catch(() => {});
    mcpConns.delete(id);
  }
}

export function mcpStatus() {
  return getSettings().mcpServers.map((s) => ({ id: s.id, connected: mcpConns.has(s.id), tools: mcpConns.get(s.id)?.tools.length ?? 0, error: mcpErrors.get(s.id) }));
}

// ---------- Registry ----------
export function allTools(): (ToolImpl & { plugin: string; source: ToolInfo['source'] })[] {
  return [
    ...plugins.flatMap((p) => p.tools.map((t) => ({ ...t, plugin: p.id, source: 'builtin' as const }))),
    ...customToolImpls().map((t) => ({ ...t, source: 'custom' as const })),
    ...[...mcpConns.values()].flatMap((c) => c.tools.map((t) => ({ ...t, source: 'mcp' as const }))),
  ];
}

export function getTool(name: string) {
  return allTools().find((t) => t.name === name);
}

export function toolInfos(): ToolInfo[] {
  const creds = getSettings().credentials;
  return allTools().map((t) => {
    const missing = (t.needs ?? []).filter((k) => !creds[k]);
    return { name: t.name, description: t.description, plugin: t.plugin, source: t.source, sideEffect: !!t.sideEffect, parameters: t.parameters, ready: missing.length === 0, missing };
  });
}

export function pluginInfos(): PluginInfo[] {
  const base: PluginInfo[] = plugins.map(({ tools: _t, ...p }) => p);
  base.push({ id: 'custom', name: 'Custom tools', icon: 'code', description: 'JavaScript tools you write here.', credentials: [] });
  for (const s of getSettings().mcpServers) base.push({ id: `mcp:${s.id}`, name: `MCP · ${s.name}`, icon: 'plug', description: s.transport === 'http' ? s.url ?? '' : `${s.command} ${(s.args ?? []).join(' ')}`, credentials: [] });
  return base;
}

export function makeToolContext(extra: Partial<ToolContext> = {}): ToolContext {
  const creds = getSettings().credentials;
  return { cred: (k) => creds[k] ?? process.env[k] ?? '', log: () => {}, ...extra };
}
