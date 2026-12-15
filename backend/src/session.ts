import { randomUUID } from 'node:crypto';
import type { AppContext, ClientMessage, Effort, ServerMessage, UiToolName } from '@aiassistant/shared';
import { allApiTools, apiToolDefs, apiToolsFor } from './apiGateway';
import { CONFIG, authMode } from './config';
import { engine, type Runner } from './engines';
import { cachedModel } from './models';
import { formatUserMessage } from './prompt';
import { listSkills, skillsVersion } from './skills';
import { toolId, type ToolDef } from './tools';
import { uiTools, type UiToolResult } from './uiTools';

// Long : une action « confirm » attend que l'utilisateur clique Autoriser ou Refuser.
const TOOL_TIMEOUT_MS = 180_000;
const IDLE_CLOSE_MS = 15 * 60_000;

/**
 * Une conversation = un onglet du navigateur (une connexion WebSocket).
 *
 * Le processus du moteur (Claude Code ou Copilot CLI, voir engines/) reste ouvert entre les
 * messages (moins de latence). Il est relancé en reprenant la même session quand les skills,
 * le modèle ou l'effort changent ou après une période d'inactivité, et recréé à neuf sur
 * « Nouvelle conversation ». Quand l'écran change, ses outils API sont remplacés à chaud si le
 * moteur le permet (Claude), sinon par une relance qui reprend la session (Copilot).
 */
export class ChatSession {
  private running: Runner | null = null;
  private sessionId: string | null = null;
  private busy = false;
  private pending = new Map<string, { resolve: (r: UiToolResult) => void; timer: NodeJS.Timeout }>();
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
        return void this.running?.interrupt();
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
    // Effort ignoré si le modèle n'en accepte pas (ou pas ce niveau-là).
    const info = cachedModel(model);
    const useEffort = effort && (!info || info.efforts.includes(effort)) ? effort : null;
    // Nouvelles skills, autre modèle ou autre niveau de réflexion : on relance le processus
    // en reprenant la conversation, l'historique est conservé.
    const r = this.running;
    if (r && (r.skillsVersion !== skillsVersion() || r.model !== model || r.effort !== useEffort)) this.stop();
    // Outils API proposés sur l'écran affiché (x-agent.screens dans les specs OpenAPI).
    const tools = this.tools(context?.active?.id ?? null);
    if (!this.running) this.start(model, useEffort, tools);
    else if (!sameIds(this.running.toolIds, tools)) await this.swapTools(this.running, tools);
    this.running?.send(formatUserMessage(clean, context));
  }

  /** Outils d'interface + outils API de l'écran affiché. */
  private tools(screen: string | null): ToolDef[] {
    return [...uiTools((name, args) => this.callBrowser(name, args)), ...apiToolDefs(apiToolsFor(screen), () => this.userToken)];
  }

  /** Écran changé : outils remplacés à chaud, ou relance en reprenant la conversation. */
  private async swapTools(r: Runner, tools: ToolDef[]) {
    const ids = tools.filter((t) => t.server !== 'ui').map(toolId);
    if (await r.setTools(tools)) {
      console.log(`[agent] écran changé, outils API remplacés à chaud : ${ids.join(', ') || 'aucun'}`);
      return;
    }
    if (this.running !== r) return;
    console.log(`[agent] écran changé, relance de la session avec les outils API : ${ids.join(', ') || 'aucun'}`);
    this.stop();
    this.start(r.model, r.effort, tools);
  }

  private start(model: string | null, effort: Effort | null, tools: ToolDef[]) {
    let runner: Runner | null = null;
    const current = () => runner !== null && this.running === runner;
    runner = engine.start({
      model,
      effort,
      resume: this.sessionId,
      tools,
      host: {
        emit: (m) => {
          if (!current()) return;
          if (m.type === 'turn_end') {
            this.busy = false;
            this.touch();
          }
          this.send(m);
        },
        started: ({ sessionId, model, skills }) => {
          if (!current()) return;
          this.sessionId = sessionId;
          this.send({ type: 'status', status: { engine: engine.id, auth: authMode(), model, skills, apiTools: apiToolInfos() } });
        },
        exited: (error) => {
          if (!current()) return;
          this.running = null;
          if (this.busy) this.send({ type: 'turn_end', ok: false, error: error ?? "L'assistant s'est arrêté de façon inattendue." });
          else if (error) console.warn(`[agent] ${error}`);
          this.busy = false;
        },
      },
    });
    this.running = runner;
  }

  private stop() {
    const r = this.running;
    this.running = null;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    r?.close();
  }

  private touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => !this.busy && this.stop(), IDLE_CLOSE_MS);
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
    this.send({ type: 'status', status: { engine: engine.id, auth: authMode(), model, skills: skills.map((s) => s.name), apiTools: apiToolInfos() } });
  }
}

function sameIds(a: string[], b: ToolDef[]): boolean {
  return a.length === b.length && b.every((t) => a.includes(toolId(t)));
}

function apiToolInfos() {
  return allApiTools().map(({ id, api, title }) => ({ id, api, title }));
}
