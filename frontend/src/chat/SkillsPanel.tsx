import { useEffect, useState } from 'react';
import { SKILL_NAME_RE, type Skill } from '@aiassistant/shared';
import { useRegistry } from '../ai/react';

const EMPTY: Skill = { name: '', description: '', screen: null, body: '' };

/**
 * Éditeur des skills de l'assistant. Une skill = des instructions que le bot charge quand sa
 * description correspond à la demande. Elle est enregistrée au format Claude Code
 * (agent/.claude/skills/<nom>/SKILL.md) et prise en compte dès le message suivant.
 */
export function SkillsPanel() {
  const registry = useRegistry();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [editing, setEditing] = useState<{ original: string | null; skill: Skill } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = () =>
    fetch('/api/skills')
      .then((r) => r.json())
      .then(setSkills)
      .catch(() => setError('Impossible de charger les skills.'));

  useEffect(() => void load(), []);

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const r = await fetch(`/api/skills/${editing.original ?? '_new'}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing.skill),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      setEditing(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (name: string) => {
    if (!confirm(`Supprimer la skill « ${name} » ?`)) return;
    await fetch(`/api/skills/${name}`, { method: 'DELETE' });
    setEditing(null);
    await load();
  };

  if (editing) {
    const s = editing.skill;
    const set = (patch: Partial<Skill>) => setEditing({ ...editing, skill: { ...s, ...patch } });
    const nameOk = SKILL_NAME_RE.test(s.name);
    return (
      <div className="skills">
        <div className="skills-form">
          <h3>{editing.original ? `Modifier « ${editing.original} »` : 'Nouvelle skill'}</h3>
          <label>
            Nom
            <input value={s.name} placeholder="devis-grand-compte" onChange={(e) => set({ name: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} />
            {s.name && !nameOk && <small className="err">Minuscules, chiffres et tirets.</small>}
          </label>
          <label>
            Écran concerné
            <select value={s.screen ?? ''} onChange={(e) => set({ screen: e.target.value || null })}>
              <option value="">Tous les écrans</option>
              {registry.screens.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Quand l'utiliser ?
            <textarea
              rows={3}
              value={s.description}
              placeholder="Quand l'utilisateur demande un devis pour un grand compte ou une entreprise de plus de 100 personnes."
              onChange={(e) => set({ description: e.target.value })}
            />
            <small>Le bot lit cette description pour décider de charger la skill : soyez précis sur les situations.</small>
          </label>
          <label>
            Instructions
            <textarea
              rows={12}
              className="mono"
              value={s.body}
              placeholder={'1. Passe le produit sur Enterprise.\n2. Facturation annuelle.\n3. …'}
              onChange={(e) => set({ body: e.target.value })}
            />
            <small>Markdown. Citez les libellés des champs et des boutons de l'écran : le bot les retrouve dans son contexte.</small>
          </label>
          {error && <div className="err">{error}</div>}
          <div className="skills-btns">
            {editing.original && (
              <button className="btn danger small" onClick={() => remove(editing.original!)}>
                Supprimer
              </button>
            )}
            <span style={{ flex: 1 }} />
            <button className="btn ghost small" onClick={() => setEditing(null)}>
              Annuler
            </button>
            <button className="btn primary small" onClick={save} disabled={saving || !nameOk || !s.description.trim() || !s.body.trim()}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="skills">
      <p className="skills-intro">
        Les skills apprennent au bot des procédures propres à votre usage. Il charge une skill de lui-même quand sa description correspond à la demande.
      </p>
      <button className="btn primary small" onClick={() => setEditing({ original: null, skill: { ...EMPTY, screen: registry.activeScreen()?.id ?? null } })}>
        + Nouvelle skill
      </button>
      {error && <div className="err">{error}</div>}
      <div className="skills-list">
        {skills.map((s) => (
          <button key={s.name} className="skill-card" onClick={() => setEditing({ original: s.name, skill: s })}>
            <div className="skill-name">
              {s.name}
              <span className="skill-screen">{s.screen ? (registry.screens.find((x) => x.id === s.screen)?.title ?? s.screen) : 'Tous les écrans'}</span>
            </div>
            <div className="skill-desc">{s.description}</div>
          </button>
        ))}
        {!skills.length && <div className="muted">Aucune skill pour l'instant.</div>}
      </div>
    </div>
  );
}
