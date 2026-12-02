import type { ActionSnapshot, AppContext, ImageData, ScreenInfo, ScreenSnapshot, WidgetSnapshot } from '@aiassistant/shared';

/**
 * Registre de ce que l'assistant peut voir et faire.
 *
 * Les écrans y déclarent (via les hooks de ./react) leurs widgets et leurs actions. Le registre
 * garde toujours la dernière version de chaque déclaration (valeur courante, callbacks à jour),
 * ce qui permet de produire un instantané fidèle de l'écran et d'appliquer les outils du bot.
 */

export interface WidgetDef extends Omit<WidgetSnapshot, 'value' | 'readOnly'> {
  value: unknown;
  /** Absent : widget en lecture seule pour le bot. */
  onChange?: (value: any) => void;
  /** Image du widget pour l'outil look_at (zone de dessin, graphique). */
  capture?: () => Promise<ImageData>;
}

export interface ActionDef extends ActionSnapshot {
  run: (args: Record<string, unknown>) => unknown | Promise<unknown>;
}

export interface ScreenDef extends ScreenInfo {
  guide?: string;
  /** Suggestions affichées dans le chat (pas envoyées au bot). */
  suggestions?: string[];
}

export type UiEvent =
  | { type: 'highlight'; id: string; message: string }
  | { type: 'flash'; id: string };

type Ref<T> = { current: T };

export class AiRegistry {
  private active: Ref<ScreenDef> | null = null;
  private widgets = new Map<string, Ref<WidgetDef>>();
  private actions = new Map<string, Ref<ActionDef>>();
  private uiListeners = new Set<(e: UiEvent) => void>();
  private changeListeners = new Set<() => void>();

  constructor(
    public screens: ScreenInfo[],
    public navigate: (screenId: string) => void,
  ) {}

  /* ------------------------------ Déclarations ------------------------------ */

  setScreen(ref: Ref<ScreenDef>) {
    this.active = ref;
    this.changed();
    return () => {
      if (this.active === ref) {
        this.active = null;
        this.changed();
      }
    };
  }

  addWidget(ref: Ref<WidgetDef>) {
    return this.add(this.widgets, ref);
  }

  addAction(ref: Ref<ActionDef>) {
    return this.add(this.actions, ref);
  }

  private add<T extends { id: string }>(map: Map<string, Ref<T>>, ref: Ref<T>) {
    const id = ref.current.id;
    map.set(id, ref);
    return () => {
      if (map.get(id) === ref) map.delete(id);
    };
  }

  /* -------------------------------- Lecture -------------------------------- */

  activeScreen(): ScreenDef | null {
    return this.active?.current ?? null;
  }

  widget(id: string): WidgetDef | undefined {
    return this.widgets.get(id)?.current;
  }

  action(id: string): ActionDef | undefined {
    return this.actions.get(id)?.current;
  }

  label(id: string): string {
    return this.widget(id)?.label ?? this.action(id)?.label ?? id;
  }

  snapshot(): ScreenSnapshot | null {
    const s = this.activeScreen();
    if (!s) return null;
    return {
      id: s.id,
      title: s.title,
      description: s.description,
      ...(s.guide ? { guide: s.guide } : {}),
      widgets: [...this.widgets.values()].map(({ current: w }) => {
        const { onChange, capture, ...rest } = w;
        return { ...rest, ...(onChange ? {} : { readOnly: true }), ...(capture ? { visual: true } : {}) };
      }),
      actions: [...this.actions.values()].map(({ current: a }) => {
        const { run, ...rest } = a;
        return rest;
      }),
    };
  }

  context(): AppContext {
    return { screens: this.screens, active: this.snapshot() };
  }

  /* ------------------------------ Événements UI ------------------------------ */

  emit(e: UiEvent) {
    for (const fn of this.uiListeners) fn(e);
  }

  onUi(fn: (e: UiEvent) => void) {
    this.uiListeners.add(fn);
    return () => void this.uiListeners.delete(fn);
  }

  /** Changement d'écran (pour les suggestions du chat). */
  onChange(fn: () => void) {
    this.changeListeners.add(fn);
    return () => void this.changeListeners.delete(fn);
  }

  private changed() {
    for (const fn of this.changeListeners) fn();
  }
}

/* ------------------------------ Validation ------------------------------ */

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

function matchOption(options: string[], v: unknown): string | undefined {
  const s = String(v);
  return options.find((o) => o === s) ?? options.find((o) => fold(o) === fold(s));
}

/**
 * Convertit et valide la valeur proposée par le bot selon le type du widget.
 * Renvoie la valeur à appliquer, ou un message d'erreur clair pour le modèle.
 */
export function coerce(w: WidgetDef, raw: unknown): { value: unknown } | { error: string } {
  switch (w.type) {
    case 'text':
    case 'textarea':
      if (raw === null || raw === undefined) return { value: '' };
      if (typeof raw === 'object') return { error: 'texte attendu' };
      return { value: String(raw) };
    case 'number':
    case 'slider': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
      if (!Number.isFinite(n)) return { error: 'nombre attendu' };
      if (w.min !== undefined && n < w.min) return { error: `minimum ${w.min}` };
      if (w.max !== undefined && n > w.max) return { error: `maximum ${w.max}` };
      return { value: n };
    }
    case 'select': {
      const o = matchOption(w.options ?? [], raw);
      return o !== undefined ? { value: o } : { error: `valeur permise : ${(w.options ?? []).join(', ')}` };
    }
    case 'multiselect': {
      const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',').filter((x) => x.trim()) : null;
      if (!list) return { error: 'tableau de valeurs attendu' };
      const out: string[] = [];
      for (const item of list) {
        const o = matchOption(w.options ?? [], item);
        if (o === undefined) return { error: `« ${item} » n'existe pas ; valeurs permises : ${(w.options ?? []).join(', ')}` };
        if (!out.includes(o)) out.push(o);
      }
      return { value: out };
    }
    case 'checkbox':
      if (typeof raw === 'boolean') return { value: raw };
      if (['true', 'oui', '1', 'on'].includes(fold(String(raw)))) return { value: true };
      if (['false', 'non', '0', 'off'].includes(fold(String(raw)))) return { value: false };
      return { error: 'booléen attendu' };
    case 'color': {
      const s = String(raw).trim();
      if (/^#[0-9a-f]{6}$/i.test(s)) return { value: s.toLowerCase() };
      if (/^#[0-9a-f]{3}$/i.test(s)) return { value: ('#' + [...s.slice(1)].map((c) => c + c).join('')).toLowerCase() };
      return { error: 'couleur hexadécimale attendue, par ex. #ff8800' };
    }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? { value: String(raw) } : { error: 'date AAAA-MM-JJ attendue' };
    default:
      return { error: 'ce widget ne se modifie pas directement ; utilise une action de l\'écran' };
  }
}
