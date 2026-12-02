import { randomUUID } from 'node:crypto';
import { query, type Query, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext, ClientMessage, Effort, ServerMessage, UiToolName } from '@aiassistant/shared';
import { allApiTools, apiToolsFor, createApiServers, type ApiTool } from './apiGateway';
import { AGENT_DIR, CONFIG, agentEnv, authMode } from './config';
import { cachedModel } from './models';
import { formatUserMessage, SYSTEM_PROMPT } from './prompt';
import { listSkills, skillNames, skillsVersion } from './skills';
import { createUiServer, UI_SERVER, UI_TOOL_IDS, type UiToolResult } from './uiTools';

// Long : une action « confirm » attend que l'utilisateur clique Autoriser ou Refuser.
const TOOL_TIMEOUT_MS = 180_000;
const IDLE_CLOSE_MS = 15 * 60_000;
const MAX_TOOL_OUTPUT = 4000;

/**
 * Outils intégrés de Claude Code, tous retirés : l'agent ne doit pas toucher à la machine du
 * serveur. `tools: ['Skill']` suffit déjà ; la liste sert de seconde barrière.
 */
const BUILTIN_TOOLS = [
  'Bash', 'BashOutput', 'KillShell', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep',
  'WebFetch', 'WebSearch', 'Task', 'Agent', 'TodoWrite', 'ExitPlanMode', 'LS',
];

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

interface Running {
  q: Query;
  input: MessageQueue;
  skillsVersion: number;
  model: string | null;
  effort: Effort | null;
  /** Outils API de l'écran actif (passerelle OpenAPI), mis à jour par setMcpServers. */
  apiToolIds: string[];
}

/**
 * Une conversation = un onglet du navigateur (une connexion WebSocket).
 *
 * Le sous-processus Claude Code reste ouvert entre les messages (moins de latence). Il est
 * relancé en reprenant la même session (`resume`) quand les skills, le modèle ou l'effort
 * changent ou après une période d'inactivité, et recréé à neuf sur « Nouvelle conversation ».
 * Quand l'écran change, ses outils API sont remplacés à chaud (setMcpServers), sans relance.
 */
export class ChatSession {
  private running: Running | null = null;
  private sessionId: string | null = null;
  private busy = false;
  private pending = new Map<string, { resolve: (r: UiToolResult) => void; timer: NodeJS.Timeout }>();
  /** Messages dont le texte a déjà été envoyé en streaming (pour ne pas le renvoyer en double). */
  private streamed = new Set<string>();
  private idleTimer: NodeJS.Timeout | null = null;
  /** Jeton de l'utilisateur connecté : transmis aux API métier, jamais au modèle. */
  private userToken: string | null = null;

  constructor(private send: (m: ServerMessage) => void) {
    void this.sendStatus(CONFIG.model);
  }

  handle(msg: ClientMessage) {
    switch (msg.type) {
      case 'auth': {
        const token = typeof msg.token === 'string' && msg.token ? msg.token : null;
        // Autre utilisateur : l'historique contient des données lues avec les droits du précédent,
        // on repart d'une conversation vide (imposé ici, côté serveur).
        if (this.userToken && token !== this.userToken) {
          this.stop();
          this.sessionId = null;
          this.busy = false;
        }
        this.userToken = token;
        return;
      }
      case 'user_message':
        return void this.userMessage(msg.text, msg.context, msg.model ?? CONFIG.model, msg.effort ?? CONFIG.effort ?? null);
      case 'interrupt':
        return void this.running?.q.interrupt().catch(() => {});
      case 'reset':
        this.stop();
        this.sessionId = null;
        this.busy = false;
        return;
      case 'tool_response': {
        const p = this.pending.get(msg.requestId);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(msg.requestId);
        p.resolve({ ok: msg.ok, result: msg.result, error: msg.error, image: msg.image });
        return;
      }
    }
  }

