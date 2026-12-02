import { createContext, useContext } from 'react';

/**
 * Utilisateur connecté (démo). En vrai, le jeton viendrait de votre fournisseur d'identité.
 * Il sert aux écrans pour appeler leur backend et à la passerelle API du bot, qui agit donc
 * avec les mêmes droits que l'utilisateur.
 */
export interface DemoUser {
  id: string;
  name: string;
  region: string;
  token: string;
}

export const DEMO_USERS: DemoUser[] = [
  { id: 'camille', name: 'Camille', region: 'Europe', token: 'demo-camille' },
  { id: 'alex', name: 'Alex', region: 'Amérique du Nord', token: 'demo-alex' },
];

export const UserContext = createContext<DemoUser>(DEMO_USERS[0]);

export const useUser = () => useContext(UserContext);

/** fetch vers un backend métier (via le proxy /crm…) avec le jeton de l'utilisateur. */
export async function apiFetch<T>(user: DemoUser, url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}`, ...init?.headers },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `Erreur HTTP ${r.status}`);
  return data as T;
}
