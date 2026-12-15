import { createSdkMcpServer, query, tool, type Query, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { EFFORTS, type AiModel, type Effort } from '@aiassistant/shared';
import { AGENT_DIR, agentEnv } from '../config';
import { systemPrompt } from '../prompt';
import { skillNames, skillsVersion } from '../skills';
import { toolId, toolOutputText, type ToolDef } from '../tools';
import { UI_SERVER } from '../uiTools';
import type { Engine, Runner, RunnerOptions } from './types';

/**
 * Outils intégrés de Claude Code, tous retirés : l'agent ne doit pas toucher à la machine du
 * serveur. `tools: ['Skill']` suffit déjà ; la liste sert de seconde barrière.
 */
const BUILTIN_TOOLS = [
  'Bash', 'BashOutput', 'KillShell', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep',
  'WebFetch', 'WebSearch', 'Task', 'Agent', 'TodoWrite', 'ExitPlanMode', 'LS',
];

export const claudeEngine: Engine = {
  id: 'claude',
  listModels,
  start: (o) => new ClaudeRunner(o),
};

/** File asynchrone : alimente le query() en messages utilisateur (mode « streaming input »). */
class MessageQueue implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = [];
  private waiting: ((r: IteratorResult<SDKUserMessage>) => void) | null = null;
  private closed = false;

  push(m: SDKUserMessage) {
    if (this.closed) return;
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      w({ value: m, done: false });
    } else this.items.push(m);
  }

  close() {
    this.closed = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = null;
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const m = this.items.shift();
        if (m) return Promise.resolve({ value: m, done: false });
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => (this.waiting = resolve));
      },
    };
  }
}

/** Un serveur MCP en mémoire (dans le process Node) par serveur d'outils (ui, crm…). */
function sdkServers(tools: ToolDef[]) {
  const byServer = new Map<string, ToolDef[]>();
  for (const t of tools) byServer.set(t.server, [...(byServer.get(t.server) ?? []), t]);
  return Object.fromEntries(
    [...byServer].map(([name, list]) => [
      name,
      createSdkMcpServer({
        name,
        version: '1.0.0',
        alwaysLoad: true,
        // Long : une action « confirm » attend que l'utilisateur clique Autoriser ou Refuser.
        timeout: 200_000,
        tools: list.map((t) => tool(t.name, t.description, t.shape, (args) => t.run(args as Record<string, unknown>), t.annotations ? { annotations: t.annotations } : undefined)),
      }),
    ]),
  );
}

/**
 * Le sous-processus Claude Code reste ouvert entre les messages (moins de latence). Quand
 * l'écran change, ses outils API sont remplacés à chaud (setMcpServers), sans relance.
 */
class ClaudeRunner implements Runner {
  readonly model: string | null;
  readonly effort: Effort | null;
  readonly skillsVersion = skillsVersion();
  toolIds: string[];
  private q: Query;
  private input = new MessageQueue();
  private closed = false;
  /** Messages dont le texte a déjà été envoyé en streaming (pour ne pas le renvoyer en double). */
  private streamed = new Set<string>();

  constructor(private o: RunnerOptions) {
    this.model = o.model;
    this.effort = o.effort;
    this.toolIds = o.tools.map(toolId);
    const adaptive = cachedAdaptive(o.model);
    this.q = query({
      prompt: this.input,
      options: {
        cwd: AGENT_DIR,
        systemPrompt: systemPrompt('claude'),
        // Aucun outil intégré (fichiers, shell, web) sauf Skill : seulement nos outils d'interface,
        // les outils API de l'écran (passerelle OpenAPI) et les skills.
        tools: ['Skill'],
        disallowedTools: BUILTIN_TOOLS,
        mcpServers: sdkServers(o.tools),
        // Chaque appel d'outil passe par ce filtre : nos serveurs internes (source sdk) et Skill, rien d'autre.
        canUseTool: async (toolName, _input, { mcpServer }) => {
          const internal = !mcpServer || mcpServer.source === 'sdk';
          if ((internal && this.toolIds.includes(toolName)) || toolName === 'Skill') return { behavior: 'allow' };
          return { behavior: 'deny', message: `L'outil ${toolName} n'est pas disponible dans cette application.` };
        },
        // Seulement les réglages du dossier agent/ : ni ~/.claude, ni les skills personnelles.
        settingSources: ['project'],
        skills: skillNames(),
        includePartialMessages: true,
        ...(adaptive === false ? {} : { thinking: { type: 'adaptive', display: 'summarized' } as const }),
        ...(o.model ? { model: o.model } : {}),
        ...(o.effort ? { effort: o.effort } : {}),
        ...(o.resume ? { resume: o.resume } : {}),
        maxTurns: 40,
        env: agentEnv(),
        stderr: (d) => process.stderr.write(`[claude] ${d}`),
      },
    });
    void this.pump();
  }

