import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { EFFORTS, type AiModel, type ModelsInfo } from '@aiassistant/shared';
import { AGENT_DIR, CONFIG, agentEnv } from './config';

const TTL_MS = 60 * 60 * 1000;
let cache: { at: number; models: AiModel[] } | null = null;
let inflight: Promise<AiModel[]> | null = null;

/** Modèles disponibles pour le compte configuré (cache d'une heure). */
export async function modelsInfo(refresh = false): Promise<ModelsInfo> {
  const base = { defaultModel: CONFIG.model, defaultEffort: CONFIG.effort ?? null };
  if (cache && !refresh && Date.now() - cache.at < TTL_MS) return { ...base, models: cache.models };
  try {
    inflight ??= fetchModels().finally(() => (inflight = null));
    const models = await inflight;
    cache = { at: Date.now(), models };
    return { ...base, models };
  } catch (e) {
    return { ...base, models: cache?.models ?? [], error: (e as Error).message };
  }
}

/** Modèle connu dans le cache : sert à savoir s'il accepte la réflexion adaptative. */
export function cachedModel(value: string | null): AiModel | undefined {
  return cache?.models.find((m) => m.value === value);
}

/**
 * Démarre Claude Code sans envoyer de message : la poignée de main `initialize` suffit pour
 * obtenir la liste des modèles du compte (celle de /model). Aucun modèle n'est appelé.
 */
async function fetchModels(): Promise<AiModel[]> {
  const input: AsyncIterable<SDKUserMessage> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) };
  const q = query({ prompt: input, options: { cwd: AGENT_DIR, tools: [], settingSources: [], env: agentEnv() } });
  try {
    const list = await Promise.race([
      q.supportedModels(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Délai dépassé pour lister les modèles')), 30_000)),
    ]);
    return list
      .filter((m) => m.value)
      .map((m) => ({
        value: m.value,
        label: m.displayName || m.value,
        ...(m.description ? { description: m.description } : {}),
        efforts: m.supportsEffort === false ? [] : m.supportedEffortLevels ? EFFORTS.filter((e) => m.supportedEffortLevels!.includes(e)) : [...EFFORTS],
        adaptiveThinking: m.supportsAdaptiveThinking !== false,
      }));
  } finally {
    q.close();
  }
}
