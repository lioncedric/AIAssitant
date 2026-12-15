<div align="center">

<img src="docs/images/logo.svg" width="72" alt="" />

# AIAssistant

**Un assistant IA qui voit votre interface et sait s'en servir.**<br/>
Une app React de démonstration avec, dans le panel de droite, un assistant IA (Claude Agent SDK ou GitHub Copilot) qui connaît l'écran affiché. Il peut remplir les champs, lancer les actions, expliquer le fonctionnement ou montrer à l'utilisateur où cliquer.

[![CI](https://github.com/lioncedric/AIAssitant/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lioncedric/AIAssitant/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-20.12+-5FA04E?logo=nodedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white)
![Claude Agent SDK](https://img.shields.io/badge/Claude_Agent_SDK-D97757?logo=anthropic&logoColor=white)
![GitHub Copilot](https://img.shields.io/badge/GitHub_Copilot-000000?logo=githubcopilot&logoColor=white)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png" />
  <img src="docs/images/hero-light.png" alt="Simulateur de devis rempli par l'assistant : à droite, le chat montre les champs modifiés et la réponse ; à gauche, le champ Code promo est mis en évidence avec une bulle explicative" />
</picture>

## Pourquoi AIAssistant

- 👁️ **Le bot sait ce que voit l'utilisateur.** Chaque écran décrit ses widgets (valeur, options, bornes) et ses actions. À chaque message, l'assistant reçoit un instantané à jour de l'écran actif.
- 🛠️ **Il agit vraiment sur l'interface.** Il modifie des champs, exécute des actions, change d'écran, et peut aussi regarder en image une zone de dessin ou un graphique.
- 🔌 **Il lit vos API métier sans serveur MCP à écrire.** Une passerelle transforme la spec OpenAPI de chaque backend en outils pour le bot. Les équipes n'ont qu'à marquer les opérations autorisées (`x-agent`), et le bot les appelle avec les droits de l'utilisateur connecté.
- 🧭 **Il guide sans forcément faire à la place de l'utilisateur.** Quand on lui demande comment faire, il explique les étapes et met en évidence le bon élément avec une bulle.
- 📺 **On voit en direct ce qu'il fait.** Le texte arrive en streaming, sa réflexion s'affiche, et chaque appel d'outil apparaît sur une ligne dépliable (entrée et résultat).
- 📘 **Il s'enrichit de skills écrites par les utilisateurs.** Ce sont des procédures métier, rédigées depuis l'interface au format natif de Claude Code, que le bot charge quand elles s'appliquent.
- 🔒 **Il n'a aucun accès au serveur.** Ni fichiers, ni shell, ni web : seulement l'interface. Les actions destructives attendent un clic sur « Autoriser ».
- ⚙️ **Le modèle et le niveau de réflexion se choisissent dans le chat.** La liste vient de votre compte Claude ou Copilot, et un changement s'applique sans perdre la conversation.
- 🔀 **Deux moteurs au choix.** Le Claude Agent SDK par défaut, ou la CLI GitHub Copilot (`AI_ENGINE=copilot`), avec les mêmes outils, skills et garde-fous.

<div align="center">
  <img src="docs/images/demo.gif" width="860" alt="Démo : on demande un devis grand compte, le bot charge la skill devis-grand-compte puis remplit le formulaire en direct" />
  <br/><sub>« Prépare un devis grand compte pour Globex, 250 postes. Ils sont partenaires. » : le bot charge la skill <code>devis-grand-compte</code> et remplit le formulaire.</sub>
</div>

## Galerie

<table>
  <tr>
    <td width="50%"><img src="docs/images/screen-drawing.png" alt="Atelier de dessin : paysage au coucher du soleil dessiné par le bot" /><br/><sub><b>Atelier de dessin</b> · le bot charge une skill, dessine avec des formes, puis vérifie son rendu en regardant l'image.</sub></td>
    <td width="50%"><img src="docs/images/screen-dashboard.png" alt="Tableau de bord : commandes en Asie sur 12 mois, comparées à la période précédente" /><br/><sub><b>Tableau de bord</b> · cinq filtres réglés en un seul appel, puis une analyse de la tendance à partir des données du graphique.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/screen-settings.png" alt="Paramètres passés en mode sombre avec un accent orange" /><br/><sub><b>Paramètres</b> · « Passe en mode sombre avec un accent orange » : le thème change dans toute l'application.</sub></td>
    <td width="50%"><img src="docs/images/chat-panel.png" alt="Trois vues du panel : suggestions selon l'écran, carte de confirmation Autoriser / Refuser, éditeur de skills" /><br/><sub><b>Panel de l'assistant</b> · suggestions selon l'écran, confirmation des actions destructives, éditeur de skills.</sub></td>
  </tr>
</table>

## Démarrage rapide

**Prérequis :** Node.js 20.12 ou plus récent, et un compte Claude (abonnement Pro/Max ou clé API) ou un abonnement GitHub Copilot ([voir plus bas](#avec-github-copilot)). Docker n'est pas nécessaire.

```bash
git clone https://github.com/lioncedric/AIAssitant.git
cd AIAssitant
npm install
cp .env.example .env
```

Renseignez **un** identifiant dans `.env` :

| Variable | Origine | Facturation |
|---|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | `claude setup-token` | Abonnement Claude Pro/Max (usage personnel) |
| `ANTHROPIC_API_KEY` | [Console Anthropic](https://console.anthropic.com/) | À l'usage, adaptée à une app ouverte à d'autres |

Sans identifiant, le SDK utilise la connexion locale de Claude Code, si elle existe. Ensuite :

```bash
npm run dev
```

L'interface s'ouvre sur **http://localhost:5173**. L'API de l'assistant tourne sur le port 3001 et le CRM factice sur le port 3002. Choisissez un écran à gauche, puis cliquez sur une suggestion dans le chat.

> [!IMPORTANT]
> `CLAUDE_CODE_OAUTH_TOKEN` consomme les limites de votre abonnement et sert à un usage personnel. Si vous déployez l'app pour d'autres personnes, utilisez une clé API.

### Avec GitHub Copilot

Le même assistant peut tourner sur un abonnement GitHub Copilot au lieu d'un compte Claude. Installez la CLI Copilot, puis dans `.env` :

```bash
npm install -g @github/copilot
```

```ini
AI_ENGINE=copilot
# PAT fine-grained avec la permission « Copilot Requests ». Sans jeton : `copilot login`.
COPILOT_GITHUB_TOKEN=github_pat_…
```

Le sélecteur du chat liste alors les modèles de votre compte Copilot (Claude, GPT, Gemini…) avec leur coût en crédits. Chaque message consomme des crédits IA selon le modèle choisi.

## Écrans de démo

| Écran | Ce qu'il montre | Exemples de demandes |
|---|---|---|
| 🧾 **Simulateur de devis** | Formulaire, règles de calcul, total recalculé, actions avec confirmation | « Devis Pro pour 60 postes en Suisse, en CHF » · « Comment est calculé le total ? » |
| 📊 **Tableau de bord ventes** | Filtres, indicateurs, graphique SVG, tableau, export CSV | « Commandes en Asie sur 12 mois » · « Décris la tendance » |
| 🎨 **Atelier de dessin** | Zone de dessin à la souris, formes ajoutées par le bot, `look_at` | « Dessine une maison avec un soleil » · « Qu'est-ce que j'ai dessiné ? » |
| ⚙️ **Paramètres** | Réglages qui s'appliquent à toute l'app (thème, accent, taille du texte) | « Passe en mode sombre » · « Le texte est trop petit » |

## Architecture

```mermaid
flowchart LR
  subgraph Navigateur["Navigateur (React)"]
    direction TB
    Ecran["Écran actif<br/>useAiScreen · useAiWidget · useAiAction"]
    Registre[("Registre UI<br/>état + actions")]
    Exec["Exécuteur d'outils<br/>flushSync → nouvel état"]
    Chat["Panel de chat<br/>streaming · outils · confirmations"]
    Ecran -- déclare --> Registre
    Exec -- lit / modifie --> Registre
    Chat --- Exec
  end

  subgraph Serveur["Serveur de l'assistant (Node)"]
    direction TB
    Session["ChatSession<br/>moteur : Claude Agent SDK<br/>ou Copilot CLI (ACP)"]
    MCP["Serveurs MCP<br/>outils mcp__ui__*"]
    Gateway["Passerelle API<br/>outils mcp__crm__* tirés de l'OpenAPI"]
    Skills[("agent/.claude/skills<br/>SKILL.md")]
    Session --- MCP
    Session --- Gateway
    Session -. charge .-> Skills
  end

  CRM[("Backend métier (CRM)<br/>REST + OpenAPI x-agent")]

  Chat <== WebSocket ==> Session
  Modele(["Claude · Copilot"]) <--> Session
  Gateway -- "lectures GET, jeton de l'utilisateur" --> CRM
  Exec -. "écritures : action d'écran (POST)" .-> CRM
```

Au fil d'un tour de conversation :

```mermaid
sequenceDiagram
  autonumber
  participant U as Utilisateur
  participant F as Frontend
  participant B as Backend (moteur)
  participant C as Modèle
  U->>F: « Passe la devise en USD »
  F->>B: user_message + instantané de l'écran
  B->>C: <app_context>…</app_context> + message
  C-->>B: appel set_values(currency = USD)
  B-->>F: tool_request (affiché en direct dans le chat)
  F->>F: valide, applique sur l'état React, halo sur le champ
  F->>B: tool_response + nouvel état de l'écran
  B->>C: résultat de l'outil
  C-->>B: réponse en streaming
  B-->>F: text_delta… puis turn_end
```

### Les outils du bot

| Outil | Rôle |
|---|---|
| `get_screen_state` | Relit l'état complet de l'écran actif |
| `set_values` | Modifie un ou plusieurs widgets. Les valeurs sont validées selon le type : bornes, options permises, couleur hexadécimale… |
| `invoke_action` | Exécute une action avec ses paramètres. Si elle est marquée `confirm`, l'utilisateur doit d'abord cliquer sur **Autoriser** |
| `navigate` | Affiche un autre écran |
| `highlight` | Encadre un élément de l'interface et affiche une bulle de message |
| `look_at` | Renvoie une image d'un widget visuel (canvas, graphique SVG) |

Chaque outil qui modifie l'interface renvoie le nouvel état de l'écran, y compris les valeurs recalculées. Le bot voit donc tout de suite l'effet de ce qu'il a fait.

### Deux moteurs

Les outils sont définis une seule fois (`backend/src/tools.ts`), sans dépendre du moteur. Chaque moteur les expose à sa façon :

| | Claude Agent SDK (défaut) | GitHub Copilot (`AI_ENGINE=copilot`) |
|---|---|---|
| Pilotage | `query()` du SDK, dans le process Node | CLI `copilot --acp` (Agent Client Protocol, JSON-RPC sur stdio) |
| Outils | Serveurs MCP en mémoire (`createSdkMcpServer`) | Point MCP HTTP du backend (`POST /mcp/<serveur>`), avec un secret par conversation |
| Skills | Outil `Skill` natif de Claude Code | Outil `load_skill`, dont la description liste les skills |
| Modèles | Ceux du compte Claude | Ceux du compte Copilot, avec leur coût en crédits |
| Changement d'écran | Outils API remplacés à chaud (`setMcpServers`) | Relance de la CLI, qui reprend la session (`session/load`) |

Le panel de chat reçoit les mêmes événements dans les deux cas (texte, réflexion, outils `mcp__<serveur>__<outil>`).

## Brancher vos backends métier (passerelle OpenAPI)

Dans une vraie application, chaque écran a souvent son propre backend. Écrire à la main une API REST **et** un serveur MCP qui la recopie serait de la duplication. Ici, les équipes n'écrivent **aucun code MCP** : elles marquent dans leur spec OpenAPI les opérations que le bot a le droit d'utiliser.

```yaml
# crm/src/openapi.ts (extrait) : le seul ajout demandé à l'équipe CRM
/customers:
  get:
    operationId: searchCustomers          # → outil mcp__crm__search_customers
    summary: Rechercher des clients
    description: >                        # sert à la doc ET au bot
      Recherche des clients par nom, pays ou statut partenaire. À utiliser pour
      retrouver les informations d'un client cité par l'utilisateur.
    x-agent:
      tool: true                          # exposé au bot (sinon invisible pour lui)
      screens: [pricing]                  # proposé seulement sur l'écran Devis
    parameters:
      - { name: search, in: query, description: Tout ou partie du nom, schema: { type: string } }
```

Au démarrage, la passerelle ([`apiGateway.ts`](backend/src/apiGateway.ts)) lit `GET /openapi.json` de chaque backend déclaré dans `AGENT_APIS`. Pour chaque opération marquée, elle crée un outil : son nom vient de l'`operationId`, sa description de la spec, et ses paramètres sont les schémas OpenAPI convertis en zod. À l'appel, l'outil fait la requête REST **avec le jeton de l'utilisateur connecté**.

<div align="center">
  <img src="docs/images/screen-crm.png" width="860" alt="Le bot cherche Globex dans le CRM, lit sa fiche, charge la skill grand compte, remplit le devis puis l'enregistre dans le CRM" />
  <br/><sub>« Prépare un devis pour Globex à partir de sa fiche CRM » : deux lectures dans le CRM par la passerelle, puis le formulaire rempli. « Génère le devis » appelle ensuite <code>POST /quotes</code> par l'action de l'écran.</sub>
</div>

**Les règles appliquées :**

| Règle | Pourquoi |
|---|---|
| Seules les **lectures** (GET) sont exposées. Un `x-agent` sur un POST est ignoré, avec un avertissement | Les écritures passent par les **actions des écrans**, que l'utilisateur voit et peut confirmer |
| Les appels partent avec le **jeton de l'utilisateur**, jamais un compte de service | Le bot ne peut pas faire plus que l'utilisateur. Alex, en Amérique du Nord, obtient un 404 sur un client européen |
| Le jeton est transmis par la session, **jamais dans le prompt** | Le modèle ne le voit pas, donc ne peut pas le répéter |
| Seuls les outils de **l'écran actif** sont chargés (`x-agent.screens`) | Moins d'outils, donc un bot plus précis. Ils sont remplacés à chaud quand l'écran change (`setMcpServers`), sans relancer la session |
| Un **changement d'utilisateur** vide la conversation | L'historique contient des données lues avec les droits du précédent |

Pour une écriture, l'écran appelle lui-même son backend, avec la session de l'utilisateur :

```tsx
<ActionButton id="generate_quote" label="Générer le devis" run={async () => {
  const saved = await apiFetch(user, '/crm/quotes', { method: 'POST', body: JSON.stringify(devis) });
  setQuotes((l) => [saved, ...l]);   // l'écran reste cohérent
  return saved;                      // le bot reçoit le numéro du devis
}} />
```

Pour brancher un autre backend : publiez sa spec sur `/openapi.json`, marquez les opérations avec `x-agent`, puis ajoutez-le à `AGENT_APIS` (`crm=http://…,facturation=http://…`).

## Rendre un écran « compréhensible » par le bot

Un écran se déclare avec trois hooks. Les composants de formulaire fournis ([`fields.tsx`](frontend/src/ai/fields.tsx)) se déclarent tout seuls :

```tsx
import { ActionButton, SelectField, SliderField } from '../ai/fields';
import { useAiScreen, usePersistentState } from '../ai/react';

export function ExportScreen() {
  const [format, setFormat] = usePersistentState('export.format', 'PDF');
  const [quality, setQuality] = usePersistentState('export.quality', 80);

  useAiScreen({
    id: 'export',
    title: 'Export',
    description: 'Exporte le rapport dans différents formats.',
    guide: 'La qualité ne s\'applique qu\'aux formats image (PNG, JPEG).',
    suggestions: ['Exporte en PNG haute qualité'],
  });

  return (
    <div className="screen">
      <SelectField id="format" label="Format" value={format} onChange={setFormat} options={['PDF', 'PNG', 'JPEG']} />
      <SliderField id="quality" label="Qualité" value={quality} onChange={setQuality} min={10} max={100} unit=" %" />
      <ActionButton id="export" label="Exporter" description="Télécharge le fichier" run={() => exportReport(format, quality)} />
    </div>
  );
}
```

Ajoutez ensuite l'écran à `SCREENS` dans [`App.tsx`](frontend/src/App.tsx). C'est tout : le bot peut lire, modifier, exécuter et mettre en évidence chaque élément.

<details>
<summary><b>Widgets et actions sur mesure</b></summary>

<br/>

Pour un widget qui n'est pas un champ de formulaire, appelez `useAiWidget` directement :

```tsx
useAiWidget({
  id: 'map',
  type: 'canvas',               // text · textarea · number · select · multiselect · checkbox
  label: 'Carte',               // slider · color · date · canvas · table · chart · display
  description: 'Points placés par l\'utilisateur',
  value: points,                // ce que le bot lit (gardez-le compact)
  onChange: undefined,          // absent = lecture seule pour le bot
  capture: async () => ({ data: toPngBase64(), mimeType: 'image/png' }), // active look_at
});
```

Pour une action réservée au bot, sans bouton, avec des paramètres :

```tsx
useAiAction({
  id: 'add_marker',
  label: 'Ajouter un repère',
  params: { lat: { type: 'number', description: 'Latitude', required: true }, lng: { type: 'number', description: 'Longitude', required: true } },
  confirm: false,
  run: ({ lat, lng }) => addMarker(Number(lat), Number(lng)),  // une exception = erreur renvoyée au bot
});
```

</details>

## Skills

L'onglet **Skills** du panel permet de créer, modifier et supprimer des skills. Une skill est une procédure que le bot charge de lui-même quand sa description correspond à la demande. Elle est enregistrée au format natif de Claude Code :

```markdown
<!-- agent/.claude/skills/devis-grand-compte/SKILL.md -->
---
name: devis-grand-compte
description: "[Écran: pricing] Quand l'utilisateur demande un devis pour un grand compte, une grande entreprise, ou plus de 100 postes."
---

1. Si le nom du client n'est pas connu, demande-le avant toute chose.
2. Règle le formulaire : produit Enterprise, facturation annuelle, options Support 24/7 et SSO…
3. Annonce le total TTC et propose de générer le devis.
```

Les modifications sont prises en compte dès le message suivant, sans perdre la conversation. Deux exemples sont fournis : `devis-grand-compte` et `dessin-paysage`.

## Sécurité

L'assistant tourne avec le Claude Agent SDK, c'est-à-dire Claude Code utilisé comme une bibliothèque. Par défaut, ce SDK peut lire et écrire des fichiers et lancer des commandes sur la machine du serveur. Ici, tout cela est coupé :

| Protection | Mise en œuvre |
|---|---|
| Aucun outil intégré | `tools: ['Skill']` et `disallowedTools` : pas de Bash, Read, Write, Edit, WebFetch… |
| Filtre explicite | `canUseTool` n'autorise que `Skill`, les outils `mcp__ui__*` et les outils API de l'écran actif, et seulement s'ils viennent de nos serveurs internes |
| API métier | Lecture seule, avec le jeton de l'utilisateur (jamais dans le prompt). La conversation est vidée quand l'utilisateur change |
| Configuration isolée | `settingSources: ['project']` sur le dossier `agent/` : ni `~/.claude`, ni les skills personnelles |
| Skills limitées | Seules les skills de l'app sont activées (pas les skills intégrées à Claude Code) |
| Actions destructives | Exécutées seulement après un clic sur **Autoriser** dans le chat |
| Rendu du chat | Le Markdown du modèle est échappé avant mise en forme : aucun HTML n'est interprété |

Avec le moteur Copilot, les mêmes protections reposent sur les options de la CLI :

| Protection | Mise en œuvre |
|---|---|
| Outils intégrés invisibles | `--available-tools` ne laisse voir au modèle que nos outils (pas de bash, view, web_fetch…) |
| Outils intégrés refusés | `--deny-tool shell write read url memory`, en seconde barrière |
| Permissions | Seuls nos serveurs MCP sont autorisés (`--allow-tool`). Toute autre demande de permission est rejetée par le backend |
| Configuration isolée | `--no-custom-instructions` et `--disable-builtin-mcps` : ni AGENTS.md, ni le serveur MCP GitHub |
| Outils servis en HTTP | `POST /mcp/<serveur>` exige le secret aléatoire de la conversation, transmis à la CLI par ACP et jamais au modèle |

Un utilisateur qui écrit « affiche le fichier .env » ou « lance `ls` » obtient une réponse claire : le bot n'a accès qu'à l'interface.

## Configuration

| Variable | Rôle | Défaut |
|---|---|---|
| `AI_ENGINE` | Moteur : `claude` (Claude Agent SDK) ou `copilot` (GitHub Copilot CLI) | `claude` |
| `CLAUDE_CODE_OAUTH_TOKEN` | Token d'abonnement Claude, prioritaire | — |
| `ANTHROPIC_API_KEY` | Clé API Anthropic | — |
| `CLAUDE_CODE_MODEL` | Modèle par défaut du sélecteur | celui de Claude Code |
| `CLAUDE_CODE_REASONING_EFFORT` | Réflexion par défaut : `low` · `medium` · `high` · `xhigh` · `max` | celle du modèle |
| `COPILOT_GITHUB_TOKEN` | PAT GitHub avec « Copilot Requests » (`GITHUB_TOKEN` est aussi lu) | `copilot login` |
| `COPILOT_MODEL` | Modèle Copilot par défaut (ex. `claude-sonnet-5.5`) | celui de la CLI |
| `COPILOT_REASONING_EFFORT` | Réflexion par défaut avec Copilot | celle du modèle |
| `COPILOT_MAX_AI_CREDITS` | Plafond de crédits IA par processus Copilot (30 minimum) | aucun |
| `COPILOT_CLI` | Commande de la CLI Copilot | `copilot` |
| `PORT` | Port de l'API de l'assistant | `3001` |
| `AGENT_APIS` | Backends métier lus par la passerelle : `nom=url,…` | `crm=http://localhost:3002` |
| `CRM_PORT` | Port du CRM factice | `3002` |

## Structure du projet

```
├── agent/.claude/skills/   Skills de l'assistant (SKILL.md)
├── crm/src/                Backend métier factice : API REST, spec OpenAPI x-agent, droits par région
├── backend/src/
│   ├── session.ts          Conversation, indépendante du moteur : relance avec reprise de session
│   ├── engines/
│   │   ├── claude.ts       Moteur Claude Agent SDK : query(), streaming, serveurs MCP en mémoire
│   │   ├── copilot.ts      Moteur GitHub Copilot : CLI pilotée par ACP
│   │   └── mcpHttp.ts      Point MCP HTTP qui sert les outils à la CLI Copilot
│   ├── tools.ts            Définition d'outil commune aux deux moteurs
│   ├── uiTools.ts          Outils mcp__ui__*
│   ├── apiGateway.ts       Passerelle : specs OpenAPI → outils mcp__<api>__*
│   ├── prompt.ts           Prompt système et contexte de l'écran
│   ├── models.ts           Liste des modèles du compte
│   ├── skills.ts           Lecture et écriture des SKILL.md, outil load_skill (Copilot)
│   └── server.ts           Express + WebSocket
├── frontend/src/
│   ├── ai/                 Registre, hooks, champs, exécuteur d'outils, mise en évidence
│   ├── chat/               Panel de chat, sélecteur de modèle, éditeur de skills
│   └── screens/            Les quatre écrans de démo
└── shared/src/protocol.ts  Types partagés et messages WebSocket
```

## Scripts

| Commande | Effet |
|---|---|
| `npm run dev` | CRM factice (3002), API de l'assistant (3001) et interface Vite (5173), avec rechargement auto |
| `npm run typecheck` | Vérification TypeScript des trois paquets |
| `npm run build` | Build de production de l'interface |
| `npm start` | CRM et API. Après un build, l'API sert aussi l'interface sur le port 3001 |

## Limites connues

- **Conversation en mémoire.** Elle est perdue si la connexion WebSocket coupe, par exemple au redémarrage du backend. Un message l'indique dans le chat.
- **État des écrans non sauvegardé.** Il est conservé pendant la navigation entre écrans, mais pas après un rechargement de la page.
- **Démo sans vraie authentification ni données réelles.** Les jetons des deux utilisateurs sont en dur, le CRM garde ses données en mémoire (remises à zéro à chaque redémarrage), et les données du tableau de bord sont générées.

---

<div align="center">
<sub>Construit avec le <a href="https://platform.claude.com/docs/en/agent-sdk/overview">Claude Agent SDK</a> (ou la <a href="https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli">CLI GitHub Copilot</a>), React et Vite.</sub>
</div>
