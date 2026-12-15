import type { AiModel, Effort, ServerMessage } from '@aiassistant/shared';
import type { EngineId } from '../config';
import type { ToolDef } from '../tools';

/**
 * Moteur de l'assistant. Deux implémentations : Claude Agent SDK (claude.ts) et GitHub Copilot
 * CLI piloté par ACP (copilot.ts). La conversation (session.ts) ne dépend que de cette interface.
 */
export interface Engine {
  readonly id: EngineId;
  /** Modèles du compte connecté, sans appeler de modèle (aucun crédit consommé). */
  listModels(): Promise<AiModel[]>;
  /** Démarre un processus de conversation (nouvelle session, ou reprise de `resume`). */
  start(o: RunnerOptions): Runner;
}

export interface RunnerOptions {
  model: string | null;
  /** Effort déjà validé pour le modèle (null : défaut du moteur). */
  effort: Effort | null;
  /** Session à reprendre (null : nouvelle conversation). */
  resume: string | null;
  /** Outils d'interface et outils API de l'écran affiché. */
  tools: ToolDef[];
  host: RunnerHost;
}

export interface RunnerHost {
  /** Événements pour le panel de chat (texte, réflexion, outils, fin de tour). */
  emit(m: ServerMessage): void;
  /** Session ouverte : id à reprendre plus tard, modèle effectif, skills actives. */
  started(info: { sessionId: string; model: string | null; skills: string[] }): void;
  /** Le moteur s'est arrêté de lui-même (erreur ou fin de processus), pas sur close(). */
  exited(error?: string): void;
}

export interface Runner {
  readonly model: string | null;
  readonly effort: Effort | null;
  readonly skillsVersion: number;
  /** Ids (mcp__<serveur>__<outil>) des outils reçus au démarrage ou par setTools. */
  readonly toolIds: string[];
  /** Envoie un message utilisateur (un tour). */
  send(text: string): void;
  interrupt(): void;
  /** Remplace les outils à chaud ; false : le moteur ne sait pas le faire, il faut le relancer. */
  setTools(tools: ToolDef[]): Promise<boolean>;
  close(): void;
}
