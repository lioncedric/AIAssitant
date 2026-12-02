import { ActionButton, CheckboxField, MultiSelectField, NumberField, SelectField, TextField } from '../ai/fields';
import { useAiScreen, useAiWidget, usePersistentState } from '../ai/react';
import { apiFetch, useUser } from '../user';

const PRODUCTS: Record<string, number> = { Starter: 12, Pro: 29, Enterprise: 59 };
const COUNTRIES: Record<string, number> = { France: 0.2, Belgique: 0.21, Allemagne: 0.19, Suisse: 0.081, Canada: 0.05, 'États-Unis': 0 };
const CURRENCIES: Record<string, { rate: number; symbol: string }> = { EUR: { rate: 1, symbol: '€' }, USD: { rate: 1.08, symbol: '$' }, CHF: { rate: 0.95, symbol: 'CHF' } };
const OPTIONS = ['Support 24/7', 'SSO', 'API étendue', 'Formation'];
const CODES: Record<string, { rate: number; only?: string }> = { DEMO10: { rate: 0.1 }, PARTENAIRE25: { rate: 0.25, only: 'Enterprise' } };

interface Form {
  client: string;
  country: string;
  currency: string;
  product: string;
  seats: number;
  annual: boolean;
  options: string[];
  code: string;
  notes: string;
}

const INITIAL: Form = { client: '', country: 'France', currency: 'EUR', product: 'Pro', seats: 10, annual: false, options: [], code: '', notes: '' };

interface Quote {
  num: string;
  client: string;
  product: string;
  seats: number;
  totalTTC: string;
}

function compute(f: Form) {
  const unit = PRODUCTS[f.product];
  let perSeat = unit + (f.options.includes('Support 24/7') ? 4 : 0) + (f.options.includes('SSO') ? 3 : 0);
  const volume = f.seats >= 200 ? 0.2 : f.seats >= 50 ? 0.1 : 0;
  perSeat *= 1 - volume;
  let monthly = perSeat * f.seats + (f.options.includes('API étendue') ? 150 : 0);
  if (f.annual) monthly *= 0.85;
  const code = CODES[f.code.trim().toUpperCase()];
  const codeOk = !!code && (!code.only || code.only === f.product);
  const codeRate = codeOk ? code!.rate : 0;
  const yearHT = monthly * 12 * (1 - codeRate) + (f.options.includes('Formation') ? 900 : 0);
  const vat = yearHT * COUNTRIES[f.country];
  const c = CURRENCIES[f.currency];
  const money = (eur: number) => `${(eur * c.rate).toLocaleString('fr-FR', { maximumFractionDigits: 2, minimumFractionDigits: 2 })} ${c.symbol}`;
  return {
    monthlyHT: money(monthly * (1 - codeRate)),
    yearHT: money(yearHT),
    vat: `${money(vat)} (${(COUNTRIES[f.country] * 100).toLocaleString('fr-FR')} %)`,
    yearTTC: money(yearHT + vat),
    discounts: [volume ? `volume -${volume * 100} %` : null, f.annual ? 'annuel -15 %' : null, codeOk ? `code ${f.code.toUpperCase()} -${codeRate * 100} %` : null].filter(Boolean) as string[],
    codeStatus: !f.code.trim() ? null : codeOk ? 'valide' : code ? `réservé à l'offre ${code.only}` : 'inconnu',
  };
}

