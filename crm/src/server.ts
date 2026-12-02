import express, { type NextFunction, type Request, type Response } from 'express';
import { CUSTOMERS, QUOTES, USERS, type Quote, type User } from './data';
import { openapi } from './openapi';

/**
 * Backend CRM factice : il représente « le backend d'un écran » dans une vraie app.
 * Une API REST classique, sa spec OpenAPI, et une authentification par jeton : chaque
 * utilisateur ne voit que les clients de sa région. Il ne connaît rien de l'assistant.
 */

const PORT = Number(process.env.CRM_PORT) || 3002;
const app = express();
app.use(express.json());

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

app.get('/openapi.json', (_req, res) => res.json(openapi));

// Authentification : Authorization: Bearer <jeton>.
app.use((req: Request, res: Response, next: NextFunction) => {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  const user = token ? USERS[token] : undefined;
  if (!user) return res.status(401).json({ error: 'Jeton manquant ou invalide' });
  res.locals.user = user;
  next();
});

const userOf = (res: Response) => res.locals.user as User;
const visible = (u: User) => CUSTOMERS.filter((c) => c.region === u.region);
const customerName = (id: string) => CUSTOMERS.find((c) => c.id === id)?.name ?? id;

app.get('/customers', (req, res) => {
  const { search, country, partner } = req.query as Record<string, string | undefined>;
  const list = visible(userOf(res)).filter(
    (c) =>
      (!search || fold(c.name).includes(fold(search))) &&
      (!country || fold(c.country) === fold(country)) &&
      (partner === undefined || String(c.partner) === partner),
  );
  res.json(list.map(({ id, name, country, sector, employees, partner }) => ({ id, name, country, sector, employees, partner })));
});

app.get('/customers/:id', (req, res) => {
  const c = visible(userOf(res)).find((x) => x.id === req.params.id);
  // 404 aussi pour un client d'une autre région : on ne révèle pas son existence.
  if (!c) return res.status(404).json({ error: 'Client introuvable ou hors de votre périmètre' });
  const quotes = QUOTES.filter((q) => q.customerId === c.id).sort((a, b) => b.date.localeCompare(a.date));
  res.json({ ...c, quotes: quotes.slice(0, 5) });
});

app.delete('/customers/:id', (_req, res) => {
  res.status(403).json({ error: 'Réservé aux administrateurs' });
});

app.get('/quotes', (req, res) => {
  const { customerId, status } = req.query as Record<string, string | undefined>;
  const ids = new Set(visible(userOf(res)).map((c) => c.id));
  const list = QUOTES.filter((q) => ids.has(q.customerId) && (!customerId || q.customerId === customerId) && (!status || q.status === status))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((q) => ({ ...q, customerName: customerName(q.customerId) }));
  res.json(list);
});

app.post('/quotes', (req, res) => {
  const u = userOf(res);
  const { customerName: name, product, seats, totalTTC } = req.body ?? {};
  if (!name || !['Starter', 'Pro', 'Enterprise'].includes(product) || !(Number(seats) >= 1) || !totalTTC) {
    return res.status(400).json({ error: 'customerName, product, seats et totalTTC sont obligatoires' });
  }
  const customer = visible(u).find((c) => fold(c.name) === fold(String(name)));
  const quote: Quote = {
    id: `D-${String(150 + QUOTES.length).padStart(4, '0')}`,
    customerId: customer?.id ?? `prospect:${name}`,
    date: new Date().toISOString().slice(0, 10),
    product,
    seats: Number(seats),
    totalTTC: String(totalTTC),
    status: 'brouillon',
    author: u.name,
  };
  QUOTES.push(quote);
  res.status(201).json({ ...quote, customerName: customer?.name ?? name });
});

app.get('/pipeline', (_req, res) => {
  const u = userOf(res);
  const ids = new Set(visible(u).map((c) => c.id));
  const mine = QUOTES.filter((q) => ids.has(q.customerId));
  const byStatus = Object.fromEntries(
    (['brouillon', 'envoyé', 'accepté', 'refusé'] as const).map((s) => [s, mine.filter((q) => q.status === s).map((q) => ({ id: q.id, client: customerName(q.customerId), totalTTC: q.totalTTC }))]),
  );
  const decided = byStatus['accepté'].length + byStatus['refusé'].length;
  res.json({
    region: u.region,
    total: mine.length,
    parStatut: byStatus,
    tauxTransformation: decided ? `${Math.round((byStatus['accepté'].length / decided) * 100)} %` : null,
  });
});

app.listen(PORT, () => console.log(`CRM factice sur http://localhost:${PORT} (spec : /openapi.json)`));
