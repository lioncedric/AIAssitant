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

export const CONFIG = {
  port: Number(process.env.PORT) || 3001,
  oauthToken: process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim() ?? '',
  apiKey: process.env.ANTHROPIC_API_KEY?.trim() ?? '',
  model: process.env.CLAUDE_CODE_MODEL?.trim() || null,
  effort: (EFFORTS as readonly string[]).includes(process.env.CLAUDE_CODE_REASONING_EFFORT?.trim() ?? '')
    ? (process.env.CLAUDE_CODE_REASONING_EFFORT!.trim() as EffortLevel)
    : undefined,
};

export function authMode(): AssistantStatus['auth'] {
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
