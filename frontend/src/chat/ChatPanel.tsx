import { useEffect, useRef, useState } from 'react';
import { useActiveScreen, useRegistry } from '../ai/react';
import type { AiRegistry } from '../ai/registry';
import { renderMarkdown } from './markdown';
import { ModelPicker, useModelChoice } from './ModelPicker';
import { SkillsPanel } from './SkillsPanel';
import { useUser } from '../user';
import type { ApiToolInfo } from '@aiassistant/shared';
import { useAssistant, type Entry, type Item } from './useAssistant';

const AUTH_LABEL = {
  oauth_token: 'abonnement',
  api_key: 'clé API',
  local_login: 'connexion locale',
  github_token: 'Copilot · jeton GitHub',
  copilot_login: 'Copilot · connexion locale',
};

export function ChatPanel() {
  const registry = useRegistry();
  const screen = useActiveScreen();
  const user = useUser();
  const { entries, busy, conn, status, ask, interrupt, reset, answerConfirm } = useAssistant(registry, user.token);
  const choice = useModelChoice();
  const [tab, setTab] = useState<'chat' | 'skills'>('chat');
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // Défilement automatique, sauf si l'utilisateur est remonté dans l'historique.
  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [entries]);

  const submit = (text = draft) => {
    if (!text.trim() || busy) return;
    ask(text, choice.selected.model, choice.selected.effort);
    setDraft('');
    stick.current = true;
  };

  return (
    <aside className="chat">
      <header className="chat-head">
        <div className="chat-title">
          <span className="chat-logo">✦</span>
          <div>
            <strong>Assistant</strong>
            <div className="chat-sub">
              <span className={`dot ${conn}`} /> {conn === 'open' ? (screen ? `voit : ${screen.title}` : 'connecté') : conn === 'connecting' ? 'connexion…' : 'déconnecté'}
            </div>
          </div>
        </div>
        <div className="tabs">
          <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
            Chat
          </button>
          <button className={tab === 'skills' ? 'on' : ''} onClick={() => setTab('skills')}>
            Skills
          </button>
        </div>
      </header>

      {tab === 'skills' ? (
        <SkillsPanel />
      ) : (
        <>
          <div
            className="chat-list"
            ref={listRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}
          >
            {entries.length === 0 && (
              <div className="chat-empty">
                <p>
                  Je vois l'écran <strong>{screen?.title ?? '…'}</strong> : je peux modifier ses paramètres, lancer ses actions, vous expliquer son fonctionnement ou
                  vous montrer où cliquer.
                </p>
                {screen?.suggestions?.length ? (
                  <div className="suggestions">
                    {screen.suggestions.map((s) => (
                      <button key={s} onClick={() => submit(s)} disabled={busy || conn !== 'open'}>
                        {s}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
            {entries.map((e, i) => (
              <EntryView key={i} entry={e} registry={registry} apiTools={status?.apiTools ?? []} onConfirm={answerConfirm} />
            ))}
          </div>

          <div className="chat-input">
            <textarea
              value={draft}
              placeholder={conn === 'open' ? 'Demandez quelque chose… (Entrée pour envoyer)' : 'Connexion au serveur…'}
              rows={2}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <div className="chat-actions">
              <button className="btn ghost small" onClick={reset} disabled={!entries.length} title="Oublier la conversation">
                Nouvelle conversation
              </button>
              {busy ? (
                <button className="btn danger small" onClick={interrupt}>
                  ■ Stop
                </button>
              ) : (
                <button className="btn primary small" onClick={() => submit()} disabled={!draft.trim() || conn !== 'open'}>
                  Envoyer
                </button>
              )}
            </div>
            <div className="chat-status">
              <ModelPicker choice={choice} disabled={busy} />
              {status && <span title={status.model ? `Modèle utilisé : ${status.model}` : undefined}>{AUTH_LABEL[status.auth]}</span>}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}

function EntryView({ entry, registry, apiTools, onConfirm }: { entry: Entry; registry: AiRegistry; apiTools: ApiToolInfo[]; onConfirm: (key: string, ok: boolean) => void }) {
  if (entry.role === 'user') return <div className="msg user">{entry.text}</div>;
  if (entry.role === 'notice') return <div className="msg notice">{entry.text}</div>;
  const empty = entry.items.every((it) => (it.kind === 'text' || it.kind === 'thinking') && !it.text.trim());
  return (
    <div className="msg bot">
      {entry.items.map((it, i) => (
        <ItemView key={i} item={it} registry={registry} apiTools={apiTools} onConfirm={onConfirm} live={!entry.done && i === entry.items.length - 1} />
      ))}
      {!entry.done && empty && <div className="typing"><span /><span /><span /></div>}
      {entry.error && <div className="msg-error">⚠ {entry.error}</div>}
      {entry.done && entry.durationMs !== undefined && (
        <div className="msg-meta">
          {(entry.durationMs / 1000).toFixed(1)} s{entry.costUsd ? ` · ~$${entry.costUsd.toFixed(4)}` : ''}        </div>
      )}
    </div>
  );
}

function ItemView({ item, registry, apiTools, onConfirm, live }: { item: Item; registry: AiRegistry; apiTools: ApiToolInfo[]; onConfirm: (key: string, ok: boolean) => void; live: boolean }) {
  switch (item.kind) {
    case 'text':
      return item.text ? <div className="md" dangerouslySetInnerHTML={{ __html: renderMarkdown(item.text) }} /> : null;
    case 'thinking':
      return item.text.trim() ? (
        <details className="thinking" open={live}>
          <summary>{live ? 'Réflexion…' : 'Réflexion'}</summary>
          <div>{item.text}</div>
        </details>
      ) : null;
    case 'tool': {
      const { icon, label } = describeTool(item.name, item.input, registry, apiTools);
      return (
        <details className={`tool ${item.status}`}>
          <summary>
            <span className="tool-icon">{icon}</span>
            <span className="tool-label">{label}</span>
            <span className="tool-status">{item.status === 'running' ? <span className="spinner" /> : item.status === 'ok' ? '✓' : '✗'}</span>
          </summary>
          <div className="tool-detail">
            <div className="tool-name">{item.name}</div>
            {item.input !== undefined && <pre>{JSON.stringify(item.input, null, 2)}</pre>}
            {item.output && <pre className="tool-output">{item.output}</pre>}
          </div>
        </details>
      );
    }
    case 'confirm':
      return (
        <div className={`confirm ${item.state}`}>
          <div>
            Le bot veut exécuter <strong>« {item.label} »</strong>
            {item.description ? <div className="confirm-desc">{item.description}</div> : null}
          </div>
          {item.state === 'pending' ? (
            <div className="confirm-btns">
              <button className="btn danger small" onClick={() => onConfirm(item.key, true)}>
                Autoriser
              </button>
              <button className="btn ghost small" onClick={() => onConfirm(item.key, false)}>
                Refuser
              </button>
            </div>
          ) : (
            <div className="confirm-state">{item.state === 'accepted' ? 'Autorisé' : 'Refusé'}</div>
          )}
        </div>
      );
  }
}

/** Libellé lisible d'un appel d'outil : « Modifie Devise → USD », « Exécute Calculer »… */
function describeTool(name: string, input: unknown, registry: AiRegistry, apiTools: ApiToolInfo[]): { icon: string; label: string } {
  const a = (input ?? {}) as Record<string, any>;
  // Outil tiré d'une API métier : « CRM · Rechercher des clients (search: Globex) »
  const api = apiTools.find((t) => t.id === name);
  if (api) {
    const args = Object.entries(a)
      .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
      .join(', ');
    return { icon: '🔌', label: `${api.api.toUpperCase()} · ${api.title}${args ? ` (${args})` : ''}` };
  }
  const short = name.replace(/^mcp__ui__/, '');
  const fmt = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
  switch (short) {
    case 'get_screen_state':
      return { icon: '👁', label: "Lit l'écran" };
    case 'set_values': {
      const changes = Array.isArray(a.changes) ? a.changes : [];
      const text = changes.map((c: any) => `${registry.label(c.id)} → ${fmt(c.value)}`).join(', ');
      return { icon: '✎', label: changes.length ? `Modifie ${text}` : 'Modifie des champs' };
    }
    case 'invoke_action':
      return { icon: '⚡', label: a.id ? `Exécute « ${registry.label(a.id)} »` : 'Exécute une action' };
    case 'navigate':
      return { icon: '↪', label: a.screen ? `Ouvre « ${registry.screens.find((s) => s.id === a.screen)?.title ?? a.screen} »` : "Change d'écran" };
    case 'highlight':
      return { icon: '◎', label: a.id ? `Montre « ${registry.label(a.id)} »` : 'Montre un élément' };
    case 'look_at':
      return { icon: '🖼', label: a.id ? `Regarde « ${registry.label(a.id)} »` : 'Regarde un widget' };
    case 'Skill': {
      const skill = a.skill ?? a.command ?? a.name;
      return { icon: '📘', label: skill ? `Charge la skill « ${skill} »` : 'Charge une skill' };
    }
    default:
      return { icon: '🔧', label: short };
  }
}
