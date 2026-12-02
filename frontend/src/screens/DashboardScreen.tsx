import { useRef } from 'react';
import { ActionButton, CheckboxField, SelectField } from '../ai/fields';
import { useAiScreen, useAiWidget, usePersistentState } from '../ai/react';

const REGIONS = ['Toutes', 'Europe', 'Amérique du Nord', 'Asie'];
const PERIODS: Record<string, { points: number; unit: string }> = { '7 jours': { points: 7, unit: 'j' }, '30 jours': { points: 30, unit: 'j' }, '12 mois': { points: 12, unit: 'mois' } };
const METRICS: Record<string, { base: number; fmt: (n: number) => string }> = {
  "Chiffre d'affaires": { base: 4200, fmt: (n) => `${Math.round(n).toLocaleString('fr-FR')} €` },
  Commandes: { base: 60, fmt: (n) => Math.round(n).toLocaleString('fr-FR') },
  'Panier moyen': { base: 70, fmt: (n) => `${n.toFixed(2).replace('.', ',')} €` },
};
const PRODUCTS = ['Casque audio', 'Clavier mécanique', 'Écran 27"', 'Souris sans fil', 'Webcam HD', 'Station d\'accueil', 'Micro USB', 'Lampe de bureau'];
const REGION_FACTOR: Record<string, number> = { Toutes: 1, Europe: 0.45, 'Amérique du Nord': 0.35, Asie: 0.2 };

/** Générateur pseudo-aléatoire déterministe : mêmes filtres → mêmes données. */
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function series(region: string, period: string, metric: string, shift = 0) {
  const r = rng(`${region}|${period}|${metric}|${shift}`);
  const { points } = PERIODS[period];
  const scale = (period === '12 mois' ? 30 : 1) * (metric === 'Panier moyen' ? 1 / (period === '12 mois' ? 30 : 1) : REGION_FACTOR[region]);
  let v = METRICS[metric].base * scale * (shift ? 0.85 : 1);
  return Array.from({ length: points }, () => (v = Math.max(1, v * (0.9 + r() * 0.22))));
}

const CW = 640;
const CH = 260;
const PAD = { l: 56, r: 12, t: 12, b: 28 };

