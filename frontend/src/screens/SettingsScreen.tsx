import { ActionButton, CheckboxField, ColorField, SelectField, SliderField, TextField } from '../ai/fields';
import { useAiScreen } from '../ai/react';

export interface Settings {
  displayName: string;
  theme: 'Clair' | 'Sombre' | 'Système';
  accent: string;
  fontSize: number;
  density: 'Confortable' | 'Compacte';
  emailNotifs: boolean;
  weeklyReport: boolean;
  language: string;
}

export const DEFAULT_SETTINGS: Settings = {
  displayName: 'Camille',
  theme: 'Système',
  accent: '#4f46e5',
  fontSize: 15,
  density: 'Confortable',
  emailNotifs: true,
  weeklyReport: false,
  language: 'Français',
};

export function SettingsScreen({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => onChange({ ...settings, [k]: v });

  useAiScreen({
    id: 'settings',
    title: 'Paramètres',
    description: "Préférences d'affichage et de notifications de l'application.",
    guide: [
      "Les changements s'appliquent immédiatement à toute l'application (thème, couleur d'accent, taille du texte, densité).",
      '« Système » suit le thème clair/sombre du système d\'exploitation.',
      'La langue est enregistrée mais l\'interface de la démo reste en français.',
    ].join('\n'),
    suggestions: ['Passe en mode sombre avec un accent vert', 'Le texte est trop petit', 'À quoi sert la densité compacte ?'],
  });

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Paramètres</h1>
        <p>Les changements s'appliquent immédiatement.</p>
      </div>
      <div className="grid-2">
        <section className="card">
          <h2>Profil</h2>
          <TextField id="display_name" label="Nom affiché" value={settings.displayName} onChange={set('displayName')} />
          <SelectField id="language" label="Langue" value={settings.language} onChange={set('language')} options={['Français', 'English', 'Español', 'Deutsch']} />
          <h2>Notifications</h2>
          <CheckboxField id="email_notifs" label="Notifications par e-mail" value={settings.emailNotifs} onChange={set('emailNotifs')} />
          <CheckboxField id="weekly_report" label="Rapport hebdomadaire" value={settings.weeklyReport} onChange={set('weeklyReport')} description="Un résumé des ventes chaque lundi" />
        </section>
        <section className="card">
          <h2>Apparence</h2>
          <SelectField id="theme" label="Thème" value={settings.theme} onChange={(v) => set('theme')(v as Settings['theme'])} options={['Clair', 'Sombre', 'Système']} />
          <ColorField id="accent" label="Couleur d'accent" value={settings.accent} onChange={set('accent')} description="Boutons, liens et éléments actifs" />
          <SliderField id="font_size" label="Taille du texte" value={settings.fontSize} onChange={set('fontSize')} min={12} max={20} unit=" px" />
          <SelectField
            id="density"
            label="Densité"
            value={settings.density}
            onChange={(v) => set('density')(v as Settings['density'])}
            options={['Confortable', 'Compacte']}
            description="Compacte réduit les espacements pour afficher plus d'informations"
          />
          <div className="btn-row">
            <ActionButton id="restore_defaults" label="Restaurer les valeurs par défaut" variant="ghost" confirm description="Remet tous les paramètres à leurs valeurs d'origine." run={() => onChange(DEFAULT_SETTINGS)} />
          </div>
        </section>
      </div>
    </div>
  );
}
