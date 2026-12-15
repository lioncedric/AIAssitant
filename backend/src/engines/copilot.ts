import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { EFFORTS, type AiModel, type Effort } from '@aiassistant/shared';
import { AGENT_DIR, CONFIG, copilotEnv } from '../config';
import { systemPrompt } from '../prompt';
import { skillNames, skillsVersion, skillTools } from '../skills';
import { toolId, toolOutputText, type ToolDef } from '../tools';
import { registerMcpEndpoint, type McpEndpoint } from './mcpHttp';
import type { Engine, Runner, RunnerOptions } from './types';

/**
 * Moteur GitHub Copilot : la CLI Copilot pilotée par son serveur ACP (`copilot --acp`, Agent
 * Client Protocol, JSON-RPC 2.0 sur stdio), comme dans deep-thought et ai-fleet-manager.
 *
 *   initialize → session/new (ou session/load pour reprendre) avec nos serveurs MCP HTTP
 *   → session/prompt, réponse streamée par des notifications session/update → session/cancel.
 *
 * Mêmes garde-fous que le moteur Claude : outils intégrés de Copilot refusés (shell, fichiers,
 * web, mémoire), seuls nos serveurs MCP sont autorisés, et toute autre demande de permission est
 * rejetée. Les skills passent par l'outil load_skill (skills.ts).
 */
export const copilotEngine: Engine = {
  id: 'copilot',
  listModels,
  start: (o) => new CopilotRunner(o),
};

type Json = Record<string, any>;

/** Pair JSON-RPC 2.0 minimal sur stdio (une ligne JSON par message). */
class JsonRpc {
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private buf = '';
  onNotification: (method: string, params: Json) => void = () => {};
  onRequest: (method: string, params: Json) => Promise<unknown> = async (method) => {
    throw new Error(`Méthode client non prise en charge : ${method}`);
  };

  constructor(private proc: ChildProcess) {
    proc.stdout!.on('data', (d: Buffer) => {
      this.buf += d.toString();
      let nl: number;
      while ((nl = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, nl).trim();
        this.buf = this.buf.slice(nl + 1);
        if (line) this.dispatch(line);
      }
    });
    proc.on('exit', () => {
      for (const p of this.pending.values()) p.reject(new Error('La CLI Copilot s’est arrêtée.'));
      this.pending.clear();
    });
  }

  private dispatch(line: string) {
    let msg: Json;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.method === undefined && msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message ?? 'Erreur ACP'));
      else p.resolve(msg.result);
    } else if (msg.method && msg.id !== undefined) {
      this.onRequest(msg.method, msg.params ?? {}).then(
        (result) => this.write({ jsonrpc: '2.0', id: msg.id, result }),
        (e) => this.write({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: String(e?.message ?? e) } }),
      );
    } else if (msg.method) this.onNotification(msg.method, msg.params ?? {});
  }

  private write(m: Json) {
    if (this.proc.stdin?.writable) this.proc.stdin.write(JSON.stringify(m) + '\n');
  }

  request<T = any>(method: string, params: Json, timeoutMs = 0): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.write({ jsonrpc: '2.0', id, method, params });
      if (timeoutMs)
        setTimeout(() => {
          if (!this.pending.delete(id)) return;
          reject(new Error(`Copilot n'a pas répondu à ${method} à temps.`));
        }, timeoutMs).unref();
    });
  }

  notify(method: string, params: Json) {
    this.write({ jsonrpc: '2.0', method, params });
  }
}

