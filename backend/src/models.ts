import type { AiModel, ModelsInfo } from '@aiassistant/shared';
import { CONFIG } from './config';
import { engine } from './engines';

const TTL_MS = 60 * 60 * 1000;
let cache: { at: number; models: AiModel[] } | null = null;
let inflight: Promise<AiModel[]> | null = null;

/** Modèles disponibles pour le compte configuré du moteur choisi (cache d'une heure). */
export async function modelsInfo(refresh = false): Promise<ModelsInfo> {
  const base = { defaultModel: CONFIG.model, defaultEffort: CONFIG.effort ?? null };
  if (cache && !refresh && Date.now() - cache.at < TTL_MS) return { ...base, models: cache.models };
  try {
    inflight ??= engine.listModels().finally(() => (inflight = null));
    const models = await inflight;
    cache = { at: Date.now(), models };
    return { ...base, models };
  } catch (e) {
    return { ...base, models: cache?.models ?? [], error: (e as Error).message };
  }
}

/** Modèle connu dans le cache : sert à savoir quels niveaux de réflexion il accepte. */
export function cachedModel(value: string | null): AiModel | undefined {
  return cache?.models.find((m) => m.value === value);
}
