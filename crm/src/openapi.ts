/**
 * Spec OpenAPI du CRM. C'est la seule chose que l'équipe CRM fournit pour l'assistant :
 *
 * - les `description` servent à la fois à la documentation et au bot (écrites pour les deux) ;
 * - `x-agent` marque les opérations que le bot a le droit d'utiliser :
 *     tool     : exposée au bot (sinon invisible pour lui) ;
 *     screens  : écrans sur lesquels l'outil est proposé (absent : tous).
 *
 * Les écritures (POST /quotes, DELETE /customers/{id}) ne sont volontairement pas marquées :
 * le bot crée un devis en passant par l'action « Générer le devis » de l'écran, qui appelle
 * POST /quotes avec la session de l'utilisateur.
 */
export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'CRM',
    version: '1.0.0',
    description: 'Clients et historique des devis. Chaque utilisateur ne voit que les clients de sa région.',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
    schemas: {
      Customer: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          country: { type: 'string' },
          sector: { type: 'string' },
          employees: { type: 'integer' },
          partner: { type: 'boolean' },
        },
      },
      Quote: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          customerId: { type: 'string' },
          date: { type: 'string', format: 'date' },
          product: { type: 'string', enum: ['Starter', 'Pro', 'Enterprise'] },
          seats: { type: 'integer' },
          totalTTC: { type: 'string' },
          status: { type: 'string', enum: ['brouillon', 'envoyé', 'accepté', 'refusé'] },
        },
      },
    },
  },
  security: [{ bearer: [] }],
  paths: {
    '/customers': {
      get: {
        operationId: 'searchCustomers',
        summary: 'Rechercher des clients',
        description:
          "Recherche des clients par nom (recherche partielle, insensible à la casse et aux accents), pays ou statut partenaire. Renvoie l'id, le pays, le secteur, le nombre d'employés et le statut partenaire. À utiliser pour retrouver les informations d'un client cité par l'utilisateur.",
        'x-agent': { tool: true, screens: ['pricing'] },
        parameters: [
          { name: 'search', in: 'query', description: 'Tout ou partie du nom du client', schema: { type: 'string' } },
          { name: 'country', in: 'query', description: 'Pays exact (ex. France, Suisse)', schema: { type: 'string' } },
          { name: 'partner', in: 'query', description: 'Seulement les partenaires (true) ou les non-partenaires (false)', schema: { type: 'boolean' } },
        ],
        responses: { '200': { description: 'Clients trouvés', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Customer' } } } } } },
      },
    },
    '/customers/{id}': {
      get: {
        operationId: 'getCustomer',
        summary: "Fiche détaillée d'un client",
        description: "Renvoie la fiche complète d'un client : contact principal, notes commerciales et derniers devis. L'id s'obtient avec searchCustomers.",
        'x-agent': { tool: true, screens: ['pricing'] },
        parameters: [{ name: 'id', in: 'path', required: true, description: 'Identifiant du client (ex. c-globex)', schema: { type: 'string' } }],
        responses: { '200': { description: 'Fiche client' }, '404': { description: 'Client introuvable ou hors de votre périmètre' } },
      },
      delete: {
        operationId: 'deleteCustomer',
        summary: 'Supprimer un client',
        description: 'Supprime définitivement un client et son historique. Réservé aux administrateurs.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '204': { description: 'Supprimé' } },
      },
    },
    '/quotes': {
      get: {
        operationId: 'listQuotes',
        summary: 'Historique des devis',
        description:
          'Liste les devis déjà émis, du plus récent au plus ancien, avec leur statut (brouillon, envoyé, accepté, refusé). Filtrable par client et par statut. À utiliser quand l\'utilisateur parle de devis passés ou en cours.',
        'x-agent': { tool: true, screens: ['pricing'] },
        parameters: [
          { name: 'customerId', in: 'query', description: 'Identifiant du client (ex. c-globex)', schema: { type: 'string' } },
          { name: 'status', in: 'query', description: 'Statut du devis', schema: { type: 'string', enum: ['brouillon', 'envoyé', 'accepté', 'refusé'] } },
        ],
        responses: { '200': { description: 'Devis', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Quote' } } } } } },
      },
      post: {
        operationId: 'createQuote',
        summary: 'Enregistrer un devis',
        description: 'Enregistre un nouveau devis pour un client.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['customerName', 'product', 'seats', 'totalTTC'],
                properties: {
                  customerName: { type: 'string' },
                  product: { type: 'string', enum: ['Starter', 'Pro', 'Enterprise'] },
                  seats: { type: 'integer', minimum: 1 },
                  totalTTC: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Devis créé', content: { 'application/json': { schema: { $ref: '#/components/schemas/Quote' } } } } },
      },
    },
    '/pipeline': {
      get: {
        operationId: 'getPipeline',
        summary: 'Pipeline commercial',
        description: "Résumé des devis de la région de l'utilisateur : nombre et liste par statut, taux de transformation, plus gros devis en attente. À utiliser pour les questions sur l'activité commerciale réelle (le graphique de l'écran, lui, est fictif).",
        'x-agent': { tool: true, screens: ['dashboard'] },
        parameters: [],
        responses: { '200': { description: 'Résumé du pipeline' } },
      },
    },
  },
} as const;