export function PricingScreen() {
  const [f, setF] = usePersistentState<Form>('pricing.form', INITIAL);
  const [quotes, setQuotes] = usePersistentState<Quote[]>('pricing.quotes', []);
  const user = useUser();
  const set = <K extends keyof Form>(k: K) => (v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const r = compute(f);

  useAiScreen({
    id: 'pricing',
    title: 'Simulateur de devis',
    description: "Calcule le prix d'un abonnement logiciel et génère des devis.",
    guide: [
      'Prix mensuel par poste : Starter 12 €, Pro 29 €, Enterprise 59 €.',
      'Options : Support 24/7 +4 €/poste/mois, SSO +3 €/poste/mois, API étendue +150 €/mois, Formation 900 € une fois (non remisable).',
      'Remise volume sur le prix par poste : -10 % dès 50 postes, -20 % dès 200 postes.',
      'Facturation annuelle : -15 % sur le récurrent.',
      'Codes promo : DEMO10 (-10 %), PARTENAIRE25 (-25 %, offre Enterprise uniquement).',
      'TVA selon le pays du client. Montants convertis dans la devise choisie (taux fixes : 1 € = 1,08 $ = 0,95 CHF).',
      'Le récapitulatif se met à jour en direct. « Générer le devis » exige un nom de client : il enregistre le devis dans le CRM (statut brouillon) et l\'ajoute à la liste.',
      'Les informations des clients existants (pays, effectif, partenaire, préférences) sont dans le CRM, pas sur cet écran.',
    ].join('\n'),
    suggestions: ['Prépare un devis pour Globex à partir de sa fiche CRM', 'Quels devis sont en attente de réponse ?', 'Fais-moi un devis Pro pour 60 postes en Suisse, en CHF', 'Comment est calculé le total ?'],
  });

  useAiWidget({
    id: 'summary',
    type: 'display',
    label: 'Récapitulatif (calculé)',
    description: 'Totaux calculés automatiquement à partir du formulaire, sur la première année.',
    value: r,
  });

  useAiWidget({
    id: 'quotes',
    type: 'table',
    label: 'Devis générés',
    value: quotes,
  });

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Simulateur de devis</h1>
        <p>Configurez l'offre : le prix se calcule en direct.</p>
      </div>
      <div className="grid-2">
        <section className="card">
          <h2>Client</h2>
          <TextField id="client" label="Nom du client" value={f.client} onChange={set('client')} placeholder="ACME SAS" />
          <div className="row">
            <SelectField id="country" label="Pays" value={f.country} onChange={set('country')} options={Object.keys(COUNTRIES)} description="Détermine la TVA" />
            <SelectField id="currency" label="Devise" value={f.currency} onChange={set('currency')} options={Object.keys(CURRENCIES)} />
          </div>
          <h2>Offre</h2>
          <div className="row">
            <SelectField id="product" label="Produit" value={f.product} onChange={set('product')} options={Object.keys(PRODUCTS)} />
            <NumberField id="seats" label="Nombre de postes" value={f.seats} onChange={set('seats')} min={1} max={1000} unit="postes" />
          </div>
          <CheckboxField id="annual" label="Facturation annuelle (-15 %)" value={f.annual} onChange={set('annual')} />
          <MultiSelectField id="options" label="Options" value={f.options} onChange={set('options')} options={OPTIONS} />
          <TextField id="code" label="Code promo" value={f.code} onChange={(v) => set('code')(v.toUpperCase())} placeholder="DEMO10" description={r.codeStatus ? `Code ${r.codeStatus}` : undefined} />
          <TextField id="notes" label="Notes internes" value={f.notes} onChange={set('notes')} multiline />
        </section>

        <section className="card summary" data-ai-id="summary">
          <h2>Récapitulatif — 1ʳᵉ année</h2>
          <dl>
            <dt>Mensuel HT</dt>
            <dd>{r.monthlyHT}</dd>
            <dt>Total annuel HT</dt>
            <dd>{r.yearHT}</dd>
            <dt>TVA</dt>
            <dd>{r.vat}</dd>
            <dt className="big">Total TTC</dt>
            <dd className="big">{r.yearTTC}</dd>
          </dl>
          {r.discounts.length > 0 && (
            <div className="badges">
              {r.discounts.map((d) => (
                <span key={d} className="badge">
                  {d}
                </span>
              ))}
            </div>
          )}
          <div className="btn-row">
            <ActionButton
              id="generate_quote"
              label="Générer le devis"
              icon="📄"
              variant="primary"
              description="Enregistre le devis actuel dans le CRM (statut brouillon). Nécessite un nom de client."
              run={async () => {
                if (!f.client.trim()) throw new Error('Renseignez le nom du client avant de générer le devis.');
                // Écriture métier : c'est l'écran qui appelle son backend, avec la session de l'utilisateur.
                const saved = await apiFetch<{ id: string; customerName: string; status: string }>(user, '/crm/quotes', {
                  method: 'POST',
                  body: JSON.stringify({ customerName: f.client.trim(), product: f.product, seats: f.seats, totalTTC: r.yearTTC }),
                });
                const q = { num: saved.id, client: saved.customerName, product: f.product, seats: f.seats, totalTTC: r.yearTTC };
                setQuotes((l) => [q, ...l]);
                return { ...q, statut: saved.status, enregistre: 'CRM' };
              }}
            />
            <ActionButton id="reset_form" label="Réinitialiser" variant="ghost" confirm description="Remet tout le formulaire à ses valeurs par défaut." run={() => setF(INITIAL)} />
          </div>

          <h2 style={{ marginTop: 24 }}>Devis générés</h2>
          <div data-ai-id="quotes">
            {quotes.length === 0 ? (
              <p className="muted">Aucun devis pour l'instant.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>N°</th>
                    <th>Client</th>
                    <th>Offre</th>
                    <th>Total TTC</th>
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q) => (
                    <tr key={q.num}>
                      <td>{q.num}</td>
                      <td>{q.client}</td>
                      <td>
                        {q.product} × {q.seats}
                      </td>
                      <td>{q.totalTTC}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
