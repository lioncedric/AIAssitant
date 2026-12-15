import * as z from 'zod';
import type { ImageData, UiToolName } from '@aiassistant/shared';
import { toolId, type ToolContent, type ToolDef } from './tools';

/** Réponse du navigateur à un appel d'outil. */
export interface UiToolResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  image?: ImageData;
}

/** Relaie un appel d'outil au navigateur et attend sa réponse. */
export type UiBridge = (name: UiToolName, args: Record<string, unknown>) => Promise<UiToolResult>;

export const UI_SERVER = 'ui';
export const UI_TOOL_NAMES: UiToolName[] = ['get_screen_state', 'set_values', 'invoke_action', 'navigate', 'highlight', 'look_at'];
/** Noms tels que le modèle les voit : mcp__<serveur>__<outil>. */
export const UI_TOOL_IDS = UI_TOOL_NAMES.map((name) => toolId({ server: UI_SERVER, name }));

/**
 * Outils d'interface. Chaque outil transmet l'appel au navigateur de la session par le bridge :
 * c'est l'app React qui applique le changement sur son état, puis renvoie le nouvel état de l'écran.
 */
export function uiTools(bridge: UiBridge): ToolDef[] {
  const run = (name: UiToolName) => async (args: Record<string, unknown>) => {
    const r = await bridge(name, args);
    if (!r.ok) return { content: [{ type: 'text' as const, text: `Erreur : ${r.error ?? 'échec'}` }], isError: true };
    const content: ToolContent[] = [];
    if (r.result !== undefined) content.push({ type: 'text', text: typeof r.result === 'string' ? r.result : JSON.stringify(r.result, null, 1) });
    if (r.image) content.push({ type: 'image', data: r.image.data, mimeType: r.image.mimeType });
    if (!content.length) content.push({ type: 'text', text: 'OK' });
    return { content };
  };
  const readOnly = { readOnlyHint: true };

  return [
    {
      server: UI_SERVER,
      name: 'get_screen_state',
      description:
        "Renvoie l'état complet et à jour de l'écran actif : widgets (valeurs courantes, options permises, bornes), actions disponibles et guide de l'écran. L'utilisateur peut modifier l'écran entre deux messages : relis l'état si tu as un doute.",
      shape: {},
      annotations: readOnly,
      run: run('get_screen_state'),
    },
    {
      server: UI_SERVER,
      name: 'set_values',
      description:
        "Modifie un ou plusieurs widgets de l'écran actif, dans l'ordre donné. La valeur doit respecter le type du widget (nombre, texte, booléen, une des options pour un select, tableau d'options pour un multiselect). Renvoie le nouvel état de l'écran.",
      shape: {
        changes: z.array(z.object({ id: z.string().describe('id du widget'), value: z.unknown().describe('nouvelle valeur') })).min(1),
      },
      run: run('set_values'),
    },
    {
      server: UI_SERVER,
      name: 'invoke_action',
      description:
        "Exécute une action de l'écran actif (bouton, calcul, dessin…), avec ses paramètres s'il en a. Une action marquée confirm attend que l'utilisateur l'autorise dans l'interface. Renvoie le résultat et le nouvel état de l'écran.",
      shape: {
        id: z.string().describe("id de l'action"),
        args: z.record(z.string(), z.unknown()).optional().describe("paramètres de l'action, selon sa définition"),
      },
      run: run('invoke_action'),
    },
    {
      server: UI_SERVER,
      name: 'navigate',
      description: "Affiche un autre écran de l'app. Renvoie l'état du nouvel écran.",
      shape: { screen: z.string().describe("id de l'écran") },
      run: run('navigate'),
    },
    {
      server: UI_SERVER,
      name: 'highlight',
      description:
        "Met en évidence un widget ou une action dans l'interface avec une bulle de message, pour montrer à l'utilisateur où cliquer ou quoi regarder. À utiliser quand l'utilisateur veut savoir comment faire lui-même.",
      shape: {
        id: z.string().describe("id du widget ou de l'action"),
        message: z.string().describe('texte court affiché dans la bulle'),
      },
      annotations: readOnly,
      run: run('highlight'),
    },
    {
      server: UI_SERVER,
      name: 'look_at',
      description: "Renvoie une image d'un widget visuel (zone de dessin, graphique), pour voir ce qui y est affiché.",
      shape: { id: z.string().describe('id du widget (marqué visual)') },
      annotations: readOnly,
      run: run('look_at'),
    },
  ];
}