  dispose() {
    this.stop();
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, error: 'Navigateur déconnecté' });
    }
    this.pending.clear();
  }

  private async userMessage(text: string, context: AppContext, model: string | null, effort: Effort | null) {
    if (this.busy) return this.send({ type: 'error', message: 'Une réponse est déjà en cours.' });
    const clean = String(text ?? '').trim();
    if (!clean) return;
    this.busy = true;
    this.touch();
    this.send({ type: 'turn_start' });
    // Nouvelles skills, autre modèle ou autre niveau de réflexion : on relance le processus
    // en reprenant la conversation (resume), l'historique est conservé.
    const r = this.running;
    if (r && (r.skillsVersion !== skillsVersion() || r.model !== model || r.effort !== effort)) this.stop();
    // Outils API proposés sur l'écran affiché (x-agent.screens dans les specs OpenAPI).
    const apiTools = apiToolsFor(context?.active?.id ?? null);
    if (!this.running) this.start(model, effort, apiTools);
    else if (!sameIds(this.running.apiToolIds, apiTools)) await this.swapApiTools(this.running, apiTools);
    if (!this.running) return;
    this.running.input.push({
      type: 'user',
      message: { role: 'user', content: formatUserMessage(clean, context) },
      parent_tool_use_id: null,
    });
  }

  /** Écran changé : on remplace les serveurs MCP à chaud, sans relancer Claude. */
  private async swapApiTools(r: Running, apiTools: ApiTool[]) {
    try {
      // Un serveur qui garde le même nom (ex. « crm ») n'est pas relu par Claude Code : on retire
      // d'abord les serveurs API, puis on ajoute les nouveaux, qui sont alors listés à neuf.
      await r.q.setMcpServers(this.mcpServers([]));
      const res = await r.q.setMcpServers(this.mcpServers(apiTools));
      if (Object.keys(res.errors).length) console.warn('[agent] setMcpServers :', res.errors);
      r.apiToolIds = apiTools.map((t) => t.id);
      console.log(`[agent] écran changé, outils API remplacés à chaud : ${r.apiToolIds.join(', ') || 'aucun'}`);
    } catch (e) {
      // Repli : relance complète en reprenant la conversation.
      console.warn(`[agent] setMcpServers a échoué (${(e as Error).message}), relance de la session`);
      this.stop();
      this.start(r.model, r.effort, apiTools);
    }
  }

  private mcpServers(apiTools: ApiTool[]) {
    return {
      [UI_SERVER]: createUiServer((name, args) => this.callBrowser(name, args)),
      ...createApiServers(apiTools, () => this.userToken),
    };
  }

  private start(model: string | null, effort: Effort | null, apiTools: ApiTool[]) {
    const info = cachedModel(model);
    // Effort ignoré si le modèle n'en accepte pas (ou pas ce niveau-là).
    const useEffort = effort && (!info || info.efforts.includes(effort)) ? effort : null;
    const input = new MessageQueue();
    const q = query({
      prompt: input,
      options: {
        cwd: AGENT_DIR,
        systemPrompt: SYSTEM_PROMPT,
        // Aucun outil intégré (fichiers, shell, web) sauf Skill : seulement nos outils d'interface,
        // les outils API de l'écran (passerelle OpenAPI) et les skills.
        tools: ['Skill'],
        disallowedTools: BUILTIN_TOOLS,
        mcpServers: this.mcpServers(apiTools),
        // Chaque appel d'outil passe par ce filtre : nos serveurs internes (source sdk) et Skill, rien d'autre.
        canUseTool: async (toolName, _input, { mcpServer }) => {
          const internal = !mcpServer || mcpServer.source === 'sdk';
          const allowed = UI_TOOL_IDS.includes(toolName) || (this.running?.apiToolIds ?? []).includes(toolName);
          if ((allowed && internal) || toolName === 'Skill') return { behavior: 'allow' };
          return { behavior: 'deny', message: `L'outil ${toolName} n'est pas disponible dans cette application.` };
        },
        // Seulement les réglages du dossier agent/ : ni ~/.claude, ni les skills personnelles.
        settingSources: ['project'],
        skills: skillNames(),
        includePartialMessages: true,
        ...(info?.adaptiveThinking === false ? {} : { thinking: { type: 'adaptive', display: 'summarized' } as const }),
        ...(model ? { model } : {}),
        ...(useEffort ? { effort: useEffort } : {}),
        ...(this.sessionId ? { resume: this.sessionId } : {}),
        maxTurns: 40,
        env: agentEnv(),
        stderr: (d) => process.stderr.write(`[claude] ${d}`),
      },
    });
    const running: Running = { q, input, skillsVersion: skillsVersion(), model, effort, apiToolIds: apiTools.map((t) => t.id) };
    this.running = running;
    void this.pump(running);
  }

  private stop() {
    const r = this.running;
    this.running = null;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (!r) return;
    r.input.close();
    r.q.close();
  }

  private touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => !this.busy && this.stop(), IDLE_CLOSE_MS);
  }

  /** Lit les messages du SDK et les traduit en événements simples pour le panel de chat. */
  private async pump(r: Running) {
    try {
      for await (const m of r.q) {
        if (this.running !== r) break;
        this.onSdkMessage(m);
      }
    } catch (e) {
      if (this.running === r) {
        this.send({ type: 'turn_end', ok: false, error: (e as Error).message });
      }
    } finally {
      if (this.running === r) {
        this.running = null;
        if (this.busy) this.send({ type: 'turn_end', ok: false, error: "L'assistant s'est arrêté de façon inattendue." });
        this.busy = false;
      }
    }
  }

  private onSdkMessage(m: SDKMessage) {
    switch (m.type) {
      case 'system':
        if (m.subtype === 'init') {
          this.sessionId = m.session_id;
          // Le SDK liste toutes les skills découvertes ; seules les nôtres sont activées.
          const skills = m.skills.filter((s) => skillNames().includes(s));
          console.log(`[agent] session ${m.session_id} · modèle ${m.model} · outils : ${m.tools.join(', ') || 'aucun'} · skills : ${skills.join(', ') || 'aucune'}`);
          this.send({ type: 'status', status: { auth: authMode(), model: m.model, skills, apiTools: apiToolInfos() } });
        }
        return;

      case 'stream_event': {
        if (m.parent_tool_use_id) return;
        const ev = m.event;
        if (ev.type === 'message_start') this.streamed.add(ev.message.id);
        else if (ev.type === 'content_block_start') {
          const b = ev.content_block;
          if (b.type === 'text') this.send({ type: 'text_start' });
          else if (b.type === 'thinking') this.send({ type: 'thinking_start' });
          else if (b.type === 'tool_use' || b.type === 'mcp_tool_use') this.send({ type: 'tool_start', id: b.id, name: b.name });
        } else if (ev.type === 'content_block_delta') {
          const d = ev.delta;
          if (d.type === 'text_delta') this.send({ type: 'text_delta', text: d.text });
          else if (d.type === 'thinking_delta') this.send({ type: 'thinking_delta', text: d.thinking });
        }
        return;
      }

      case 'assistant': {
        if (m.parent_tool_use_id) return;
        const wasStreamed = this.streamed.has(m.message.id);
        for (const b of m.message.content) {
          if (b.type === 'tool_use') this.send({ type: 'tool_input', id: b.id, name: b.name, input: b.input });
          else if (b.type === 'text' && !wasStreamed && b.text) {
            this.send({ type: 'text_start' });
            this.send({ type: 'text_delta', text: b.text });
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
          this.send({ type: 'tool_end', id: b.tool_use_id, ok: !b.is_error, output: toolOutputText(b.content) });
        }
        return;
      }

      case 'result':
        this.busy = false;
        this.streamed.clear();
        this.touch();
        this.send({
          type: 'turn_end',
          ok: m.subtype === 'success' && !m.is_error,
          error: m.subtype === 'success' ? (m.is_error ? m.result : undefined) : m.errors?.join('\n') || m.subtype,
          durationMs: m.duration_ms,
          costUsd: m.total_cost_usd,
        });
        return;
    }
  }

  /** Envoie un appel d'outil au navigateur et attend qu'il l'applique. */
  private callBrowser(name: UiToolName, args: Record<string, unknown>): Promise<UiToolResult> {
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve({ ok: false, error: "Le navigateur n'a pas répondu à temps." });
      }, TOOL_TIMEOUT_MS);
      this.pending.set(requestId, { resolve, timer });
      this.send({ type: 'tool_request', requestId, name, args });
    });
  }

  private async sendStatus(model: string | null) {
    const skills = await listSkills().catch(() => []);
    this.send({ type: 'status', status: { auth: authMode(), model, skills: skills.map((s) => s.name), apiTools: apiToolInfos() } });
  }
}

function toolOutputText(content: unknown): string {
  let text: string;
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content))
    text = content
      .map((c: { type?: string; text?: string }) => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : ''))
      .filter(Boolean)
      .join('\n');
  else text = '';
  return text.length > MAX_TOOL_OUTPUT ? `${text.slice(0, MAX_TOOL_OUTPUT)}…` : text;
}

function sameIds(a: string[], b: ApiTool[]): boolean {
  return a.length === b.length && b.every((t) => a.includes(t.id));
}

function apiToolInfos() {
  return allApiTools().map(({ id, api, title }) => ({ id, api, title }));
}