/** Démarre la CLI en mode ACP, sans ses outils intégrés ni la configuration de l'utilisateur. */
function spawnCli(extra: string[] = []): ChildProcess {
  const args = [
    '--acp',
    '--no-auto-update',
    '--disable-builtin-mcps',
    '--no-custom-instructions',
    '--disable-client-telemetry',
    // Refusés quoi qu'il arrive (un refus l'emporte sur toute autorisation).
    '--deny-tool', 'shell', 'write', 'read', 'url', 'memory',
    ...extra,
  ];
  return spawn(CONFIG.copilot.cli, args, { cwd: AGENT_DIR, env: copilotEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
}

async function handshake(rpc: JsonRpc): Promise<void> {
  await rpc.request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, 30_000);
}

class CopilotRunner implements Runner {
  readonly model: string | null;
  readonly effort: Effort | null;
  readonly skillsVersion = skillsVersion();
  readonly toolIds: string[];
  private proc: ChildProcess;
  private rpc: JsonRpc;
  private endpoint: McpEndpoint;
  private sessionId: string | null = null;
  private ready: Promise<boolean>;
  private closed = false;
  /** Nouvelle session : les consignes partent avec le premier message (ACP n'a pas de prompt système). */
  private fresh = true;
  /** Tour en cours : bloc streamé ouvert (un nouveau bloc commence après un appel d'outil). */
  private turn: { open: 'text' | 'thinking' | null } | null = null;
  private stderr = '';

  constructor(private o: RunnerOptions) {
    this.model = o.model;
    this.effort = o.effort;
    this.toolIds = o.tools.map(toolId);
    const tools = [...o.tools, ...skillTools()];
    this.endpoint = registerMcpEndpoint(tools.map((t) => this.instrument(t)));

    // Le modèle ne voit que nos outils (Copilot les nomme <serveur>-<outil>) : ses outils intégrés
    // (bash, view…) sont masqués, en plus d'être refusés par --deny-tool.
    const extra = ['--available-tools', ...tools.map((t) => `${t.server}-${t.name}`)];
    for (const s of this.endpoint.servers) extra.push('--allow-tool', s);
    if (o.model) extra.push('--model', o.model);
    if (o.effort) extra.push('--reasoning-effort', o.effort);
    if (CONFIG.copilot.maxCredits) extra.push('--max-ai-credits', String(CONFIG.copilot.maxCredits));
    this.proc = spawnCli(extra);
    this.proc.stderr!.on('data', (d: Buffer) => (this.stderr = (this.stderr + d.toString()).slice(-4000)));
    this.proc.on('error', (e) => this.fail(`CLI Copilot introuvable (${CONFIG.copilot.cli}) : ${e.message}`));
    this.proc.on('exit', (code) => this.fail(`La CLI Copilot s'est arrêtée (code ${code}).${this.stderrTail()}`));
    this.rpc = new JsonRpc(this.proc);
    this.rpc.onNotification = (method, params) => this.onUpdate(method, params);
    this.rpc.onRequest = (method, params) => this.onClientRequest(method, params);
    this.ready = this.open();
  }

  private async open(): Promise<boolean> {
    try {
      await handshake(this.rpc);
      const mcpServers = this.endpoint.acpServers();
      let current: string | null = null;
      if (this.o.resume) {
        try {
          // La reprise rejoue l'historique en session/update : ignoré, aucun tour n'est en cours.
          const r = await this.rpc.request('session/load', { sessionId: this.o.resume, cwd: AGENT_DIR, mcpServers }, 60_000);
          this.sessionId = this.o.resume;
          this.fresh = false;
          current = r?.models?.currentModelId ?? null;
        } catch (e) {
          console.warn(`[copilot] reprise de la session ${this.o.resume} impossible (${(e as Error).message}), nouvelle session`);
        }
      }
      if (!this.sessionId) {
        const s = await this.rpc.request('session/new', { cwd: AGENT_DIR, mcpServers }, 60_000);
        this.sessionId = s.sessionId as string;
        current = s?.models?.currentModelId ?? null;
      }
      const model = this.o.model ?? current;
      console.log(`[copilot] session ${this.sessionId} · modèle ${model ?? 'défaut'} · serveurs MCP : ${this.endpoint.servers.join(', ')}`);
      this.o.host.started({ sessionId: this.sessionId!, model, skills: skillNames() });
      return true;
    } catch (e) {
      this.fail(`Copilot n'a pas pu ouvrir la session : ${(e as Error).message}${this.stderrTail()}`);
      return false;
    }
  }

  send(text: string) {
    void this.ready.then(async (ok) => {
      if (!ok || this.closed) return;
      const prompt = this.fresh ? `${systemPrompt('copilot')}\n\n---\n\n${text}` : text;
      this.fresh = false;
      this.turn = { open: null };
      const t0 = Date.now();
      try {
        const r = await this.rpc.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text: prompt }] });
        const stop: string = r?.stopReason ?? 'end_turn';
        const error =
          stop === 'cancelled' ? 'Interrompu.'
          : stop === 'refusal' ? 'Le modèle a refusé de répondre.'
          : stop === 'max_tokens' || stop === 'max_turn_requests' ? 'Limite de la réponse atteinte.'
          : undefined;
        this.o.host.emit({ type: 'turn_end', ok: !error, error, durationMs: Date.now() - t0 });
      } catch (e) {
        if (this.closed) return;
        const msg = (e as Error).message;
        this.o.host.emit({ type: 'turn_end', ok: false, error: /credit|budget|limit/i.test(msg) ? `Plafond de crédits IA atteint : ${msg}` : msg });
      } finally {
        this.turn = null;
      }
    });
  }

  interrupt() {
    if (this.sessionId) this.rpc.notify('session/cancel', { sessionId: this.sessionId });
  }

  /** Les serveurs MCP d'une session ACP sont fixés à l'ouverture : on relance (session/load). */
  async setTools(): Promise<boolean> {
    return false;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.endpoint.close();
    this.proc.kill();
  }

  private fail(error: string) {
    if (this.closed) return;
    this.close();
    this.o.host.exited(error);
  }

  private stderrTail(): string {
    const t = this.stderr.trim();
    return t ? `\n${t.slice(-800)}` : '';
  }

  /** Appels d'outils vus par le panel de chat : émis par nos serveurs MCP, avec les noms mcp__<serveur>__<outil>. */
  private instrument(t: ToolDef): ToolDef {
    return {
      ...t,
      run: async (args) => {
        const id = `copilot_${randomUUID()}`;
        const name = toolId(t);
        if (this.turn) this.turn.open = null;
        this.o.host.emit({ type: 'tool_start', id, name });
        this.o.host.emit({ type: 'tool_input', id, name, input: args });
        const r = await t.run(args);
        this.o.host.emit({ type: 'tool_end', id, ok: !r.isError, output: toolOutputText(r.content) });
        return r;
      },
    };
  }

  private onUpdate(method: string, params: Json) {
    if (method !== 'session/update' || !this.turn || params.sessionId !== this.sessionId) return;
    const u = params.update ?? {};
    const emit = this.o.host.emit;
    if ((u.sessionUpdate === 'agent_message_chunk' || u.sessionUpdate === 'agent_thought_chunk') && u.content?.type === 'text') {
      // Avis de la CLI elle-même (« Info: Disabled tools: … »), sans messageId : pour le journal, pas pour le chat.
      if (!u.messageId && /^(Info|Warning|Error):/.test(u.content.text)) return void console.log(`[copilot] ${u.content.text}`);
      const kind = u.sessionUpdate === 'agent_message_chunk' ? 'text' : 'thinking';
      if (this.turn.open !== kind) emit({ type: kind === 'text' ? 'text_start' : 'thinking_start' });
      this.turn.open = kind;
      emit(kind === 'text' ? { type: 'text_delta', text: u.content.text } : { type: 'thinking_delta', text: u.content.text });
    } else if (u.sessionUpdate === 'tool_call') {
      this.turn.open = null;
    }
  }

  /** Demandes de la CLI : seule la permission est prise en charge, et refusée hors de nos outils. */
  private async onClientRequest(method: string, params: Json): Promise<unknown> {
    if (method !== 'session/request_permission') throw new Error(`Méthode client non prise en charge : ${method}`);
    const call = params.toolCall ?? {};
    const options: Json[] = params.options ?? [];
    // Nos outils sont déjà autorisés par --allow-tool ; une demande pour l'un d'eux reste acceptée.
    const label = `${call.title ?? ''} ${call.kind ?? ''}`;
    const ours = this.endpoint.servers.some((s) => new RegExp(`\\b${s}\\b`).test(label));
    const pick = ours
      ? (options.find((x) => x.kind === 'allow_once') ?? options.find((x) => /allow/.test(x.kind)))
      : (options.find((x) => x.kind === 'reject_once') ?? options.find((x) => /reject/.test(x.kind)));
    console.log(`[copilot] permission ${ours ? 'accordée' : 'refusée'} : ${label.trim() || JSON.stringify(call).slice(0, 200)}`);
    return pick ? { outcome: { outcome: 'selected', optionId: pick.optionId } } : { outcome: { outcome: 'cancelled' } };
  }
}