export function DashboardScreen() {
  const [region, setRegion] = usePersistentState('dash.region', 'Toutes');
  const [period, setPeriod] = usePersistentState('dash.period', '30 jours');
  const [metric, setMetric] = usePersistentState('dash.metric', "Chiffre d'affaires");
  const [chartType, setChartType] = usePersistentState('dash.chart', 'Barres');
  const [compare, setCompare] = usePersistentState('dash.compare', false);
  const svgRef = useRef<SVGSVGElement>(null);

  const data = series(region, period, metric);
  const prev = series(region, period, metric, 1);
  const fmt = METRICS[metric].fmt;
  const total = metric === 'Panier moyen' ? data.reduce((a, b) => a + b, 0) / data.length : data.reduce((a, b) => a + b, 0);
  const prevTotal = metric === 'Panier moyen' ? prev.reduce((a, b) => a + b, 0) / prev.length : prev.reduce((a, b) => a + b, 0);
  const variation = ((total - prevTotal) / prevTotal) * 100;
  const unit = PERIODS[period].unit;

  const r = rng(`${region}|${period}|products`);
  const top = PRODUCTS.map((p) => ({ produit: p, ventes: Math.round(r() * 900 * REGION_FACTOR[region] * (period === '12 mois' ? 12 : period === '30 jours' ? 1 : 0.25)) + 5 }))
    .sort((a, b) => b.ventes - a.ventes)
    .slice(0, 5);

  useAiScreen({
    id: 'dashboard',
    title: 'Tableau de bord ventes',
    description: 'Suivi des ventes par région et par période, avec graphique et top produits.',
    guide: [
      'Les filtres Région, Période et Indicateur recalculent les indicateurs, le graphique et le top produits.',
      '« Comparer à la période précédente » ajoute la série précédente en pointillés sur le graphique.',
      'La variation compare le total de la période au total de la période précédente.',
      'Panier moyen = moyenne sur la période (pas de somme).',
      '« Exporter en CSV » télécharge les données du graphique.',
      'Les données sont fictives (générées) mais stables pour un même jeu de filtres.',
    ].join('\n'),
    suggestions: ['Montre-moi les commandes en Asie sur 12 mois', 'Quel est le meilleur produit en Europe ?', 'Comment comparer avec la période précédente ?', 'Décris la tendance du graphique'],
  });

  useAiWidget({
    id: 'kpis',
    type: 'display',
    label: 'Indicateurs clés',
    value: { total: fmt(total), periode_precedente: fmt(prevTotal), variation: `${variation >= 0 ? '+' : ''}${variation.toFixed(1)} %` },
  });
  useAiWidget({
    id: 'chart',
    type: 'chart',
    label: 'Graphique',
    description: `${metric} par ${unit === 'j' ? 'jour' : 'mois'}, du plus ancien au plus récent.`,
    value: { type: chartType, valeurs: data.map((v) => Math.round(v * 100) / 100), ...(compare ? { precedente: prev.map((v) => Math.round(v * 100) / 100) } : {}) },
    capture: () => svgToPng(svgRef.current!),
  });
  useAiWidget({ id: 'top_products', type: 'table', label: 'Top 5 produits (unités vendues)', value: top });

  const max = Math.max(...data, ...(compare ? prev : [])) * 1.1;
  const x = (i: number) => PAD.l + ((CW - PAD.l - PAD.r) * (i + 0.5)) / data.length;
  const y = (v: number) => PAD.t + (CH - PAD.t - PAD.b) * (1 - v / max);
  const bw = ((CW - PAD.l - PAD.r) / data.length) * 0.7;
  const line = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Tableau de bord ventes</h1>
        <p>Données fictives, pour la démo.</p>
      </div>
      <section className="card filters">
        <SelectField id="region" label="Région" value={region} onChange={setRegion} options={REGIONS} />
        <SelectField id="period" label="Période" value={period} onChange={setPeriod} options={Object.keys(PERIODS)} />
        <SelectField id="metric" label="Indicateur" value={metric} onChange={setMetric} options={Object.keys(METRICS)} />
        <SelectField id="chart_type" label="Type de graphique" value={chartType} onChange={setChartType} options={['Barres', 'Ligne']} />
        <CheckboxField id="compare" label="Comparer à la période précédente" value={compare} onChange={setCompare} />
      </section>

      <div className="kpis" data-ai-id="kpis">
        <div className="kpi">
          <span>{metric === 'Panier moyen' ? 'Moyenne' : 'Total'}</span>
          <strong>{fmt(total)}</strong>
        </div>
        <div className="kpi">
          <span>Période précédente</span>
          <strong>{fmt(prevTotal)}</strong>
        </div>
        <div className={`kpi ${variation >= 0 ? 'up' : 'down'}`}>
          <span>Variation</span>
          <strong>
            {variation >= 0 ? '▲' : '▼'} {Math.abs(variation).toFixed(1)} %
          </strong>
        </div>
      </div>

      <div className="grid-2 wide-left">
        <section className="card" data-ai-id="chart">
          <h2>
            {metric} — {region}
          </h2>
          <svg ref={svgRef} viewBox={`0 0 ${CW} ${CH}`} className="chart-svg" xmlns="http://www.w3.org/2000/svg">
            <rect x="0" y="0" width={CW} height={CH} fill="#ffffff" />
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={CW - PAD.r} y1={y(t)} y2={y(t)} stroke="#e5e7eb" />
                <text x={PAD.l - 6} y={y(t) + 4} fontSize="10" textAnchor="end" fill="#6b7280" fontFamily="sans-serif">
                  {t >= 1000 ? `${Math.round(t / 1000)}k` : Math.round(t)}
                </text>
              </g>
            ))}
            {chartType === 'Barres' ? (
              data.map((v, i) => <rect key={i} x={x(i) - bw / 2} y={y(v)} width={bw} height={CH - PAD.b - y(v)} fill="#4f46e5" rx="2" />)
            ) : (
              <path d={line(data)} fill="none" stroke="#4f46e5" strokeWidth="2.5" />
            )}
            {compare && <path d={line(prev)} fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="5 4" />}
            {data.map((_, i) =>
              data.length <= 12 || i % 5 === 0 ? (
                <text key={i} x={x(i)} y={CH - 10} fontSize="10" textAnchor="middle" fill="#6b7280" fontFamily="sans-serif">
                  {unit === 'mois' ? ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'][i] : `J${i + 1}`}
                </text>
              ) : null,
            )}
          </svg>
          {compare && (
            <div className="legend">
              <span className="sw" style={{ background: '#4f46e5' }} /> Période actuelle <span className="sw dashed" /> Période précédente
            </div>
          )}
        </section>
        <section className="card" data-ai-id="top_products">
          <h2>Top 5 produits</h2>
          <table className="table">
            <tbody>
              {top.map((t, i) => (
                <tr key={t.produit}>
                  <td className="muted">{i + 1}</td>
                  <td>{t.produit}</td>
                  <td className="num">{t.ventes.toLocaleString('fr-FR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="btn-row">
            <ActionButton
              id="export_csv"
              label="Exporter en CSV"
              icon="⬇"
              variant="ghost"
              description="Télécharge les valeurs du graphique au format CSV."
              run={() => {
                const rows = [['index', metric, ...(compare ? ['précédente'] : [])], ...data.map((v, i) => [i + 1, v.toFixed(2), ...(compare ? [prev[i].toFixed(2)] : [])])];
                const blob = new Blob([rows.map((r) => r.join(';')).join('\n')], { type: 'text/csv' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `ventes-${region}-${period}.csv`.replace(/\s+/g, '-');
                a.click();
                URL.revokeObjectURL(a.href);
                return `Fichier ${a.download} téléchargé (${data.length} lignes)`;
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

/** Rasterise le SVG du graphique en PNG pour l'outil look_at. */
async function svgToPng(svg: SVGSVGElement): Promise<{ data: string; mimeType: 'image/png' }> {
  const xml = new XMLSerializer().serializeToString(svg);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = CW * 1.5;
  c.height = CH * 1.5;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { data: c.toDataURL('image/png').split(',')[1], mimeType: 'image/png' };
}
