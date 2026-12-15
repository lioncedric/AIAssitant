import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EffortLevel } from '@anthropic-ai/claude-agent-sdk';
import type { AssistantStatus } from '@aiassistant/shared';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = resolve(here, '../..');

// Charge le .env à la racine avant toute lecture de process.env (l'environnement garde la priorité).
const envFile = resolve(ROOT_DIR, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

/**
 * Dossier de travail de l'agent. Il contient uniquement `.claude/skills/` : les skills créées
 * depuis l'app. L'agent n'a de toute façon aucun outil pour lire ou écrire des fichiers.
 */
export const AGENT_DIR = resolve(ROOT_DIR, 'agent');
export const SKILLS_DIR = resolve(AGENT_DIR, '.claude/skills');

const EFFORTS: readonly EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const effortFrom = (v: string | undefined) => ((EFFORTS as readonly string[]).includes(v?.trim() ?? '') ? (v!.trim() as EffortLevel) : undefined);

/** Moteur de l'assistant : Claude Agent SDK (défaut) ou GitHub Copilot CLI (ACP). */
export type EngineId = AssistantStatus['engine'];
const engine: EngineId = process.env.AI_ENGINE?.trim().toLowerCase() === 'copilot' ? 'copilot' : 'claude';

const copilotToken = process.env.COPILOT_GITHUB_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim() || '';

export const CONFIG = {
  port: Number(process.env.PORT) || 3001,
  engine,
  oauthToken: process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim() ?? '',
  apiKey: process.env.ANTHROPIC_API_KEY?.trim() ?? '',
  copilot: {
    /** Jeton GitHub (PAT fine-grained avec la permission « Copilot Requests ») ; sinon `copilot login`. */
    token: copilotToken,
    /** Commande de la CLI Copilot. */
    cli: process.env.COPILOT_CLI?.trim() || 'copilot',
    /** Plafond de crédits IA par processus Copilot (jusqu'à la prochaine relance) ; 30 au minimum. */
    maxCredits: Number(process.env.COPILOT_MAX_AI_CREDITS) > 0 ? Math.max(30, Number(process.env.COPILOT_MAX_AI_CREDITS)) : null,
  },
  /** Modèle et effort par défaut du moteur choisi. */
  model: (engine === 'copilot' ? process.env.COPILOT_MODEL : process.env.CLAUDE_CODE_MODEL)?.trim() || null,
  effort: effortFrom(engine === 'copilot' ? process.env.COPILOT_REASONING_EFFORT : process.env.CLAUDE_CODE_REASONING_EFFORT),
};

export function authMode(): AssistantStatus['auth'] {
  if (CONFIG.engine === 'copilot') return CONFIG.copilot.token ? 'github_token' : 'copilot_login';
  return CONFIG.oauthToken ? 'oauth_token' : CONFIG.apiKey ? 'api_key' : 'local_login';
}

/**
 * Environnement du sous-processus Claude Code, avec au plus un identifiant : la CLI préfère
 * ANTHROPIC_API_KEY quand les deux sont présents, ce qui facturerait l'API au lieu de l'abonnement.
 * Les variables vides du .env sont retirées pour ne pas masquer la connexion locale.
 */
export function agentEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'aiassistant-demo/0.1.0' };
  delete env.CLAUDE_CODE_OAUTH_TOKEN;
  delete env.ANTHROPIC_API_KEY;
  if (CONFIG.oauthToken) env.CLAUDE_CODE_OAUTH_TOKEN = CONFIG.oauthToken;
  else if (CONFIG.apiKey) env.ANTHROPIC_API_KEY = CONFIG.apiKey;
  return env;
}

/**
 * Environnement de la CLI Copilot : le jeton configuré seulement (sous COPILOT_GITHUB_TOKEN),
 * sans les identifiants Claude. Sans jeton, la CLI utilise sa propre connexion (`copilot login`).
 */
export function copilotEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  for (const k of ['COPILOT_GITHUB_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY']) delete env[k];
  if (CONFIG.copilot.token) env.COPILOT_GITHUB_TOKEN = CONFIG.copilot.token;
  return env;
}