/* ------------------------------ Modèles ------------------------------ */

/**
 * Ouvre une session ACP sans envoyer de message pour lire les modèles du compte, puis
 * sélectionne chaque modèle une fois pour lire ses niveaux de réflexion. Aucun crédit consommé.
 */
async function listModels(): Promise<AiModel[]> {
  const proc = spawnCli();
  const rpc = new JsonRpc(proc);
  let stderr = '';
  proc.stderr!.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
  const spawnError = new Promise<never>((_, reject) => proc.on('error', (e) => reject(new Error(`CLI Copilot introuvable (${CONFIG.copilot.cli}) : ${e.message}`))));
  try {
    const s = await Promise.race([
      handshake(rpc).then(() => rpc.request('session/new', { cwd: AGENT_DIR, mcpServers: [] }, 60_000)),
      spawnError,
    ]);
    const seen = new Set<string>();
    const models: AiModel[] = [];
    for (const m of (s?.models?.availableModels ?? []) as Json[]) {
      if (!m.modelId || seen.has(m.modelId)) continue;
      seen.add(m.modelId);
      const usage = m._meta?.copilotUsage ? `crédits : ${m._meta.copilotUsage}` : '';
      const description = [m.description, usage].filter(Boolean).join(' · ');
      let efforts: Effort[] = [];
      try {
        const r = await rpc.request('session/set_config_option', { sessionId: s.sessionId, configId: 'model', value: m.modelId }, 15_000);
        const opt = ((r?.configOptions ?? []) as Json[]).find((c) => c.category === 'thought_level' || c.id === 'reasoning_effort');
        const values: string[] = (opt?.options ?? []).map((x: Json) => x.value);
        efforts = EFFORTS.filter((e) => values.includes(e));
      } catch {
        // CLI plus ancienne : pas de liste d'efforts par modèle
      }
      models.push({ value: m.modelId, label: m.name || m.modelId, ...(description ? { description } : {}), efforts, adaptiveThinking: false });
    }
    return models;
  } catch (e) {
    const tail = stderr.trim() ? ` — ${stderr.trim().slice(-300)}` : '';
    throw new Error(`${(e as Error).message}${tail}`);
  } finally {
    proc.kill();
  }
}
