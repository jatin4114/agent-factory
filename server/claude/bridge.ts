import { randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { ToolSpec } from '../llm/index.ts';

/**
 * A per-agent MCP endpoint inside the factory. Claude Code connects to it and sees exactly the tools
 * that agent is allowed (plus delegate_to_* for team leads). Calls run through the factory's normal
 * tool path, so approvals, logging and checkpoints all apply.
 */
interface BridgeSession {
  tools: ToolSpec[];
  call(name: string, args: Record<string, unknown>): Promise<string>;
}
const sessions = new Map<string, BridgeSession>();

export function openBridge(s: BridgeSession) {
  const token = randomUUID();
  sessions.set(token, s);
  return { token, close: () => sessions.delete(token) };
}

export function mountBridge(app: Express) {
  app.post('/mcp/:token', async (req: Request, res: Response) => {
    const sess = sessions.get(String(req.params.token));
    if (!sess) return res.status(404).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unknown or finished agent session' }, id: null });
    const server = new Server({ name: 'factory', version: '0.1.0' }, { capabilities: { tools: {}, logging: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: sess.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters as { type: 'object' } })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (r, extra) => {
      // Keep the stream alive while we wait (approvals can take hours).
      let beat = 0;
      const timer = setInterval(() => {
        const token = r.params._meta?.progressToken;
        const n = token !== undefined
          ? { method: 'notifications/progress' as const, params: { progressToken: token, progress: ++beat } }
          : { method: 'notifications/message' as const, params: { level: 'info' as const, data: 'still working…' } };
        void extra.sendNotification(n).catch(() => {});
      }, 20000);
      try {
        const out = await sess.call(r.params.name, (r.params.arguments as Record<string, unknown>) ?? {});
        return { content: [{ type: 'text', text: out || '(no output)' }] };
      } catch (e) {
        return { content: [{ type: 'text', text: `ERROR: ${(e as Error).message}` }], isError: true };
      } finally {
        clearInterval(timer);
      }
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  const notAllowed = (_q: Request, r: Response) => r.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  app.get('/mcp/:token', notAllowed);
  app.delete('/mcp/:token', notAllowed);
}
