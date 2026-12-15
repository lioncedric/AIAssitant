/**
 * Protocole entre le frontend (écrans + panel de chat) et le backend (Claude Agent SDK ou
 * GitHub Copilot CLI).
 *
 * L'écran actif se décrit par un ScreenSnapshot : ses widgets (avec valeur courante et valeurs
 * permises) et ses actions. Le bot agit sur l'UI par des outils que le backend relaie au
 * navigateur (ToolRequest → ToolResponse) : c'est le navigateur qui modifie l'état React.
 */

/* --------------------------------- Écrans --------------------------------- */

export type WidgetType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'multiselect'
  | 'checkbox'
  | 'slider'
  | 'color'
  | 'date'
  | 'canvas'
  | 'table'
  | 'chart'
  | 'display';

export interface WidgetSnapshot {
  id: string;
  type: WidgetType;
  label: string;
  description?: string;
  value: unknown;
  /** Valeurs permises (select, multiselect). */
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** Le bot ne peut pas modifier ce widget (affichage, résultat calculé…). */
  readOnly?: boolean;
  /** Le widget peut être « regardé » en image par l'outil look_at (zone de dessin, graphique). */
  visual?: boolean;
}

export interface ActionParam {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description: string;
  required?: boolean;
  enum?: string[];
}

export interface ActionSnapshot {
  id: string;
  label: string;
  description?: string;
  params?: Record<string, ActionParam>;
  /** Action destructive ou coûteuse : le bot doit demander confirmation avant de l'exécuter. */
  confirm?: boolean;
}

export interface ScreenInfo {
  id: string;
  title: string;
  description: string;
}

export interface ScreenSnapshot extends ScreenInfo {
  /** Indications propres à l'écran, données au bot (fonctionnement, règles métier…). */
  guide?: string;
  widgets: WidgetSnapshot[];
  actions: ActionSnapshot[];
}

export interface AppContext {
  screens: ScreenInfo[];
  active: ScreenSnapshot | null;
}

/* ---------------------------------- Outils --------------------------------- */

export type UiToolName = 'get_screen_state' | 'set_values' | 'invoke_action' | 'navigate' | 'highlight' | 'look_at';

export interface ImageData {
  /** PNG encodé en base64, sans le préfixe data: */
  data: string;
  mimeType: 'image/png' | 'image/jpeg';
}

/* --------------------------------- Skills --------------------------------- */

export interface Skill {
  name: string;
  description: string;
  /** Écran auquel la skill s'applique (null : toutes). */
  screen: string | null;
  body: string;
}

export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/* ------------------------------ Modèles ------------------------------ */

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

export interface AiModel {
  value: string;
  label: string;
  description?: string;
  /** Niveaux de réflexion acceptés ([] = le modèle n'en prend pas). */
  efforts: Effort[];
  adaptiveThinking: boolean;
}

/** Réponse de GET /api/models. */
export interface ModelsInfo {
  models: AiModel[];
  /** Défauts du .env (CLAUDE_CODE_MODEL / COPILOT_MODEL, …_REASONING_EFFORT), sinon null. */
  defaultModel: string | null;
  defaultEffort: Effort | null;
  error?: string;
}

/* ------------------------------ Messages WebSocket ------------------------------ */

/** Navigateur → serveur */
export type ClientMessage =
  /** Jeton de l'utilisateur connecté, utilisé par la passerelle API (jamais envoyé au modèle). */
  | { type: 'auth'; token: string | null }
  /** model / effort : choix du sélecteur du chat (null = défaut). */
  | { type: 'user_message'; text: string; context: AppContext; model: string | null; effort: Effort | null }
  | { type: 'interrupt' }
  | { type: 'reset' }
  | { type: 'tool_response'; requestId: string; ok: boolean; result?: unknown; error?: string; image?: ImageData };

/** Serveur → navigateur */
export type ServerMessage =
  | { type: 'status'; status: AssistantStatus }
  | { type: 'turn_start' }
  | { type: 'text_start' }
  | { type: 'text_delta'; text: string }
  | { type: 'thinking_start' }
  | { type: 'thinking_delta'; text: string }
  | { type: 'tool_start'; id: string; name: string }
  | { type: 'tool_input'; id: string; name: string; input: unknown }
  | { type: 'tool_end'; id: string; ok: boolean; output: string }
  | { type: 'turn_end'; ok: boolean; error?: string; durationMs?: number; costUsd?: number }
  | { type: 'tool_request'; requestId: string; name: UiToolName; args: Record<string, unknown> }
  | { type: 'error'; message: string };

export interface AssistantStatus {
  /** Moteur de l'assistant (AI_ENGINE) : Claude Agent SDK ou GitHub Copilot CLI. */
  engine: 'claude' | 'copilot';
  /**
   * Origine des identifiants. Claude : token d'abonnement, clé API ou connexion locale de Claude
   * Code. Copilot : jeton GitHub ou connexion locale de la CLI (`copilot login`).
   */
  auth: 'oauth_token' | 'api_key' | 'local_login' | 'github_token' | 'copilot_login';
  model: string | null;
  skills: string[];
  /** Outils tirés des API métier (passerelle OpenAPI), pour l'affichage dans le chat. */
  apiTools: ApiToolInfo[];
}

export interface ApiToolInfo {
  /** Nom vu par le modèle : mcp__<api>__<outil> */
  id: string;
  api: string;
  title: string;
}
