import { flushSync } from 'react-dom';
import type { ImageData, UiToolName } from '@aiassistant/shared';
import { coerce, type ActionDef, type AiRegistry } from './registry';

export interface ToolOutcome {
  ok: boolean;
  result?: unknown;
  error?: string;
  image?: ImageData;
}

export type ConfirmFn = (action: ActionDef, args: Record<string, unknown>) => Promise<boolean>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Exécute dans le navigateur les outils appelés par le bot.
 *
 * Les modifications passent par flushSync : React applique le rendu immédiatement, donc le
 * registre contient déjà le nouvel état (valeurs recalculées comprises) quand on renvoie
 * l'instantané au bot. Les appels sont traités un par un, dans l'ordre.
 */
export function createExecutor(registry: AiRegistry, confirm: ConfirmFn) {
  let chain: Promise<unknown> = Promise.resolve();

  const run = async (name: UiToolName, args: Record<string, unknown>): Promise<ToolOutcome> => {
    switch (name) {
      case 'get_screen_state':
        return { ok: true, result: registry.context() };

      case 'set_values': {
        const changes = Array.isArray(args.changes) ? (args.changes as { id: string; value: unknown }[]) : [];
        const applied: string[] = [];
        const errors: string[] = [];
        for (const { id, value } of changes) {
          const w = registry.widget(id);
          if (!w) {
            errors.push(`${id} : widget introuvable sur cet écran`);
            continue;
          }
          if (!w.onChange) {
            errors.push(`${id} : lecture seule`);
            continue;
          }
          const c = coerce(w, value);
          if ('error' in c) {
            errors.push(`${id} : ${c.error}`);
            continue;
          }
          flushSync(() => w.onChange!(c.value));
          registry.emit({ type: 'flash', id });
          applied.push(id);
        }
        const state = registry.snapshot();
        if (!applied.length) return { ok: false, error: errors.join(' ; ') || 'aucun changement' };
        return { ok: true, result: { applied, ...(errors.length ? { errors } : {}), screen: state } };
      }

      case 'invoke_action': {
        const id = String(args.id ?? '');
        const a = registry.action(id);
        if (!a) return { ok: false, error: `action « ${id} » introuvable sur cet écran` };
        const params = (args.args ?? {}) as Record<string, unknown>;
        for (const [k, p] of Object.entries(a.params ?? {})) {
          if (p.required && params[k] === undefined) return { ok: false, error: `paramètre obligatoire manquant : ${k}` };
        }
        if (a.confirm) {
          registry.emit({ type: 'highlight', id, message: 'Le bot veut exécuter cette action' });
          if (!(await confirm(a, params))) return { ok: false, error: "L'utilisateur a refusé cette action." };
        }
        try {
          let ret: unknown;
          flushSync(() => {
            ret = a.run(params);
          });
          if (ret instanceof Promise) ret = await ret;
          await sleep(0);
          registry.emit({ type: 'flash', id });
          return { ok: true, result: { ...(ret !== undefined ? { result: ret } : {}), screen: registry.snapshot() } };
        } catch (e) {
          return { ok: false, error: (e as Error).message };
        }
      }

      case 'navigate': {
        const screen = String(args.screen ?? '');
        if (!registry.screens.some((s) => s.id === screen)) {
          return { ok: false, error: `écran inconnu ; écrans : ${registry.screens.map((s) => s.id).join(', ')}` };
        }
        flushSync(() => registry.navigate(screen));
        // Les déclarations du nouvel écran sont enregistrées au commit ; on attend au besoin.
        for (let i = 0; i < 20 && registry.activeScreen()?.id !== screen; i++) await sleep(25);
        return { ok: true, result: registry.context() };
      }

      case 'highlight': {
        const id = String(args.id ?? '');
        if (!document.querySelector(`[data-ai-id="${CSS.escape(id)}"]`)) return { ok: false, error: `élément « ${id} » introuvable à l'écran` };
        registry.emit({ type: 'highlight', id, message: String(args.message ?? '') });
        return { ok: true, result: `« ${registry.label(id)} » est mis en évidence.` };
      }

      case 'look_at': {
        const id = String(args.id ?? '');
        const w = registry.widget(id);
        if (!w?.capture) return { ok: false, error: `« ${id} » n'est pas un widget visuel` };
        return { ok: true, result: `Image de « ${w.label} » :`, image: await w.capture() };
      }

      default:
        return { ok: false, error: `outil inconnu : ${name}` };
    }
  };

  return (name: UiToolName, args: Record<string, unknown>): Promise<ToolOutcome> => {
    const p = chain.then(() => run(name, args)).catch((e: Error) => ({ ok: false, error: e.message }));
    chain = p;
    return p;
  };
}
