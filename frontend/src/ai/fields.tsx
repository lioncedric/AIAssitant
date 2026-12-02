import type { ReactNode } from 'react';
import type { ActionParam } from '@aiassistant/shared';
import { useAiAction, useAiWidget } from './react';

/**
 * Composants de formulaire « connus » du bot : chacun s'affiche ET se déclare au registre
 * (type, libellé, valeur, bornes, options). Un écran n'a donc rien d'autre à faire que les utiliser.
 * L'attribut data-ai-id permet au bot de mettre l'élément en évidence (highlight).
 */

interface Base {
  id: string;
  label: string;
  description?: string;
  /** Lecture seule pour le bot (l'utilisateur garde la main). */
  botReadOnly?: boolean;
}

export function Field({ id, label, description, children, inline }: { id: string; label: string; description?: string; children: ReactNode; inline?: boolean }) {
  return (
    <div className={`field${inline ? ' field-inline' : ''}`} data-ai-id={id}>
      <label className="field-label" htmlFor={`f-${id}`}>
        {label}
      </label>
      {children}
      {description && !inline && <div className="field-help">{description}</div>}
    </div>
  );
}

export function TextField(p: Base & { value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean }) {
  useAiWidget({ id: p.id, type: p.multiline ? 'textarea' : 'text', label: p.label, description: p.description, value: p.value, onChange: p.botReadOnly ? undefined : p.onChange });
  return (
    <Field {...p}>
      {p.multiline ? (
        <textarea id={`f-${p.id}`} value={p.value} placeholder={p.placeholder} rows={3} onChange={(e) => p.onChange(e.target.value)} />
      ) : (
        <input id={`f-${p.id}`} type="text" value={p.value} placeholder={p.placeholder} onChange={(e) => p.onChange(e.target.value)} />
      )}
    </Field>
  );
}

export function NumberField(p: Base & { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string }) {
  useAiWidget({ id: p.id, type: 'number', label: p.label, description: p.description, value: p.value, min: p.min, max: p.max, step: p.step, unit: p.unit, onChange: p.botReadOnly ? undefined : p.onChange });
  return (
    <Field {...p}>
      <div className="input-unit">
        <input
          id={`f-${p.id}`}
          type="number"
          value={p.value}
          min={p.min}
          max={p.max}
          step={p.step}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) p.onChange(Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, n)));
          }}
        />
        {p.unit && <span>{p.unit}</span>}
      </div>
    </Field>
  );
}

export function SelectField(p: Base & { value: string; onChange: (v: string) => void; options: string[] }) {
  useAiWidget({ id: p.id, type: 'select', label: p.label, description: p.description, value: p.value, options: p.options, onChange: p.botReadOnly ? undefined : p.onChange });
  return (
    <Field {...p}>
      <select id={`f-${p.id}`} value={p.value} onChange={(e) => p.onChange(e.target.value)}>
        {p.options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </Field>
  );
}

export function MultiSelectField(p: Base & { value: string[]; onChange: (v: string[]) => void; options: string[] }) {
  useAiWidget({ id: p.id, type: 'multiselect', label: p.label, description: p.description, value: p.value, options: p.options, onChange: p.botReadOnly ? undefined : p.onChange });
  return (
    <Field {...p}>
      <div className="chips">
        {p.options.map((o) => {
          const on = p.value.includes(o);
          return (
            <button key={o} type="button" className={`chip${on ? ' on' : ''}`} onClick={() => p.onChange(on ? p.value.filter((x) => x !== o) : [...p.value, o])}>
              {on ? '✓ ' : ''}
              {o}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

export function CheckboxField(p: Base & { value: boolean; onChange: (v: boolean) => void }) {
  useAiWidget({ id: p.id, type: 'checkbox', label: p.label, description: p.description, value: p.value, onChange: p.botReadOnly ? undefined : p.onChange });
  return (
    <div className="field field-check" data-ai-id={p.id}>
      <label>
        <input type="checkbox" checked={p.value} onChange={(e) => p.onChange(e.target.checked)} />
        <span>{p.label}</span>
      </label>
      {p.description && <div className="field-help">{p.description}</div>}
    </div>
  );
}

export function SliderField(p: Base & { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string }) {
  useAiWidget({ id: p.id, type: 'slider', label: p.label, description: p.description, value: p.value, min: p.min, max: p.max, step: p.step, unit: p.unit, onChange: p.botReadOnly ? undefined : p.onChange });
  return (
    <Field {...p}>
      <div className="slider">
        <input id={`f-${p.id}`} type="range" value={p.value} min={p.min} max={p.max} step={p.step ?? 1} onChange={(e) => p.onChange(Number(e.target.value))} />
        <span>
          {p.value}
          {p.unit ?? ''}
        </span>
      </div>
    </Field>
  );
}

export function ColorField(p: Base & { value: string; onChange: (v: string) => void }) {
  useAiWidget({ id: p.id, type: 'color', label: p.label, description: p.description, value: p.value, onChange: p.botReadOnly ? undefined : p.onChange });
  return (
    <Field {...p}>
      <div className="color">
        <input id={`f-${p.id}`} type="color" value={p.value} onChange={(e) => p.onChange(e.target.value)} />
        <code>{p.value}</code>
      </div>
    </Field>
  );
}

/** Bouton d'action : cliquable par l'utilisateur, exécutable par le bot (invoke_action). */
export function ActionButton(p: {
  id: string;
  label: string;
  description?: string;
  params?: Record<string, ActionParam>;
  confirm?: boolean;
  run: (args: Record<string, unknown>) => unknown | Promise<unknown>;
  variant?: 'primary' | 'danger' | 'ghost';
  disabled?: boolean;
  icon?: string;
}) {
  useAiAction({ id: p.id, label: p.label, description: p.description, params: p.params, confirm: p.confirm, run: p.run });
  return (
    <button type="button" className={`btn ${p.variant ?? ''}`} data-ai-id={p.id} disabled={p.disabled} title={p.description} onClick={() => Promise.resolve().then(() => p.run({})).catch((e: Error) => alert(e.message))}>
      {p.icon && <span aria-hidden>{p.icon}</span>}
      {p.label}
    </button>
  );
}
