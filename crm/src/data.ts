/** Données fictives du CRM. Chaque commercial ne voit que les clients de sa région. */

export interface User {
  id: string;
  name: string;
  region: Region;
}

export type Region = 'Europe' | 'Amérique du Nord';

export interface Customer {
  id: string;
  name: string;
  country: string;
  region: Region;
  sector: string;
  employees: number;
  partner: boolean;
  contact: { name: string; email: string; role: string };
  notes: string;
}

export interface Quote {
  id: string;
  customerId: string;
  date: string;
  product: 'Starter' | 'Pro' | 'Enterprise';
  seats: number;
  totalTTC: string;
  status: 'brouillon' | 'envoyé' | 'accepté' | 'refusé';
  author: string;
}

/** Jetons de démo : en vrai, ils viendraient de votre fournisseur d'identité (OIDC, SSO…). */
export const USERS: Record<string, User> = {
  'demo-camille': { id: 'camille', name: 'Camille', region: 'Europe' },
  'demo-alex': { id: 'alex', name: 'Alex', region: 'Amérique du Nord' },
};

export const CUSTOMERS: Customer[] = [
  {
    id: 'c-globex',
    name: 'Globex',
    country: 'Suisse',
    region: 'Europe',
    sector: 'Industrie',
    employees: 240,
    partner: true,
    contact: { name: 'Léa Fontaine', email: 'lea.fontaine@globex.example', role: 'DSI' },
    notes: 'Partenaire depuis 2023. Exige le SSO. Préfère une facturation annuelle en CHF.',
  },
  {
    id: 'c-nordia',
    name: 'Nordia Logistique',
    country: 'France',
    region: 'Europe',
    sector: 'Transport',
    employees: 85,
    partner: false,
    contact: { name: 'Hugo Bernard', email: 'h.bernard@nordia.example', role: 'Directeur des opérations' },
    notes: 'Équipes de nuit : le support 24/7 est un critère important.',
  },
  {
    id: 'c-alpenwerk',
    name: 'Alpenwerk GmbH',
    country: 'Allemagne',
    region: 'Europe',
    sector: 'Énergie',
    employees: 520,
    partner: true,
    contact: { name: 'Jonas Weber', email: 'j.weber@alpenwerk.example', role: 'Achats IT' },
    notes: 'Grand compte. Négociation annuelle en janvier. Demande une formation pour les nouveaux arrivants.',
  },
  {
    id: 'c-lumen',
    name: 'Atelier Lumen',
    country: 'Belgique',
    region: 'Europe',
    sector: 'Design',
    employees: 14,
    partner: false,
    contact: { name: 'Inès Claes', email: 'ines@lumen.example', role: 'Gérante' },
    notes: 'Petite équipe, sensible au prix. A testé l\'offre Starter.',
  },
  {
    id: 'c-maple',
    name: 'Maple Grid Energy',
    country: 'Canada',
    region: 'Amérique du Nord',
    sector: 'Énergie',
    employees: 310,
    partner: false,
    contact: { name: 'Olivia Tremblay', email: 'o.tremblay@maplegrid.example', role: 'CTO' },
    notes: 'Intéressé par l\'API étendue pour connecter ses outils internes.',
  },
  {
    id: 'c-bluepeak',
    name: 'Bluepeak Robotics',
    country: 'États-Unis',
    region: 'Amérique du Nord',
    sector: 'Robotique',
    employees: 1200,
    partner: true,
    contact: { name: 'Ryan Cooper', email: 'r.cooper@bluepeak.example', role: 'VP Engineering' },
    notes: 'Plus gros compte de la région. Renouvellement en juin.',
  },
];

export const QUOTES: Quote[] = [
  { id: 'D-0101', customerId: 'c-globex', date: '2026-03-14', product: 'Pro', seats: 180, totalTTC: '58 612,32 CHF', status: 'accepté', author: 'Camille' },
  { id: 'D-0142', customerId: 'c-globex', date: '2026-10-02', product: 'Enterprise', seats: 240, totalTTC: '121 905,41 CHF', status: 'envoyé', author: 'Camille' },
  { id: 'D-0117', customerId: 'c-nordia', date: '2026-05-21', product: 'Pro', seats: 80, totalTTC: '30 067,20 €', status: 'refusé', author: 'Camille' },
  { id: 'D-0125', customerId: 'c-alpenwerk', date: '2026-01-19', product: 'Enterprise', seats: 500, totalTTC: '311 593,20 €', status: 'accepté', author: 'Camille' },
  { id: 'D-0133', customerId: 'c-lumen', date: '2026-08-30', product: 'Starter', seats: 12, totalTTC: '2 091,74 €', status: 'brouillon', author: 'Camille' },
  { id: 'D-0109', customerId: 'c-maple', date: '2026-04-08', product: 'Pro', seats: 300, totalTTC: '93 024,00 $', status: 'envoyé', author: 'Alex' },
  { id: 'D-0128', customerId: 'c-bluepeak', date: '2026-06-12', product: 'Enterprise', seats: 1100, totalTTC: '601 128,00 $', status: 'accepté', author: 'Alex' },
];
