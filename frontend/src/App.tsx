import { useEffect, useMemo, useState } from 'react';
import type { ScreenInfo } from '@aiassistant/shared';
import { AiOverlay } from './ai/Overlay';
import { AiProvider, clearPersistentState } from './ai/react';
import { AiRegistry } from './ai/registry';
import { ChatPanel } from './chat/ChatPanel';
import { DashboardScreen } from './screens/DashboardScreen';
import { DrawingScreen } from './screens/DrawingScreen';
import { PricingScreen } from './screens/PricingScreen';
import { DEFAULT_SETTINGS, SettingsScreen, type Settings } from './screens/SettingsScreen';
import { DEMO_USERS, UserContext } from './user';

const SCREENS: (ScreenInfo & { icon: string })[] = [
  { id: 'pricing', title: 'Simulateur de devis', description: "Calcul du prix d'un abonnement et génération de devis", icon: '🧾' },
  { id: 'dashboard', title: 'Tableau de bord ventes', description: 'Ventes par région et période, graphique et top produits', icon: '📊' },
  { id: 'drawing', title: 'Atelier de dessin', description: 'Zone de dessin libre', icon: '🎨' },
  { id: 'settings', title: 'Paramètres', description: "Thème, apparence et notifications", icon: '⚙️' },
];

export function App() {
  const [screen, setScreen] = useState('pricing');
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [chatOpen, setChatOpen] = useState(true);
  const [userId, setUserId] = useState(DEMO_USERS[0].id);
  const user = DEMO_USERS.find((u) => u.id === userId) ?? DEMO_USERS[0];
  const registry = useMemo(() => new AiRegistry(SCREENS.map(({ icon, ...s }) => s), setScreen), []);

  // Applique les paramètres d'apparence à toute l'app.
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'Système') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', settings.theme === 'Sombre' ? 'dark' : 'light');
    root.style.setProperty('--accent', settings.accent);
    root.style.fontSize = `${settings.fontSize}px`;
    root.dataset.density = settings.density === 'Compacte' ? 'compact' : 'comfortable';
  }, [settings]);

  return (
    <UserContext.Provider value={user}>
      <AiProvider registry={registry}>
        <div className={`app${chatOpen ? '' : ' chat-closed'}`}>
          <nav className="nav">
            <div className="brand">
              <span className="brand-logo">◆</span> Démo<span className="brand-sub">AI</span>
            </div>
            {SCREENS.map((s) => (
              <button key={s.id} className={`nav-item${screen === s.id ? ' on' : ''}`} onClick={() => setScreen(s.id)}>
                <span aria-hidden>{s.icon}</span> {s.title}
              </button>
            ))}
            <label className="nav-foot" title="Utilisateur connecté : le CRM et le bot n'ont accès qu'aux clients de sa région">
              Connecté en tant que
              <select
              value={userId}
              onChange={(e) => {
                // Autre utilisateur : les écrans repartent de zéro, comme après une reconnexion.
                clearPersistentState();
                setUserId(e.target.value);
              }}
            >
                {DEMO_USERS.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} · {u.region}
                  </option>
                ))}
              </select>
            </label>
          </nav>

          <main className="main" key={userId}>
            {screen === 'pricing' && <PricingScreen />}
            {screen === 'dashboard' && <DashboardScreen />}
            {screen === 'drawing' && <DrawingScreen />}
            {screen === 'settings' && <SettingsScreen settings={settings} onChange={setSettings} />}
          </main>

          <button className="chat-toggle" onClick={() => setChatOpen((o) => !o)} title={chatOpen ? "Masquer l'assistant" : "Afficher l'assistant"}>
            {chatOpen ? '›' : '✦'}
          </button>
          <div className="chat-wrap">
            <ChatPanel />
          </div>
        </div>
        <AiOverlay />
      </AiProvider>
    </UserContext.Provider>
  );
}
