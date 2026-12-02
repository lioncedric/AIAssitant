import { createContext, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ActionDef, AiRegistry, ScreenDef, WidgetDef } from './registry';

const RegistryContext = createContext<AiRegistry | null>(null);

export function AiProvider({ registry, children }: { registry: AiRegistry; children: ReactNode }) {
  return <RegistryContext.Provider value={registry}>{children}</RegistryContext.Provider>;
}

export function useRegistry(): AiRegistry {
  const r = useContext(RegistryContext);
  if (!r) throw new Error('AiProvider manquant');
  return r;
}

/**
 * Garde la déclaration à jour à chaque rendu (valeur, callbacks) et l'enregistre tant que le
 * composant est monté. Le registre lit donc toujours l'état le plus récent.
 */
function useDeclaration<T extends { id: string }>(def: T, add: (ref: { current: T }) => () => void) {
  const ref = useRef(def);
  ref.current = def;
  useLayoutEffect(() => add(ref), [def.id]);
}

/** Déclare l'écran affiché : titre, description et guide de fonctionnement pour le bot. */
export function useAiScreen(def: ScreenDef) {
  const registry = useRegistry();
  const ref = useRef(def);
  ref.current = def;
  useLayoutEffect(() => registry.setScreen(ref), [def.id]);
}

/** Déclare un widget que le bot peut lire (et modifier s'il a un onChange). */
export function useAiWidget(def: WidgetDef) {
  const registry = useRegistry();
  useDeclaration(def, (ref) => registry.addWidget(ref));
}

/** Déclare une action que le bot peut exécuter. */
export function useAiAction(def: ActionDef) {
  const registry = useRegistry();
  useDeclaration(def, (ref) => registry.addAction(ref));
}

/** Écran actif (relu quand l'écran change). */
export function useActiveScreen(): ScreenDef | null {
  const registry = useRegistry();
  useSyncExternalStore(
    (fn) => registry.onChange(fn),
    () => registry.activeScreen()?.id ?? null,
  );
  return registry.activeScreen();
}

/**
 * useState qui survit au changement d'écran (stocké au niveau du module) : on retrouve son
 * formulaire ou son dessin en revenant sur un écran.
 */
const store = new Map<string, unknown>();

/** Oublie l'état mémorisé des écrans (changement d'utilisateur). */
export function clearPersistentState() {
  store.clear();
}

export function usePersistentState<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() =>
    store.has(key) ? (store.get(key) as T) : typeof initial === 'function' ? (initial as () => T)() : initial,
  );
  store.set(key, value);
  const set = (v: T | ((prev: T) => T)) =>
    setValue((prev) => {
      const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
      store.set(key, next);
      return next;
    });
  return [value, set] as const;
}
