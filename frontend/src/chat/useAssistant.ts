import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AssistantStatus, ClientMessage, Effort, ServerMessage } from '@aiassistant/shared';
import { createExecutor } from '../ai/executor';
import type { ActionDef, AiRegistry } from '../ai/registry';

export type Item =
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; id: string; name: string; input?: unknown; status: 'running' | 'ok' | 'error'; output?: string }
  | { kind: 'confirm'; key: string; label: string; description?: string; args: Record<string, unknown>; state: 'pending' | 'accepted' | 'refused' };

export type Entry =
  | { role: 'user'; text: string }
  | { role: 'assistant'; items: Item[]; done: boolean; error?: string; durationMs?: number; costUsd?: number }
  | { role: 'notice'; text: string };

type Conn = 'connecting' | 'open' | 'closed';

/**
 * Connexion au backend et état de la conversation.
 *
 * Chaque message part avec le contexte de l'écran (registry.context()). Les appels d'outils du
 * bot (tool_request) sont exécutés ici, dans le navigateur, puis renvoyés au serveur.
 */
export function useAssistant(registry: AiRegistry, userToken: string) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [conn, setConn] = useState<Conn>('connecting');
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const confirms = useRef(new Map<string, (ok: boolean) => void>());

  /** Modifie le tour de l'assistant en cours (le crée au besoin). */
  const updateTurn = useCallback((fn: (items: Item[]) => Item[], patch?: Partial<Extract<Entry, { role: 'assistant' }>>) => {
    setEntries((list) => {
      const last = list[list.length - 1];
      if (last?.role === 'assistant' && !last.done) {
        return [...list.slice(0, -1), { ...last, items: fn(last.items), ...patch }];
      }
      return [...list, { role: 'assistant', items: fn([]), done: false, ...patch }];
    });
  }, []);

  const send = useCallback((m: ClientMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
  }, []);

  /** Confirmation d'une action « confirm » : carte Autoriser / Refuser dans le chat. */
  const confirm = useCallback(
    (action: ActionDef, args: Record<string, unknown>) =>
      new Promise<boolean>((resolve) => {
        const key = crypto.randomUUID();
        confirms.current.set(key, resolve);
        updateTurn((items) => [...items, { kind: 'confirm', key, label: action.label, description: action.description, args, state: 'pending' }]);
      }),
    [updateTurn],
  );

  const execute = useMemo(() => createExecutor(registry, confirm), [registry, confirm]);

  const answerConfirm = useCallback(
    (key: string, ok: boolean) => {
      confirms.current.get(key)?.(ok);
      confirms.current.delete(key);
      setEntries((list) =>
        list.map((e) =>
          e.role !== 'assistant' ? e : { ...e, items: e.items.map((it) => (it.kind === 'confirm' && it.key === key ? { ...it, state: ok ? 'accepted' : 'refused' } : it)) },
        ),
      );
    },
    [],
  );

  const onMessage = useCallback(
    (m: ServerMessage) => {
      switch (m.type) {
        case 'status':
          return setStatus(m.status);
        case 'turn_start':
          setBusy(true);
          return updateTurn((items) => items);
        case 'text_start':
          return updateTurn((items) => [...items, { kind: 'text', text: '' }]);
        case 'thinking_start':
          return updateTurn((items) => [...items, { kind: 'thinking', text: '' }]);
        case 'text_delta':
        case 'thinking_delta': {
          const kind = m.type === 'text_delta' ? 'text' : 'thinking';
          return updateTurn((items) => {
            const last = items[items.length - 1];
            if (last?.kind === kind) return [...items.slice(0, -1), { ...last, text: last.text + m.text }];
            return [...items, { kind, text: m.text }];
          });
        }
        case 'tool_start':
        case 'tool_input':
          return updateTurn((items) => {
            const i = items.findIndex((it) => it.kind === 'tool' && it.id === m.id);
            const input = m.type === 'tool_input' ? m.input : undefined;
            if (i < 0) return [...items, { kind: 'tool', id: m.id, name: m.name, input, status: 'running' }];
            const it = items[i] as Extract<Item, { kind: 'tool' }>;
            return items.map((x, j) => (j === i ? { ...it, input: input ?? it.input } : x));
          });
        case 'tool_end':
          return updateTurn((items) =>
            items.map((it) => (it.kind === 'tool' && it.id === m.id ? { ...it, status: m.ok ? 'ok' : 'error', output: m.output } : it)),
          );
        case 'turn_end':
          setBusy(false);
          // Une confirmation restée en attente n'a plus d'objet.
          for (const [, resolve] of confirms.current) resolve(false);
          confirms.current.clear();
          return updateTurn(
            (items) => items.map((it) => (it.kind === 'tool' && it.status === 'running' ? { ...it, status: 'error' } : it.kind === 'confirm' && it.state === 'pending' ? { ...it, state: 'refused' } : it)),
            { done: true, error: m.ok ? undefined : m.error, durationMs: m.durationMs, costUsd: m.costUsd },
          );
        case 'tool_request':
          void execute(m.name, m.args).then((r) => send({ type: 'tool_response', requestId: m.requestId, ...r }));
          return;
        case 'error':
          return setEntries((list) => [...list, { role: 'notice', text: m.message }]);
      }
    },
    [execute, send, updateTurn],
  );

  // Jeton de l'utilisateur : envoyé à la connexion et à chaque changement d'utilisateur.
  const tokenRef = useRef(userToken);
  tokenRef.current = userToken;
  const firstToken = useRef(userToken);
  useEffect(() => {
    send({ type: 'auth', token: userToken });
    if (userToken === firstToken.current) return;
    // Autre utilisateur : le serveur repart d'une conversation vide, l'affichage aussi.
    firstToken.current = userToken;
    for (const [, resolve] of confirms.current) resolve(false);
    confirms.current.clear();
    setBusy(false);
    setEntries((l) => (l.length ? [{ role: 'notice', text: 'Utilisateur changé : nouvelle conversation.' }] : l));
  }, [userToken, send]);

  // Connexion WebSocket avec reconnexion automatique.
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;
  useEffect(() => {
    let stopped = false;
    let retry: ReturnType<typeof setTimeout>;
    let wasOpen = false;
    const connect = () => {
      setConn('connecting');
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        setConn('open');
        ws.send(JSON.stringify({ type: 'auth', token: tokenRef.current } satisfies ClientMessage));
        if (wasOpen) setEntries((l) => (l.length ? [...l, { role: 'notice', text: 'Connexion rétablie : le bot repart d\'une conversation vide.' }] : l));
        wasOpen = true;
      };
      ws.onmessage = (ev) => onMessageRef.current(JSON.parse(ev.data));
      ws.onclose = () => {
        setConn('closed');
        setBusy(false);
        setEntries((list) => {
          const last = list[list.length - 1];
          return last?.role === 'assistant' && !last.done ? [...list.slice(0, -1), { ...last, done: true, error: 'Connexion perdue' }] : list;
        });
        if (!stopped) retry = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      wsRef.current?.close();
    };
  }, []);

  const ask = useCallback(
    (text: string, model: string | null, effort: Effort | null) => {
      const t = text.trim();
      if (!t || busy || conn !== 'open') return;
      setEntries((list) => [...list, { role: 'user', text: t }]);
      setBusy(true);
      send({ type: 'user_message', text: t, context: registry.context(), model, effort });
    },
    [busy, conn, registry, send],
  );

  const interrupt = useCallback(() => send({ type: 'interrupt' }), [send]);

  const reset = useCallback(() => {
    send({ type: 'reset' });
    for (const [, resolve] of confirms.current) resolve(false);
    confirms.current.clear();
    setEntries([]);
    setBusy(false);
  }, [send]);

  return { entries, busy, conn, status, ask, interrupt, reset, answerConfirm };
}
