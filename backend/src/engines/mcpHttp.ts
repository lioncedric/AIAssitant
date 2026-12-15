import { randomBytes } from 'node:crypto';
import type { Express } from 'express';
import * as z from 'zod';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { CONFIG } from '../config';
import { textResult, type ToolDef } from '../tools';

/**
 * Point MCP HTTP du backend, pour les moteurs qui tournent hors du process Node (Copilot CLI).
 *
 * Chaque conversation enregistre ses outils sous un secret aléatoire ; la CLI les appelle sur
 * POST /mcp/<serveur> avec ce secret en en-tête Authorization (transmis par ACP, jamais au modèle).
 * Le transport est sans état : chaque requête JSON-RPC est servie par un serveur MCP éphémère.
 */

const endpoints = new Map<string, ToolDef[]>();

/** Serveur MCP HTTP tel que le décrit ACP (session/new, session/load). */
export interface AcpHttpServer {
  type: 'http';
  name: string;
  url: string;
  headers: { name: string; value: string }[];
}

export interface McpEndpoint {
  /** Noms des serveurs exposés (ui, crm, skills…). */
  servers: string[];
  acpServers(): AcpHttpServer[];
  close(): void;
}

export function registerMcpEndpoint(tools: ToolDef[]): McpEndpoint {
  const secret = randomBytes(24).toString('hex');
  endpoints.set(secret, tools);
  const servers = [...new Set(tools.map((t) => t.server))];
  return {
    servers,
    acpServers: () =>
      servers.map((name) => ({
        type: 'http',
        name,
        url: `http://127.0.0.1:${CONFIG.port}/mcp/${name}`,
        headers: [{ name: 'Authorization', value: `Bearer ${secret}` }],
      })),
    close: () => void endpoints.delete(secret),
  };
}

function inputSchema(t: ToolDef) {
  try {
    return z.toJSONSchema(z.object(t.shape), { unrepresentable: 'any' }) as { type: 'object'; [k: string]: unknown };
  } catch {
    return { type: 'object' as const };
  }
}

export function mountMcp(app: Express) {
  app.post('/mcp/:server', async (req, res) => {
    const secret = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const tools = secret ? endpoints.get(secret)?.filter((t) => t.server === req.params.server) : undefined;
    if (!tools?.length) return void res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Non autorisé' }, id: null });

    const server = new Server({ name: req.params.server, version: '1.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: inputSchema(t),
        ...(t.annotations ? { annotations: t.annotations } : {}),
      })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (r): Promise<CallToolResult> => {
      const t = tools.find((x) => x.name === r.params.name);
      if (!t) return textResult(`Outil inconnu : ${r.params.name}`, true);
      const parsed = z.object(t.shape).safeParse(r.params.arguments ?? {});
      if (!parsed.success) return textResult(`Paramètres invalides :\n${z.prettifyError(parsed.error)}`, true);
      try {
        return await t.run(parsed.data);
      } catch (e) {
        return textResult(`Erreur : ${(e as Error).message}`, true);
      }
    });

    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: (e as Error).message }, id: null });
    }
  });
  // Transport sans état : ni flux SSE (GET) ni fermeture de session (DELETE).
  app.all('/mcp/:server', (_req, res) => void res.status(405).set('Allow', 'POST').end());
}
