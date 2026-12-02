import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import * as z from 'zod';
import type { ApiToolInfo } from '@aiassistant/shared';

/**
 * Passerelle API : transforme les specs OpenAPI des backends métier en outils pour le bot.
 *
 * Les équipes n'écrivent aucun serveur MCP. Elles marquent dans leur spec les opérations ouvertes
 * au bot (`x-agent: { tool: true, screens: [...] }`) ; la passerelle lit la spec au démarrage et
 * crée un outil par opération marquée :
 *   - nom        : operationId en snake_case (searchCustomers → search_customers) ;
 *   - description: summary + description de la spec (la même que pour les humains) ;
 *   - paramètres : schémas OpenAPI des paramètres, convertis en zod ;
 *   - appel      : requête REST vers le backend, avec le jeton DE L'UTILISATEUR connecté.
 *
 * Politique : seules les lectures (GET) sont exposées. Les écritures passent par les actions
 * des écrans, que l'utilisateur voit et peut confirmer.
 */

export interface ApiTool extends ApiToolInfo {
  name: string;
  description: string;
  screens: string[] | null;
  baseUrl: string;
  path: string;
  params: { name: string; in: 'path' | 'query'; required: boolean }[];
  shape: Record<string, z.ZodType>;
}

interface ApiSource {
  name: string;
  baseUrl: string;
  tools: ApiTool[];
  error?: string;
}

const MAX_OUTPUT = 10_000;
const RETRY_MS = 30_000;

/** AGENT_APIS="crm=http://localhost:3002,billing=http://…" */
function configuredApis(): { name: string; baseUrl: string }[] {
  const raw = process.env.AGENT_APIS?.trim() || `crm=http://localhost:${process.env.CRM_PORT || 3002}`;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [name, ...url] = s.split('=');
      return { name: name.trim(), baseUrl: url.join('=').trim().replace(/\/$/, '') };
    })
    .filter((a) => /^[a-z][a-z0-9_]*$/.test(a.name) && a.baseUrl);
}

const sources = new Map<string, ApiSource>();

