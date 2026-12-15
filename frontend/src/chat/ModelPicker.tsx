import { useEffect, useState } from 'react';
import { EFFORTS, type Effort, type ModelsInfo } from '@aiassistant/shared';

const PREFS_KEY = 'aiassistant.model';
const EFFORT_LABEL: Record<Effort, string> = { low: 'Faible', medium: 'Moyen', high: 'Élevé', xhigh: 'Très élevé', max: 'Max' };

function loadPrefs(): { model?: string; effort?: string } {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
  } catch {
    return {};
  }
}

/**
 * Choix du modèle et du niveau de réflexion, mémorisés dans le navigateur. La liste vient du
 * compte du moteur configuré, Claude ou Copilot (GET /api/models). Valeur vide = défaut du
 * moteur (ou du .env).
 * Un changement s'applique au message suivant, sans perdre la conversation.
 */
export function useModelChoice() {
  const [info, setInfo] = useState<ModelsInfo | null>(null);
  const [model, setModel] = useState(() => loadPrefs().model ?? '');
  const [effort, setEffort] = useState(() => loadPrefs().effort ?? '');

  useEffect(() => {
    fetch('/api/models')
      .then((r) => r.json())
      .then((i: ModelsInfo) => {
        setInfo(i);
        // Un modèle mémorisé qui n'existe plus pour ce compte repasse au défaut.
        setModel((m) => (m && !i.models.some((x) => x.value === m) ? '' : m || (i.defaultModel ?? '')));
        setEffort((e) => e || (i.defaultEffort ?? ''));
      })
      .catch(() => setInfo({ models: [], defaultModel: null, defaultEffort: null, error: 'Liste des modèles indisponible' }));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ model, effort }));
    } catch {
      // stockage indisponible : le choix vaut pour la session
    }
  }, [model, effort]);

  // « default » est la ligne « modèle recommandé » de Claude Code : on laisse le SDK choisir.
  const current = info?.models.find((m) => m.value === (model || 'default'));
  const efforts: Effort[] = current ? current.efforts : [...EFFORTS];
  const validEffort = (efforts as string[]).includes(effort) ? (effort as Effort) : null;

  return {
    info,
    model,
    setModel,
    effort,
    setEffort,
    efforts,
    current,
    /** Valeurs à envoyer avec le message (null = défaut). */
    selected: { model: model && model !== 'default' ? model : null, effort: validEffort },
  };
}

export function ModelPicker({ choice, disabled }: { choice: ReturnType<typeof useModelChoice>; disabled?: boolean }) {
  const { info, model, setModel, effort, setEffort, efforts, current } = choice;
  return (
    <div className="model-picker">
      <select value={model} onChange={(e) => setModel(e.target.value)} disabled={disabled || !info} title={current?.description ?? info?.error ?? 'Modèle'}>
        {!info?.models.some((m) => m.value === 'default') && <option value="">Modèle par défaut</option>}
        {info?.models.map((m) => (
          <option key={m.value} value={m.value === 'default' ? '' : m.value}>
            {m.label}
          </option>
        ))}
      </select>
      {efforts.length > 0 && (
        <select value={(efforts as string[]).includes(effort) ? effort : ''} onChange={(e) => setEffort(e.target.value)} disabled={disabled} title="Niveau de réflexion">
          <option value="">Réflexion : défaut</option>
          {efforts.map((e) => (
            <option key={e} value={e}>
              Réflexion : {EFFORT_LABEL[e]}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
