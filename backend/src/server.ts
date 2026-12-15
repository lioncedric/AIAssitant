import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import express from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMessage, ServerMessage, Skill } from '@aiassistant/shared';
import { apiBaseUrl, loadApis } from './apiGateway';
import { authMode, CONFIG, ROOT_DIR } from './config';
import { mountMcp } from './engines';
import { modelsInfo } from './models';
import { ChatSession } from './session';
import { deleteSkill, listSkills, saveSkill } from './skills';

const app = express();
app.use(express.json({ limit: '1mb' }));

// Outils du bot servis en MCP HTTP au moteur Copilot (protégés par un secret par conversation).
mountMcp(app);

/* --------------------------------- Skills --------------------------------- */

app.get('/api/skills', async (_req, res) => {
  res.json(await listSkills());
});

app.put('/api/skills/:name', async (req, res) => {
  try {
    const skill = await saveSkill(req.body as Skill, req.params.name === '_new' ? undefined : req.params.name);
    res.json(skill);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.delete('/api/skills/:name', async (req, res) => {
  try {
    await deleteSkill(req.params.name);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.get('/api/models', async (req, res) => {
  res.json(await modelsInfo(req.query.refresh === '1'));
});

/**
 * Proxy vers les backends métier pour le frontend : /crm/quotes → <CRM>/quotes. Les écrans
 * appellent ainsi leur API avec la session de l'utilisateur (en-tête Authorization transmis).
 */
app.use('/:api(crm)', async (req, res) => {
  const base = apiBaseUrl(req.params.api);
  if (!base) return res.status(404).json({ error: 'API inconnue' });
  try {
    const r = await fetch(`${base}${req.url}`, {
      method: req.method,
      headers: {
        ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
        'Content-Type': 'application/json',
      },
      ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: JSON.stringify(req.body ?? {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    res.status(r.status).type(r.headers.get('content-type') ?? 'application/json').send(await r.text());
  } catch (e) {
    res.status(502).json({ error: `API ${req.params.api} injoignable : ${(e as Error).message}` });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, engine: CONFIG.engine, auth: authMode(), model: CONFIG.model });
});

// En production (npm run build puis npm start), le backend sert aussi le frontend compilé.
const dist = resolve(ROOT_DIR, 'frontend/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}

/* -------------------------------- WebSocket -------------------------------- */

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws: WebSocket) => {
  const send = (m: ServerMessage) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };
  const session = new ChatSession(send);
  ws.on('message', (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    try {
      session.handle(msg);
    } catch (e) {
      send({ type: 'error', message: (e as Error).message });
    }
  });
  ws.on('close', () => session.dispose());
});

await listSkills();
await loadApis();
server.listen(CONFIG.port, () => {
  const auth = {
    oauth_token: "token d'abonnement (CLAUDE_CODE_OAUTH_TOKEN)",
    api_key: 'clé API (ANTHROPIC_API_KEY)',
    local_login: 'connexion locale de Claude Code',
    github_token: 'jeton GitHub (COPILOT_GITHUB_TOKEN / GITHUB_TOKEN)',
    copilot_login: 'connexion locale de la CLI Copilot (copilot login)',
  }[authMode()];
  const name = CONFIG.engine === 'copilot' ? 'GitHub Copilot CLI' : 'Claude Agent SDK';
  console.log(`AIAssistant API sur http://localhost:${CONFIG.port} — moteur : ${name} — identifiants : ${auth}`);
});
