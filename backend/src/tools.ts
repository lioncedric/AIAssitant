import type * as z from 'zod';

/**
 * Outil du bot, indépendant du moteur : le moteur Claude l'expose par un serveur MCP en mémoire
 * (createSdkMcpServer), le moteur Copilot par le point MCP HTTP du backend (mcpHttp.ts).
 */
export interface ToolDef {
  /** Serveur MCP de l'outil (« ui », « crm », « skills »…). */
  server: string;
  name: string;
  description: string;
  shape: z.ZodRawShape;
  annotations?: { readOnlyHint?: boolean; openWorldHint?: boolean };
  run: (args: Record<string, unknown>) => Promise<ToolResult>;
}

export type ToolContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

/** Résultat MCP (CallToolResult) : alias de type, assignable aux types du SDK MCP. */
export type ToolResult = {
  content: ToolContent[];
  isError?: boolean;
};

const MAX_TOOL_OUTPUT = 4000;

/** Nom tel que le voit Claude (et le panel de chat) : mcp__<serveur>__<outil>. */
export function toolId(t: Pick<ToolDef, 'server' | 'name'>): string {
  return `mcp__${t.server}__${t.name}`;
}

/** Résultat d'outil réduit à du texte pour l'affichage dans le chat. */
export function toolOutputText(content: unknown): string {
  let text: string;
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content))
    text = content
      .map((c: { type?: string; text?: string }) => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : ''))
      .filter(Boolean)
      .join('\n');
  else text = '';
  return text.length > MAX_TOOL_OUTPUT ? `${text.slice(0, MAX_TOOL_OUTPUT)}…` : text;
}

export function textResult(text: string, isError = false): ToolResult {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}