/** Charge (ou recharge) les specs. Une API injoignable est réessayée toutes les 30 s. */
export async function loadApis(): Promise<void> {
  await Promise.all(
    configuredApis().map(async ({ name, baseUrl }) => {
      try {
        const r = await fetch(`${baseUrl}/openapi.json`, { signal: AbortSignal.timeout(5000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const tools = toolsFromSpec(name, baseUrl, (await r.json()) as Json);
        sources.set(name, { name, baseUrl, tools });
        console.log(`[api] ${name} : ${tools.length} outil(s) — ${tools.map((t) => t.name).join(', ') || 'aucun'}`);
      } catch (e) {
        const prev = sources.get(name);
        sources.set(name, { name, baseUrl, tools: prev?.tools ?? [], error: (e as Error).message });
        console.warn(`[api] ${name} injoignable (${baseUrl}) : ${(e as Error).message} — nouvel essai dans 30 s`);
        setTimeout(() => void loadApis(), RETRY_MS).unref();
      }
    }),
  );
}

export function allApiTools(): ApiTool[] {
  return [...sources.values()].flatMap((s) => s.tools);
}

/** Outils proposés sur un écran : ceux sans `screens`, ou qui le citent. */
export function apiToolsFor(screen: string | null): ApiTool[] {
  return allApiTools().filter((t) => !t.screens || (screen !== null && t.screens.includes(screen)));
}

/** Base d'une API configurée (pour le proxy du frontend). */
export function apiBaseUrl(name: string): string | undefined {
  return configuredApis().find((a) => a.name === name)?.baseUrl;
}

/* ------------------------------ Lecture de la spec ------------------------------ */

type Json = Record<string, any>;
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();

function resolveRef(spec: Json, obj: Json): Json {
  if (!obj?.$ref) return obj;
  const path = String(obj.$ref).replace(/^#\//, '').split('/');
  return path.reduce((o: Json, k) => o?.[k], spec) ?? {};
}

function toolsFromSpec(api: string, baseUrl: string, spec: Json): ApiTool[] {
  const tools: ApiTool[] = [];
  for (const [path, item] of Object.entries<Json>(spec.paths ?? {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const op = item[method];
      if (!op?.['x-agent']?.tool) continue;
      if (method !== 'get') {
        console.warn(`[api] ${api} ${method.toUpperCase()} ${path} : x-agent ignoré, seules les lectures sont exposées au bot`);
        continue;
      }
      if (!op.operationId) {
        console.warn(`[api] ${api} GET ${path} : operationId manquant, opération ignorée`);
        continue;
      }
      const params = [...(item.parameters ?? []), ...(op.parameters ?? [])]
        .map((p: Json) => resolveRef(spec, p))
        .filter((p: Json) => p.in === 'path' || p.in === 'query');
      const shape: Record<string, z.ZodType> = {};
      for (const p of params) {
        let s: z.ZodType;
        try {
          s = z.fromJSONSchema(resolveRef(spec, p.schema ?? { type: 'string' }), { defaultTarget: 'openapi-3.0' });
        } catch {
          s = z.string();
        }
        if (p.description) s = s.describe(p.description);
        shape[p.name] = p.required || p.in === 'path' ? s : s.optional();
      }
      const name = snake(op.operationId);
      const title = op.summary ?? name;
      tools.push({
        api,
        name,
        id: `mcp__${api}__${name}`,
        title,
        description: `${title}. ${op.description ?? ''}\n[API ${api} · GET ${path} · lecture seule, avec les droits de l'utilisateur connecté]`,
        screens: Array.isArray(op['x-agent'].screens) ? op['x-agent'].screens : null,
        baseUrl,
        path,
        params: params.map((p: Json) => ({ name: p.name, in: p.in, required: !!p.required || p.in === 'path' })),
        shape,
      });
    }
  }
  return tools;
}

/* ------------------------------ Serveurs MCP ------------------------------ */

/**
 * Un serveur MCP en mémoire par API (outils mcp__crm__…). `getToken` donne le jeton de
 * l'utilisateur au moment de l'appel : il ne passe jamais par le prompt.
 */
export function createApiServers(tools: ApiTool[], getToken: () => string | null): Record<string, McpSdkServerConfigWithInstance> {
  const byApi = new Map<string, ApiTool[]>();
  for (const t of tools) byApi.set(t.api, [...(byApi.get(t.api) ?? []), t]);

  const servers: Record<string, McpSdkServerConfigWithInstance> = {};
  for (const [api, list] of byApi) {
    servers[api] = createSdkMcpServer({
      name: api,
      version: '1.0.0',
      alwaysLoad: true,
      tools: list.map((t) =>
        tool(t.name, t.description, t.shape, async (args: Record<string, unknown>) => callApi(t, args, getToken()), {
          annotations: { readOnlyHint: true, openWorldHint: false },
        }),
      ),
    });
  }
  return servers;
}

async function callApi(t: ApiTool, args: Record<string, unknown>, token: string | null) {
  const fail = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });
  if (!token) return fail("Aucun utilisateur connecté : impossible d'appeler l'API.");

  let path = t.path;
  const query = new URLSearchParams();
  for (const p of t.params) {
    const v = args[p.name];
    if (v === undefined || v === null || v === '') continue;
    if (p.in === 'path') path = path.replace(`{${p.name}}`, encodeURIComponent(String(v)));
    else query.set(p.name, String(v));
  }
  if (/\{[^}]+\}/.test(path)) return fail(`Paramètre de chemin manquant dans ${t.path}`);

  try {
    const r = await fetch(`${t.baseUrl}${path}${query.size ? `?${query}` : ''}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    const body = await r.text();
    if (!r.ok) {
      let msg = body;
      try {
        msg = JSON.parse(body).error ?? body;
      } catch {
        // corps non JSON : renvoyé tel quel
      }
      return fail(`HTTP ${r.status} : ${msg.slice(0, 500)}`);
    }
    return { content: [{ type: 'text' as const, text: body.length > MAX_OUTPUT ? `${body.slice(0, MAX_OUTPUT)}… (tronqué)` : body }] };
  } catch (e) {
    return fail(`API ${t.api} injoignable : ${(e as Error).message}`);
  }
}