  send(text: string) {
    this.input.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null });
  }

  interrupt() {
    void this.q.interrupt().catch(() => {});
  }

  async setTools(tools: ToolDef[]): Promise<boolean> {
    try {
      // Un serveur qui garde le même nom (ex. « crm ») n'est pas relu par Claude Code : on retire
      // d'abord les serveurs API, puis on ajoute les nouveaux, qui sont alors listés à neuf.
      await this.q.setMcpServers(sdkServers(tools.filter((t) => t.server === UI_SERVER)));
      const res = await this.q.setMcpServers(sdkServers(tools));
      if (Object.keys(res.errors).length) console.warn('[agent] setMcpServers :', res.errors);
      this.toolIds = tools.map(toolId);
      return true;
    } catch (e) {
      console.warn(`[agent] setMcpServers a échoué (${(e as Error).message})`);
      return false;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.input.close();
    this.q.close();
  }

  /** Lit les messages du SDK et les traduit en événements simples pour le panel de chat. */
  private async pump() {
    try {
      for await (const m of this.q) {
        if (this.closed) break;
        this.onSdkMessage(m);
      }
    } catch (e) {
      if (!this.closed) this.o.host.emit({ type: 'turn_end', ok: false, error: (e as Error).message });
    } finally {
      if (!this.closed) {
        this.closed = true;
        this.o.host.exited();
      }
    }
  }

  private onSdkMessage(m: SDKMessage) {
    const emit = this.o.host.emit;
    switch (m.type) {
      case 'system':
        if (m.subtype === 'init') {
          // Le SDK liste toutes les skills découvertes ; seules les nôtres sont activées.
          const skills = m.skills.filter((s) => skillNames().includes(s));
          console.log(`[agent] session ${m.session_id} · modèle ${m.model} · outils : ${m.tools.join(', ') || 'aucun'} · skills : ${skills.join(', ') || 'aucune'}`);
          this.o.host.started({ sessionId: m.session_id, model: m.model, skills });
        }
        return;

      case 'stream_event': {
        if (m.parent_tool_use_id) return;
        const ev = m.event;
        if (ev.type === 'message_start') this.streamed.add(ev.message.id);
        else if (ev.type === 'content_block_start') {
          const b = ev.content_block;
          if (b.type === 'text') emit({ type: 'text_start' });
          else if (b.type === 'thinking') emit({ type: 'thinking_start' });
          else if (b.type === 'tool_use' || b.type === 'mcp_tool_use') emit({ type: 'tool_start', id: b.id, name: b.name });
        } else if (ev.type === 'content_block_delta') {
          const d = ev.delta;
          if (d.type === 'text_delta') emit({ type: 'text_delta', text: d.text });
          else if (d.type === 'thinking_delta') emit({ type: 'thinking_delta', text: d.thinking });
        }
        return;
      }

      case 'assistant': {
        if (m.parent_tool_use_id) return;
        const wasStreamed = this.streamed.has(m.message.id);
        for (const b of m.message.content) {
          if (b.type === 'tool_use') emit({ type: 'tool_input', id: b.id, name: b.name, input: b.input });
          else if (b.type === 'text' && !wasStreamed && b.text) {
            emit({ type: 'text_start' });
            emit({ type: 'text_delta', text: b.text });
          }
        }
        return;
      }

      case 'user': {
        if (m.parent_tool_use_id) return;
        const content = m.message.content;
        if (!Array.isArray(content)) return;
        for (const b of content) {
          if (b.type !== 'tool_result') continue;
          emit({ type: 'tool_end', id: b.tool_use_id, ok: !b.is_error, output: toolOutputText(b.content) });
        }
        return;
      }

      case 'result':
        this.streamed.clear();
        emit({
          type: 'turn_end',
          ok: m.subtype === 'success' && !m.is_error,
          error: m.subtype === 'success' ? (m.is_error ? m.result : undefined) : m.errors?.join('\n') || m.subtype,
          durationMs: m.duration_ms,
          costUsd: m.total_cost_usd,
        });
        return;
    }
  }
}

/* ------------------------------ Modèles ------------------------------ */

let adaptiveByModel = new Map<string, boolean>();

/** Le modèle accepte-t-il la réflexion adaptative ? (undefined : inconnu, on la demande) */
function cachedAdaptive(model: string | null): boolean | undefined {
  return model ? adaptiveByModel.get(model) : undefined;
}

/**
 * Démarre Claude Code sans envoyer de message : la poignée de main `initialize` suffit pour
 * obtenir la liste des modèles du compte (celle de /model). Aucun modèle n'est appelé.
 */
async function listModels(): Promise<AiModel[]> {
  const input: AsyncIterable<SDKUserMessage> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) };
  const q = query({ prompt: input, options: { cwd: AGENT_DIR, tools: [], settingSources: [], env: agentEnv() } });
  try {
    const list = await Promise.race([
      q.supportedModels(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Délai dépassé pour lister les modèles')), 30_000)),
    ]);
    const models = list
      .filter((m) => m.value)
      .map((m) => ({
        value: m.value,
        label: m.displayName || m.value,
        ...(m.description ? { description: m.description } : {}),
        efforts: m.supportsEffort === false ? [] : m.supportedEffortLevels ? EFFORTS.filter((e) => m.supportedEffortLevels!.includes(e)) : [...EFFORTS],
        adaptiveThinking: m.supportsAdaptiveThinking !== false,
      }));
    adaptiveByModel = new Map(models.map((m) => [m.value, m.adaptiveThinking]));
    return models;
  } finally {
    q.close();
  }
}
