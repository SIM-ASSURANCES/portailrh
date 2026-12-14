# sim-portail

> Historique détaillé (phases, tickets, audits, décisions superseded) : [CLAUDE_HISTORIQUE.md](CLAUDE_HISTORIQUE.md).


## Objectif du projet

Portail interne modulaire pour **SIM Assurances**. L'application est pensée
pour accueillir plusieurs modules métier indépendants derrière un socle
commun (utilisateurs, rôles, permissions, historisation).

Le premier module livré est **Trésorerie** : gestion des demandes de
dépense, de leur validation, des règlements (caisse ou banque) et des
retours de caisse.

Un deuxième module est en préparation : **Pointage RH**, suivi des
arrivées/départs, retards et absences du personnel. Les fondations de
données et le parcours de pointage collaborateur par QR code sont en place
(voir [Module Pointage RH : fondations de données et parcours QR](#module-pointage-rh--fondations-de-données-et-parcours-qr)).

## Stack technique

- **Next.js 16** (App Router, dossier `src/app`), React 19, TypeScript strict.
- **Prisma 7** avec le générateur `prisma-client` (et non `prisma-client-js`) :
  le client est généré dans `src/generated/prisma` et importé via l'alias
  `@/generated/prisma/client`.
- **Driver adapter `@prisma/adapter-pg`** : Prisma 7 n'embarque plus de moteur
  binaire par défaut, la connexion PostgreSQL passe explicitement par `pg` +
  `PrismaPg`. Voir [src/lib/prisma.ts](src/lib/prisma.ts).
- **PostgreSQL** en local (base `sim_portail`).
- **Auth.js / NextAuth v5** (`next-auth@beta`) avec un provider Credentials
  (email + mot de passe), sessions **JWT** (pas d'adapter Prisma — voir
  [Authentification](#authentification) plus bas).
- **Tailwind CSS v4** (via `@tailwindcss/postcss`, pas de fichier
  `tailwind.config` — tokens de design définis dans `globals.css`, voir
  [Design system](#design-system--composants-ui) plus bas). Palette et
  police issues de la charte graphique officielle SIM Assurances.
- **Montserrat** (`next/font/google`) : police institutionnelle, appliquée
  par défaut à tout le projet (voir [Typographie](#typographie)).
- **sonner** pour les toasts, **zod** pour la validation de formulaires côté
  serveur (voir [Toasts et gestion des erreurs](#toasts-et-gestion-des-erreurs)).
- **bcryptjs** pour le hachage des mots de passe.
- Config Prisma centralisée dans `prisma7.config.ts` (et non dans le bloc
  `datasource` de `schema.prisma`, qui ne contient pas d'URL).

## Structure des dossiers

```
sim-portail/
├── prisma/
│   ├── schema.prisma          # Tous les modèles (Socle + Trésorerie)
│   ├── seed.ts                 # Script de seed (rôles, permissions, users de test, catégories/objets)
│   └── migrations/              # Historique des migrations SQL
├── prisma7.config.ts            # Config Prisma 7 (chemin schema, migrations, DATABASE_URL, seed)
├── src/
│   ├── app/                      # Routes (App Router), groupées par domaine
│   │   ├── layout.tsx              # Layout racine (police Montserrat, Tailwind, <Toaster/>)
│   │   ├── globals.css              # Tokens de design (couleurs charte + police) + config Tailwind v4
│   │   ├── (auth)/
│   │   │   └── login/
│   │   │       └── page.tsx           # Page de connexion (formulaire + Server Action)
│   │   ├── (dashboard)/               # Socle Portail : écrans authentifiés
│   │   │   ├── layout.tsx              # En-tête institutionnel (logo, nav, garde de session)
│   │   │   ├── page.tsx                 # Dashboard "/" : modules accessibles, notifications, actions
│   │   │   └── admin/                    # Console d'administration (route "/admin", réservée à isAdmin())
│   │   │       ├── layout.tsx              # Garde isAdmin() -> redirect("/?error=acces_refuse_admin")
│   │   │       ├── page.tsx                 # Accueil admin (cartes vers users/roles/modules)
│   │   │       ├── users/                    # Gestion des utilisateurs (créer, activer/désactiver)
│   │   │       ├── roles/                    # Permissions par rôle (cases à cocher par module)
│   │   │       ├── modules/                  # Activation/désactivation des modules
│   │   │       └── categories/                # Catégories/Objets Trésorerie (Ticket A.1)
│   │   │           ├── page.tsx                  # Liste imbriquée + formulaires de création
│   │   │           ├── CategorieCreateForm.tsx    # Client, useActionState
│   │   │           ├── ObjetCreateForm.tsx        # Client, categorieId en champ caché
│   │   │           ├── CategoriesList.tsx         # Client, liste + toggles imbriqués
│   │   │           ├── ActiveToggleButton.tsx     # Bouton Désactiver / Réactiver générique (Admin ou Finance, lot J bis)
│   │   │           └── actions.ts                 # créer/toggle Categorie et Objet
│   │   ├── (dashboard)/treso/            # Module Trésorerie (écrans métier)
│   │   │   └── demandes/
│   │   │       ├── page.tsx                # "Mes demandes" (liste filtrée par créateur)
│   │   │       ├── MesDemandesTable.tsx     # Wrapper Client de DataTable (voir plus bas)
│   │   │       ├── nouvelle/
│   │   │       │   ├── page.tsx               # Formulaire, gardé par treso.creer_demande
│   │   │       │   ├── DemandeForm.tsx         # Client Component (useActionState)
│   │   │       │   └── actions.ts              # Server Action creerDemandeAction (zod + ActionState)
│   │   │       └── [id]/
│   │   │           ├── page.tsx               # Détail Collaborateur (créateur uniquement)
│   │   │           ├── retourActions.ts        # creerRetourCaisseAction (jamais de JournalCaisse)
│   │   │           ├── RetoursCaisseSection.tsx # Server Component, règlements Caisse éligibles
│   │   │           ├── RetourCaisseRow.tsx      # Bouton/formulaire par règlement (Client)
│   │   │           ├── RetourCaisseForm.tsx     # Formulaire de déclaration (Client, useActionState)
│   │   │           └── ReglementsRecusSection.tsx # Règlements confirmés + "Télécharger le reçu" (Ticket 9)
│   │   │   └── finance/
│   │   │       ├── layout.tsx              # Garde categoriser/valider/receptionner_retour/dashboard/reporting
│   │   │       ├── page.tsx                # Dashboard Finance (4 StatCard, Ticket 8)
│   │   │       ├── reporting/
│   │   │       │   ├── page.tsx               # Écran de reporting + suivi budgétaire (Ticket 10)
│   │   │       │   └── ReportingFiltersForm.tsx # Filtres en GET, cascade Catégorie->Objet (Client)
│   │   │       ├── a-decaisser/
│   │   │       │   ├── page.tsx               # Demandes VALIDEE, reste à régler > 0
│   │   │       │   └── ADecaisserTable.tsx
│   │   │       ├── a-regulariser/
│   │   │       │   ├── page.tsx               # Demandes VALIDEE, reste à régler = 0, non clôturées
│   │   │       │   └── ARegulariserTable.tsx
│   │   │       ├── retours/
│   │   │       │   ├── page.tsx               # "Retours en attente" (garde receptionner_retour)
│   │   │       │   ├── RetoursEnAttenteTable.tsx
│   │   │       │   └── retourActions.ts        # receptionnerRetourAction (ENTREE JournalCaisse)
│   │   │       └── demandes/
│   │   │           ├── page.tsx               # "Demandes à catégoriser" (toutes, tri par ancienneté)
│   │   │           ├── DemandesACategoriserTable.tsx
│   │   │           └── [id]/
│   │   │               ├── page.tsx               # Détail + rendu conditionnel statut x permission
│   │   │               ├── CategorisationForm.tsx  # Select Catégorie->Objet en cascade (Client)
│   │   │               ├── ValidationActions.tsx    # Boutons Valider/Rejeter (Client, useTransition)
│   │   │               ├── actions.ts              # categoriser/valider/rejeter/cloturerDemandeAction
│   │   │               ├── ReglementsSection.tsx    # Totaux + liste (Server Component, si VALIDEE)
│   │   │               ├── ReglementForm.tsx        # Ajout d'un règlement (Client, useActionState)
│   │   │               ├── ReglementRow.tsx         # Modifier/Confirmer/Annuler par ligne (Client)
│   │   │               ├── reglementActions.ts      # créer/modifier/confirmer/annulerReglementAction
│   │   │               └── ClotureActions.tsx        # Boutons Clôturer totalement/partiellement (Client)
│   │   ├── (dev)/
│   │   │   └── ui-preview/
│   │   │       ├── page.tsx            # Vitrine des composants src/components/ui (OUTIL DE DEV)
│   │   │       ├── UiPreviewDemo.tsx    # Partie interactive (Client Component)
│   │   │       └── actions.ts           # Server Action de démo (zod + ActionState)
│   │   └── api/
│   │       ├── auth/
│   │       │   └── [...nextauth]/
│   │       │       └── route.ts          # Handlers Auth.js (GET/POST)
│   │       └── treso/
│   │           ├── reglements/
│   │           │   └── [id]/
│   │           │       └── recu/
│   │           │           └── route.tsx     # GET : génère le reçu PDF d'un règlement (Ticket 9)
│   │           └── reporting/
│   │               └── export/
│   │                   └── route.ts          # GET : export Excel 6 feuilles (Ticket 10)
│   │   # À venir (dev #2) : le reste du Module Trésorerie (règlements, retours
│   │   # de caisse, validation par DG) sous (dashboard)/treso/, même pattern.
│   │   # Le Socle Portail (auth, permissions, dashboard, admin) est terminé —
│   │   # voir "Socle Portail : statut" plus bas.
│   ├── components/
│   │   ├── ui/                    # Composants génériques réutilisables, sans logique métier
│   │   │   ├── Button.tsx
│   │   │   ├── Input.tsx
│   │   │   ├── Textarea.tsx
│   │   │   ├── Select.tsx
│   │   │   ├── FormField.tsx
│   │   │   ├── DataTable.tsx
│   │   │   ├── PageHeader.tsx
│   │   │   ├── Badge.tsx
│   │   │   ├── Card.tsx / StatCard.tsx # Surface générique / carte indicateur (dashboard)
│   │   │   ├── ToastOnMount.tsx     # Déclenche un toast au montage (ex: après un redirect serveur)
│   │   │   └── index.ts             # Barrel export : `import { Button, Input } from "@/components/ui"`
│   │   ├── layout/                # Coquille applicative (voir Design system > Coquille)
│   │   │   └── AppShell.tsx, Sidebar.tsx, Topbar.tsx, nav.ts, actions.ts
│   │   ├── tresorerie/             # Domaine Trésorerie, réutilisé sur plusieurs écrans
│   │   │   ├── demandeStatut.ts      # STATUT_DEMANDE_BADGE_VARIANT / _LABEL (mapping Badge partagé)
│   │   │   ├── DemandeHistorique.tsx  # Historique générique d'une Demande (Server Component autonome)
│   │   │   ├── justification.ts       # JUSTIFICATION_LABEL / _OPTIONS (TypeJustification)
│   │   │   └── RegularisationSummary.tsx # Décaissé/dépenses/retours/écart (Finance ET Collaborateur)
│   │   # À venir (dev #2) : ReglementCard.tsx, etc. (les formulaires restent
│   │   # colocalisés à leur page tant qu'une seule route les utilise).
│   ├── lib/                       # Utilitaires, auth, prisma, helpers
│   │   ├── auth.ts                  # Config Auth.js + contrat getSession()/hasPermission()/isAdmin()/getAccessibleModules()
│   │   ├── prisma.ts                # Singleton PrismaClient (driver adapter pg)
│   │   ├── reference.ts             # generateDemandeReference() : référence lisible "DEM-2026-000123"
│   │   ├── tresorerie.ts            # getTotalRegle/getResteARegler/getSoldeCaisse/getEcart...
│   │   ├── dashboardFinance.ts      # getDemandesADecaisser/getDecaissementsARegulariser/getRetoursEnAttente
│   │   ├── reporting.ts             # Filtres + requêtes du reporting, partagées écran/export (Ticket 10)
│   │   ├── pdf/
│   │   │   └── ReceiptDocument.tsx    # Gabarit @react-pdf/renderer du reçu de règlement (Ticket 9)
│   │   ├── validation.ts            # ActionState, fieldErrorsFromZod (pattern Server Action + zod)
│   │   └── hooks/
│   │       └── useActionFeedback.ts   # Relie un ActionState à un toast sonner
│   ├── types/
│   │   └── next-auth.d.ts           # Augmentation des types Session/User/JWT d'Auth.js
│   └── generated/
│       └── prisma/                  # Client Prisma généré (ne pas éditer, ne pas committer de logique ici)
├── public/                        # Assets statiques
│   └── logo-sim-blanc.webp          # Logo SIM Assurances, version blanche (fonds foncés uniquement)
└── package.json
```

## Conventions de code

- **Nommage des fichiers** :
  - Composants React : `PascalCase.tsx` (ex: `DemandeForm.tsx`, `Button.tsx`).
  - Fichiers utilitaires / non-composants : `camelCase.ts` (ex: `formatCurrency.ts`, `useActionFeedback.ts`).
  - Dossiers multi-mots : `kebab-case` (ex: `ui-preview`, à l'exception des
    groupes de routes App Router qui suivent la convention Next.js `(nom)`).
- **Domaine métier en français** : les modèles Prisma, les clés de
  permissions (`treso.valider_demande`) et les libellés utilisateur restent
  en français, cohérent avec le métier (SIM Assurances). Le code
  (variables, fonctions, commentaires techniques) peut être en français ou
  anglais selon le fichier existant — rester cohérent avec le fichier édité.
- **Accès Prisma** : toujours passer par le singleton `@/lib/prisma`
  (jamais `new PrismaClient()` ailleurs), pour éviter la multiplication des
  pools de connexions en dev (hot-reload).
- **Import du client Prisma généré** : `@/generated/prisma/client` (alias
  `@/*` → `./src/*` défini dans `tsconfig.json`). Le dossier généré n'a pas
  de `package.json`/`index.ts` : toujours importer depuis `client.ts`
  explicitement.
- **Auth / permissions** : ne jamais dupliquer la logique de vérification
  des droits. Toute page/route/action qui doit être protégée appelle
  `getSession()` puis `hasPermission(session, "cle.permission")` depuis
  `@/lib/auth`.
- **Import des composants UI** : passer par le barrel
  `import { Button, Input, ... } from "@/components/ui"` plutôt que par des
  chemins profonds (`@/components/ui/Button`), sauf cas de tree-shaking
  particulier.

### Où placer un nouveau composant

| Le composant... | va dans... | exemple |
|---|---|---|
| ne connaît aucune notion métier, réutilisable dans n'importe quelle app (bouton, champ, tableau générique) | `src/components/ui/` | `Modal.tsx`, `Tabs.tsx` |
| est spécifique à un domaine métier (Trésorerie, Admin...) mais réutilisé sur plusieurs écrans de ce domaine | `src/components/<domaine>/` (créer le dossier au besoin) | `src/components/tresorerie/DemandeForm.tsx` |
| n'est utilisé que par une seule page | à côté de la page, dans le dossier de la route | `src/app/(treso)/demandes/[id]/DemandeDetail.tsx` |

Règle simple : si tu hésites entre `ui/` et un dossier métier, demande-toi
si le composant aurait un sens dans une application sans lien avec les
assurances. Si oui → `ui/`. Si non → dossier de domaine.

## Design system & composants UI

Les tokens de couleur et la police sont définis une seule fois dans
[src/app/globals.css](src/app/globals.css) et exposés comme classes
Tailwind. **Ne jamais coder une couleur en dur dans un composant**
(`bg-blue-600`, `#004B9C`...) — passer par ces tokens pour que toute
évolution de palette se fasse à un seul endroit. Pas de mode sombre pour
l'instant.

Une page de démonstration montre tous les composants, la palette et la
typographie avec des exemples concrets : voir
[Page de démo UI](#page-de-démo-ui) plus bas.

### Palette officielle SIM Assurances

Couleurs de la charte graphique, disponibles telles quelles via
`bg-sim-blue-dark`, `text-sim-red`, etc. :

| Token Tailwind | Hex | Usage charte |
|---|---|---|
| `sim-blue-dark` | `#004B9C` | Couleur principale |
| `sim-blue-light` | `#51AEE2` | Couleur secondaire |
| `sim-red` | `#FE0101` | État "Dommage" / erreur |
| `sim-yellow` | `#FDF20E` | État "Santé" / attention |
| `sim-orange` | `#F16622` | État "Accident" / avertissement |

**Ces couleurs brutes sont réservées aux aplats et accents non-textuels**
(fonds pleins comme l'en-tête du portail, bordures, éléments décoratifs) —
voir la note d'accessibilité ci-dessous avant de les utiliser pour du texte.

Pour l'UI (boutons, badges, messages d'état), utiliser les **tokens
sémantiques**, qui dérivent des couleurs officielles :

| Token | Dérivé de | Usage |
|---|---|---|
| `bg-primary` / `text-primary-foreground` | sim-blue-dark (identique) | Bouton principal, en-tête du portail |
| `bg-danger` / `text-danger` | sim-red (assombri) | Bouton danger, erreurs, badge REJETEE |
| `text-warning` + `bg-warning-bg` | sim-orange (assombri) | Badge d'avertissement (ex: EN_ATTENTE) |
| `text-info` + `bg-info-bg` | sim-blue-light (assombri) | Badge d'information (ex: CAISSE) |
| `text-success` + `bg-success-bg` | vert (hors charte, voir note) | Badge de succès (ex: VALIDEE) |

**Note accessibilité (WCAG AA, 4.5:1 minimum) :** les couleurs officielles
`sim-red` et `sim-orange` n'atteignent que 4.02:1 et 3.15:1 avec du texte
blanc, et `sim-blue-light` seulement 2.47:1 — toutes en dessous du seuil
AA. Les tokens sémantiques (`danger`, `warning`, `info`) utilisent donc une
teinte assombrie de la même couleur (même teinte/saturation, luminosité
réduite) qui passe AA (`danger` 5.27:1, `warning` 6.66:1, `info` >4.5:1),
sans changer l'identité perçue. `sim-yellow` (Santé) n'a pas d'équivalent
sémantique : à 1.17:1 avec du blanc et illisible même en texte sombre sur
fond clair, elle ne doit être utilisée qu'en aplat avec du texte très
sombre — pas encore intégrée à un composant, à traiter au cas par cas si
un usage apparaît. Il n'existe pas de couleur "succès" dans la charte :
`success` reste un vert sobre choisi indépendamment, sans conflit avec les
couleurs officielles.

### Typographie

**Montserrat** est la police institutionnelle (titres et communication),
chargée via `next/font/google` dans
[src/app/layout.tsx](src/app/layout.tsx) et appliquée par défaut à tout le
projet (`font-sans`). Poids chargés : `font-normal` (400, texte courant),
`font-bold` (700, titres de section), `font-black` (900, gros titres). Ne
pas importer d'autre police pour du texte ou des titres.

Composants disponibles dans `src/components/ui/` (tous importables via
`@/components/ui`) :

- **Button** — variantes `primary` / `secondary` / `danger`, prop `loading`
  (affiche un spinner et désactive le bouton), prop `disabled` standard.
  ```tsx
  <Button variant="primary" loading={isPending}>Enregistrer</Button>
  ```
- **Input** / **Textarea** — champ texte / zone de texte avec `label`,
  `error` et `hint` optionnels, `required` pour l'astérisque. Composent
  `FormField` en interne.
  ```tsx
  <Input label="Description" required error={state.fieldErrors?.description} />
  <Textarea label="Commentaire" rows={4} hint="Optionnel" />
  ```
- **Select** — liste déroulante avec `options: {value, label}[]` et
  `placeholder` optionnel.
  ```tsx
  <Select
    label="Catégorie"
    placeholder="Choisir..."
    options={categories.map((c) => ({ value: c.id, label: c.label }))}
    error={state.fieldErrors?.categorieId}
  />
  ```
- **FormField** — wrapper label + champ + erreur. `Input`/`Textarea`/`Select`
  l'utilisent déjà en interne ; ne l'utiliser directement que pour un champ
  personnalisé (composant tiers, groupe de cases à cocher...).
  ```tsx
  <FormField label="Justificatif" htmlFor="piece" required error={error}>
    <CustomFileInput id="piece" />
  </FormField>
  ```
- **Badge** — étiquette de statut générique, variantes `neutral` / `info` /
  `success` / `warning` / `danger`. Ne connaît aucun enum métier : voir
  [Badges de statut métier](#badges-de-statut-métier) pour l'associer à
  `StatutDemande`/`ModeReglement`.
  ```tsx
  <Badge variant="success">Validée</Badge>
  ```
- **DataTable** — tableau générique, colonnes/lignes en props, tri basique
  par colonne (si `sortable: true` + `accessor` fournis sur la colonne).
  ```tsx
  <DataTable
    rowKey={(d) => d.id}
    columns={[
      { key: "reference", header: "Référence", sortable: true, accessor: (d) => d.reference },
      { key: "montant", header: "Montant", sortable: true, accessor: (d) => d.montant,
        render: (d) => formatCurrency(d.montant) },
      { key: "statut", header: "Statut", render: (d) => <Badge variant={statutVariant[d.statut]}>{d.statut}</Badge> },
    ]}
    data={demandes}
  />
  ```
- **PageHeader** — en-tête de page standard (titre, description optionnelle,
  zone d'actions à droite). À placer en haut de chaque écran.
  ```tsx
  <PageHeader
    title="Demandes"
    description="Suivi des demandes de dépense en cours"
    actions={<Button>Nouvelle demande</Button>}
  />
  ```

### Badges de statut métier

`Badge` reste générique à dessein (pas de dépendance aux enums Prisma).
Pour afficher un statut métier, mapper la valeur vers une variante via un
petit objet local **dans le composant qui affiche la donnée** :

```tsx
const statutBadgeVariant: Record<StatutDemande, BadgeVariant> = {
  EN_ATTENTE: "warning",
  VALIDEE: "success",
  REJETEE: "danger",
  CLOTUREE_TOTALE: "neutral",
  CLOTUREE_PARTIELLE: "info",
};

<Badge variant={statutBadgeVariant[demande.statut]}>{demande.statut}</Badge>
```

Cette convention est démontrée dans `src/app/(dev)/ui-preview/UiPreviewDemo.tsx`.

### Logo

[public/logo-sim-blanc.webp](public/logo-sim-blanc.webp) est la version
**blanche** du logo — à utiliser exclusivement sur fond foncé (typiquement
`bg-primary`, le bleu institutionnel). Utilisée dans l'en-tête du Socle
Portail ([src/app/(dashboard)/layout.tsx](<src/app/(dashboard)/layout.tsx>)).
Une version couleur pour fond clair sera fournie plus tard — ne pas poser
la version blanche sur un fond clair en attendant (illisible).

Respecter une zone de protection minimale autour du logo : aucun élément
(texte, icône, bordure) ne doit toucher ses bords. Dans l'en-tête existant,
cet espace est garanti par le padding du conteneur — reproduire le même
principe pour tout nouvel emplacement du logo plutôt que de le coller à un
bord ou à un autre élément.

## Toasts et gestion des erreurs

Le `<Toaster />` de [sonner](https://sonner.emilkowal.ski/) est monté une
fois pour toute l'application dans
[src/app/layout.tsx](src/app/layout.tsx) : n'importe quel Client Component
peut déclencher un toast sans provider supplémentaire.

### Depuis un Client Component

```tsx
"use client";
import { toast } from "sonner";

toast.success("Demande créée.");
toast.error("Une erreur est survenue.");
toast.info("Information.");
```

### Depuis une Server Action (formulaire)

Une Server Action ne peut pas appeler `toast()` directement (elle s'exécute
côté serveur, sans DOM). Le pattern standard du portail :

1. La Server Action retourne un `ActionState` (type défini dans
   [src/lib/validation.ts](src/lib/validation.ts)) — jamais une exception
   pour un cas métier attendu (validation invalide, etc.).
2. Le Client Component pilote le formulaire avec `useActionState` (React 19)
   et relie l'état obtenu à un toast via le hook `useActionFeedback`.
3. Les erreurs de champ (`fieldErrors`) sont passées directement à la prop
   `error` de `Input`/`Select`/`Textarea`.

```ts
// src/app/(treso)/demandes/actions.ts
"use server";
import { z } from "zod";
import { fieldErrorsFromZod, type ActionState } from "@/lib/validation";

const schema = z.object({
  description: z.string().min(3, "Description trop courte"),
  montant: z.coerce.number().positive("Montant invalide"),
});

export async function creerDemandeAction(
  _prevState: ActionState,
  formData: FormData
): Promise<ActionState> {
  const parsed = schema.safeParse({
    description: formData.get("description"),
    montant: formData.get("montant"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Formulaire invalide", fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  // ... écriture en base + historisation (HistoriqueEntry) ...

  return { status: "success", message: "Demande créée." };
}
```

```tsx
// src/app/(treso)/demandes/DemandeForm.tsx
"use client";
import { useActionState } from "react";
import { Button, Input } from "@/components/ui";
import { useActionFeedback } from "@/lib/hooks/useActionFeedback";
import { IDLE_ACTION_STATE } from "@/lib/validation";
import { creerDemandeAction } from "./actions";

export function DemandeForm() {
  const [state, formAction, isPending] = useActionState(creerDemandeAction, IDLE_ACTION_STATE);
  useActionFeedback(state);

  return (
    <form action={formAction} className="space-y-4">
      <Input
        name="description"
        label="Description"
        required
        error={state.status === "error" ? state.fieldErrors?.description : undefined}
      />
      <Input
        name="montant"
        label="Montant"
        type="number"
        required
        error={state.status === "error" ? state.fieldErrors?.montant : undefined}
      />
      <Button type="submit" loading={isPending}>Créer</Button>
    </form>
  );
}
```

Ce pattern complet (formulaire + Server Action + zod + toast + erreurs par
champ) est démontré de bout en bout dans la [page de démo UI](#page-de-démo-ui).

## Page de démo UI

[src/app/(dev)/ui-preview/page.tsx](<src/app/(dev)/ui-preview/page.tsx>)
(route `/ui-preview`, accessible sans connexion) affiche la palette
officielle, les graisses Montserrat, et tous les composants de
`src/components/ui` avec des exemples d'usage réels : variantes de Button,
Badges de statut, DataTable triable, déclenchement de toasts, et un
formulaire complet Server Action + zod + gestion d'erreurs par champ.

**C'est un outil de développement, pas un écran du produit.** À supprimer
(ou à protéger derrière une permission admin) avant mise en production.
Ne pas y référencer de vraies données métier.

## Règles métier impératives — Module Trésorerie

Ces règles sont non négociables et doivent guider toute implémentation
(UI, actions serveur, API) touchant aux demandes, règlements et à la caisse :

1. **La validation d'une demande est un verrouillage définitif.** Une fois
   `statut = VALIDEE`, la demande ne peut plus être modifiée dans son fond
   (montant, description, catégorie, objet, budget).
2. **Catégorie / objet / budget disponible ne sont modifiables que par le
   rôle Finance, et uniquement avant validation.** Après validation, plus
   aucune modification de ces champs, par personne.
3. **Un règlement en mode BANQUE n'impacte jamais la caisse.** Seuls les
   règlements en mode CAISSE alimentent le solde de caisse.
4. **Déclarer un retour ≠ réceptionner un retour.** Ce sont deux actions et
   deux acteurs distincts (`RetourCaisse.declarantId` /
   `RetourCaisse.receptionneParId`). **Seule la réception
   (`estReceptionne = true`) impacte réellement le solde de caisse** ; la
   déclaration seule ne fait qu'enregistrer une intention/justification.
5. **Toute correction est une annulation tracée, jamais une édition
   silencieuse.** Un règlement ou un retour erroné se corrige via
   `estAnnule` / `motifAnnulation` (ou équivalent), pas en réécrivant les
   valeurs existantes. L'historique doit rester intégralement reconstituable.
6. **Le solde de caisse n'est jamais saisi manuellement : il est toujours
   calculé** à partir des mouvements enregistrés dans `JournalCaisse`
   (règlements caisse confirmés, retours réceptionnés).
7. **Toute opération importante doit être historisée dans
   `HistoriqueEntry`** (création/validation/rejet de demande, règlement,
   déclaration/réception de retour, clôture, annulation...), avec l'auteur
   (`userId`) et un `detail` exploitable.


---

## Module Trésorerie — état actuel (Refonte V1 terminée)

Le Module Trésorerie a été entièrement réécrit selon le cahier des charges
« CAHIER DES CHARGES — V1 » (Phases A à H, toutes terminées) puis complété
par de nombreuses corrections/extensions ultérieures. Ce qui suit est
l'état **actuel** des règles ; l'historique complet de chaque phase, ticket
et audit est dans [CLAUDE_HISTORIQUE.md](CLAUDE_HISTORIQUE.md).

### Statut d'une demande (`StatutDemande`)

11 valeurs : `BROUILLON`, `EN_ATTENTE_VALIDATION`, `VALIDEE`,
`PARTIELLEMENT_VALIDEE`, `VALIDEE_NON_REGLEE`, `PARTIELLEMENT_REGLEE`,
`REGLEE`, `REJETEE`, `EN_ATTENTE_REGULARISATION`, `REGULARISEE`,
`CLOTUREE` (une seule valeur de clôture ; la distinction totale/partielle
vit uniquement dans `Demande.motifCloture`, jamais dans le statut).

**`calculerStatutDemande(demandeId)`** (`backend/src/tresorerie.ts`) est la
**seule** fonction qui fixe ce statut (aucune Server Action ne l'écrit à la
main) :

| Condition | Statut déduit |
|---|---|
| Statut actuel `REJETEE` ou `CLOTUREE` | inchangé (états terminaux) |
| `montantValide` nul ou 0 | `EN_ATTENTE_VALIDATION` |
| `0 < montantValide < montant demandé` | `PARTIELLEMENT_VALIDEE` |
| `montantValide === montant`, `getTotalRegle() === 0` | `VALIDEE_NON_REGLEE` |
| `montantValide === montant`, `0 < réglé < montantValide` | `PARTIELLEMENT_REGLEE` |
| `montantValide === montant`, `réglé >= montantValide` | `REGLEE` |

> **Demandes à articles (lot B, 2026-10-15)** : le statut se déduit des ARTICLES (`statutDepuisLignes`), voir « Lot B » plus bas — « En cours (x/n traités) »
> tant qu'un article attend, puis suivi du règlement sur le seul montant validé. Le tableau ci-dessus reste exact pour une demande SANS article.

`VALIDEE` n'est **plus jamais produit** par cette fonction (une validation
totale transite directement vers `VALIDEE_NON_REGLEE`) ; il reste dans
l'enum uniquement pour compatibilité historique. Comparaisons de montants
en centimes entiers (`Math.round(montant * 100)`), jamais en égalité
flottante directe.

### Validation

- **`validerTotalementAction(demandeId)`** — réservée à
  `EN_ATTENTE_VALIDATION`, `montantValide` = montant demandé en une fois.
- **`validerPartiellementAction(demandeId, montant)`** — réservée à
  `EN_ATTENTE_VALIDATION` ; un montant > montant demandé est **refusé**
  côté serveur (jamais plafonné silencieusement).
- **`validerComplementaireAction(demandeId, montant)`** — réservée à
  `PARTIELLEMENT_VALIDEE` ; le cumul ne peut jamais dépasser le montant
  demandé (refusé sinon). Refusée si `reliquatRejete` est déjà `true`.
- **`rejeterDemandeAction`** — réservée à `EN_ATTENTE_VALIDATION` (motif
  obligatoire, min 3 caractères). Une demande déjà `PARTIELLEMENT_VALIDEE`
  ne peut plus être rejetée dans son ensemble.
- **`rejeterReliquatAction(demandeId, motif)`** — réservée à
  `PARTIELLEMENT_VALIDEE`, une seule fois (`Demande.reliquatRejete`,
  `motifRejetReliquat`). N'affecte **jamais** `montantValide` ni `statut` —
  la part déjà validée reste acquise et suit son cours normal. Bloque
  ensuite toute nouvelle `validerComplementaireAction`.
- Permission unique pour valider/rejeter/rejeter le reliquat :
  `treso.valider_demande` (Finance ET DG).
- Aucune fonction de « dévalidation » n'existe nulle part dans le module.

### Règlement

- **`getResteARegler(demandeId)`** = `max(0, montantValide - getTotalRegle())`.
- **`peutEffectuerReglement(demandeId)`** = `montantValide > 0` **ET**
  `getResteARegler() > 0` **ET** statut ni `REJETEE` ni `CLOTUREE`. Un
  règlement est donc possible dès qu'un montant — même partiel — est
  validé, sans attendre la validation complémentaire du reliquat.
- `annulerReglementAction` n'utilise **pas** `peutEffectuerReglement` (sinon
  l'annulation du dernier règlement d'une demande `REGLEE` serait bloquée à
  tort) — seul contrôle : statut ni `CLOTUREE` ni `REJETEE`.
- Un règlement `BANQUE` n'impacte jamais `JournalCaisse` ; un règlement
  `CAISSE` confirmé crée une écriture `SORTIE`, son annulation une écriture
  `ENTREE` compensatoire (le grand livre n'est jamais réécrit ni supprimé).
- Permission : `treso.effectuer_reglement` (Finance uniquement).
- **Distincte de `treso.valider_demande` depuis l'origine** (jamais un
  seul droit couvrant les deux actions) — reconfirmé explicitement par la
  Tâche "Séparer 'valider' de 'régler/décaisser'" : un Responsable Finance
  peut déléguer `effectuer_reglement` seul, via `/delegations`, à un
  collaborateur qui ne pourra alors PAS valider de demande (vérifié en
  pratique, UI et requête réseau directe). Voir aussi "Aide-mémoire —
  permissions actuelles" pour un bug de garde d'accès trouvé et corrigé à
  cette occasion.

### Fonds remis / retour de caisse

- Un `RetourCaisse` contient une liste de `DepenseLigne` (montant, objet,
  date, nature, justification, commentaire obligatoire si
  `justification = SANS_PIECE`), jamais un montant agrégé unique.
- **`montantARetourner` est toujours CALCULÉ** (montant du règlement lié
  moins la somme des `DepenseLigne`), **jamais saisi** — même principe que
  `getSoldeCaisse()` : aucun solde financier n'est modifiable à la main.
- **Déclarer un retour ≠ réceptionner un retour.** Seule la réception
  (Finance, `estReceptionne = true`) crée une écriture `JournalCaisse`
  `ENTREE` et impacte le solde de caisse ; la déclaration seule n'écrit
  jamais dans `JournalCaisse`. **Ré-audité (Tâche "Le retour de caisse
  n'impacte la caisse qu'après validation Finance")** : `grep` exhaustif de
  tous les `journalCaisse.create` du projet confirme que seuls
  `reglementActions.ts` (règlement Caisse confirmé/annulé),
  `finance/retours/retourActions.ts` (`receptionnerRetourAction`) et
  `solde-ouverture/actions.ts` écrivent dans `JournalCaisse` —
  `creerRetourCaisseAction`/`modifierRetourCaisseAction` (déclaration/
  modification côté collaborateur) n'en créent aucune, confirmé aussi par
  un parcours réel (solde de caisse lu avant/après déclaration : inchangé ;
  avant/après réception : mis à jour exactement au moment de la réception).
  Aucun bug trouvé, aucun correctif nécessaire — le comportement était déjà
  conforme.
- Un retour non encore réceptionné peut être **modifié** par son déclarant
  original (`modifierRetourCaisseAction`, diff par id ligne par ligne),
  jamais après réception.
- **`getSoldeARegulariser(reglementId)`** = montant du règlement − dépenses
  déclarées − retours reçus, jamais plafonné à 0 (un résultat négatif
  signale une anomalie réelle).
- Un seul retour par règlement Caisse confirmé.
- **Solde à régulariser (`RegularisationSummary`/`getEcart`) — formule
  vérifiée conforme** à "Fonds remis − Dépenses justifiées − Dépenses non
  justifiées − Retours de caisse validés" : `ecart = decaisse -
  depensesDeclarees - retoursRecus`, où `getDepensesDeclarees` somme déjà
  **toutes** les `DepenseLigne` sans distinction de justification (donc
  justifiées + non justifiées combinées). Mathématiquement identique à
  soustraire les deux parts séparément (distributivité) — confirmé aussi
  bien par relecture du code que par un cas de test réel (Fonds remis
  100 000, dépense justifiée 30 000, dépense non justifiée 20 000, retour
  validé 50 000 → Solde à régulariser = 0). Aucun terme divergent trouvé,
  **aucune modification apportée à la formule elle-même**.

**Retour de caisse optionnel — pas de déclaration forcée de "zéro"** : un
collaborateur qui n'a rien à retourner ni à justifier n'a **aucune action
à effectuer**. La véritable source d'une ancienne impression d'obligation
n'était pas un blocage serveur (le circuit Finance "Retours en attente",
`RETOUR_EN_ATTENTE_WHERE`, a toujours ignoré les règlements sans
`RetourCaisse` — rien ne les y attend) mais le widget collaborateur "Mes
retours de caisse à déclarer", affiché en zone "À traiter" (teinte
`warning`) sur `tableau-de-bord/page.tsx` : reformulé en section séparée
« Retours de caisse (facultatif) », teinte neutre fixe, libellé "aucune
action requise si rien à signaler" — jamais dans la zone actionnable.
Même reformulation sur `demandes/retours-a-declarer/page.tsx` (titre et
description sans framing d'obligation).

- `creerRetourCaisseAction` accepte désormais un tableau de `DepenseLigne`
  **vide** (`lignesSchema` relâché de `.min(1)` à 0+) : un retour "tout
  l'argent, rien dépensé" est une déclaration valide.
- **Formulaire simplifié** (`RetourCaisseForm`, `mode="create"`
  uniquement) — deux champs, date + montant retourné, remplace par défaut
  le formulaire détaillé pour le cas courant. La portion **dépensée**
  (`montantReglement - montantRetourne`) n'est jamais perdue de la
  comptabilité : elle est transmise comme **une seule** `DepenseLigne`
  synthétique (`justification: SANS_PIECE`, commentaire explicite
  "Déclaration simplifiée...") — préserve à la fois le principe
  "`montantARetourner` toujours calculé, jamais saisi" et l'exactitude de
  la formule de Solde à régulariser (rien ne disparaît, une dépense non
  détaillée apparaît honnêtement comme "non justifiée", visible et
  flaggable par Finance). Si le montant retourné égale le montant du
  règlement (rien dépensé), aucune ligne n'est envoyée. Le formulaire
  détaillé (montant/objet/date/nature/justification/commentaire par ligne)
  reste disponible via un lien, pour qui veut réellement justifier
  précisément — le mode `"edit"` reste toujours détaillé (chaque ligne déjà
  en base porte sa propre date).
- **`RetourCaisse.dateRetour`** (`DateTime?`, nouvelle colonne, migration
  `20260913215246_retour_caisse_date_retour`) — renseignée uniquement par
  le formulaire simplifié (date unique du retour) ; `null` pour une
  déclaration détaillée, où chaque `DepenseLigne` porte déjà sa propre
  date. Réinitialisée à `null` par `modifierRetourCaisseAction` (modifier
  implique repasser en mode détaillé). Affichée ("Déclaration simplifiée
  — retour du...") sur `RetourCaisseRow`/`RetoursEnAttenteTable` quand
  non nulle.
- **Tension documentée** : simplifier à "date + montant" tout en
  conservant la déclaration des dépenses justifiées nécessaire à la
  formule de Solde à régulariser semblait a priori contradictoire —
  résolu en synthétisant une `DepenseLigne` unique côté serveur plutôt
  qu'en perdant l'information ; une vraie justification ligne par ligne
  précise reste possible via le formulaire détaillé, jamais retirée.

**Motif Finance sur dépense non justifiée** — `DepenseLigne.motifNonJustifie`
/ `motifNonJustifieParId` / `motifNonJustifieAt` (nouvelles colonnes,
migration `20260914071535_depense_ligne_motif_non_justifie`) : quand
Finance traite un retour et considère une ligne comme non justifiée, un
motif est **obligatoire** (min 3 caractères, refusé sinon côté serveur) et
tracé (`HistoriqueEntry`, action `marquage_non_justifie`).

- **`marquerDepenseNonJustifieeAction(depenseLigneId, motif)`**
  (`treso/finance/retours/retourActions.ts`) — réservée à
  `treso.receptionner_retour` (même permission que la réception
  elle-même). Applicable à une ligne quelle que soit sa justification
  actuelle (y compris déjà `SANS_PIECE` déclarée par le collaborateur —
  Finance peut alors simplement y ajouter son propre motif) : force
  `justification: "SANS_PIECE"` dans tous les cas, pour qu'elle apparaisse
  dans le suivi "Dépenses non justifiées" même si le collaborateur
  l'avait initialement déclarée avec pièce. Verrouillée dès que le retour
  est réceptionné (`estReceptionne`) — même principe que
  `modifierRetourCaisseAction`, aucune correction possible après réception.
- **Distinct de `DepenseLigne.commentaire`** : ce dernier reste la
  justification donnée par le COLLABORATEUR déclarant (déjà obligatoire de
  son côté si `justification = SANS_PIECE` dès la déclaration) —
  `motifNonJustifie` est la propre explication de FINANCE, jamais réécrite
  par le collaborateur, jamais confondue avec `commentaire`.
- UI : `RetoursEnAttenteTable.tsx` (finance/retours), petit formulaire
  inline par ligne ("Marquer non justifiée" → motif + Confirmer, même
  convention que `BudgetAlloueField.tsx`) ; motif déjà enregistré affiché
  en lecture seule ensuite. Colonne "Motif Finance" ajoutée aussi à
  `DepensesNonJustifieesTable.tsx` (écran de suivi dédié).
- Cette action ajoute une **18ᵉ relation directe vers `User`**
  (`motifNonJustifieParId`) — `supprimerUtilisateurAction` (admin/users)
  mise à jour en conséquence (comptage `depenseLigne.count({ where:
  { motifNonJustifieParId: userId } })`), l'ancienne note documentant
  "DepenseLigne n'a aucune relation directe vers User" n'est donc plus
  valable pour ce champ précis (toujours vraie pour le reste de
  `DepenseLigne`, couverte transitivement via `RetourCaisse`/`Demande`).

### Lot de retours Finance (libellés, retours multiples, Voir/Réceptionner, Assistant, réouverture exceptionnelle, pièces jointes)

Six tâches distinctes traitées ensemble, chacune diagnostiquée avant
implémentation.

#### 1. Libellés et validations sur le formulaire de retour

- **"Montant retourné" → "Montant à retourner"** (`RetourCaisseForm.tsx`,
  formulaire simplifié Collaborateur) — **diagnostic** : le libellé exact
  en base n'était pas "Montant" (comme le signalement le supposait) mais
  déjà "Montant retourné" ; le champ visé ne faisant aucun doute (seul
  champ de saisie du montant retourné par le Collaborateur), renommé
  directement vers le libellé cible sans autre clarification nécessaire.
  Le "Montant" du formulaire DÉTAILLÉ (montant d'une LIGNE de dépense,
  concept différent) n'a volontairement pas été touché.
- **"Total déclaré" → "Total dépensé"** — deux occurrences exactes
  trouvées et renommées (`RetourCaisseRow.tsx` côté Collaborateur,
  `RetoursEnAttenteTable.tsx`/l'écran de détail côté Finance) ; "Restant à
  régulariser"/"Montant réglé (Caisse)" et libellés voisins non touchés
  (n'existaient d'ailleurs pas sous ces noms exacts dans ces écrans).
- **`getDateDernierReglementConfirme(demandeId)`** (nouvelle,
  `tresorerie.ts`) — date du règlement CONFIRMÉ le plus récent (tout mode
  confondu) d'une demande, `null` si aucun. Sert de plancher à la date de
  retour du formulaire SIMPLIFIÉ uniquement (`dateRetour`, comparée en
  granularité JOUR — un retour posé le même jour calendaire que la
  confirmation reste valide) : contrainte `min` côté client (`RetourCaisseForm`)
  ET revérifiée côté serveur (`creerRetourCaisseAction`), message précis
  citant la date en cause. **Scope volontairement limité** au formulaire
  simplifié (seul visé par le signalement) — les dates par ligne du
  formulaire détaillé, et les lignes de `declarerRetourAssistantAction`
  (voir plus bas), n'ont pas reçu cette contrainte.

#### 2. Retours multiples autorisés sur une même demande

**Diagnostic** : `creerRetourCaisseAction` bloquait tout nouveau retour
dès qu'`UN` retour existait déjà sur le règlement (`reglement.retours.length
> 0`), reçu ou non — c'est ce contrôle, pas une limite par demande, qui a
été retiré. `getDepensesDeclarees`/`getRetoursRecus`/`getEcart`/
`getSoldesARegulariserParReglements` sommaient déjà correctement sur TOUS
les `RetourCaisse` d'une demande/d'un règlement (`aggregate`/`findMany`
sans limite à un seul) — **aucune de ces fonctions n'a eu besoin d'être
modifiée pour le cumul**, seul le calcul du `montantARetourner` de CHAQUE
retour individuel devait changer pour rester correct en présence de
plusieurs retours.

- **Règle retenue** : jamais deux retours **EN ATTENTE** simultanément sur
  le même règlement (ambiguïté sur lequel réceptionner) — un nouveau
  retour redevient possible dès que le précédent est réceptionné (exactement
  le scénario nommé : "même après qu'un précédent a déjà été
  réceptionné"). Vérifié : un 2ᵉ retour tenté PENDANT que le 1ᵉʳ est encore
  en attente → refusé ; une fois le 1ᵉʳ réceptionné → accepté.
- **`calculerMontantARetournerNet`** (nouvelle, `tresorerie.ts`) —
  généralise l'ancienne formule à un seul retour
  (`max(0, montant du règlement - dépenses déclarées)`, qui reste le
  résultat exact quand aucun autre retour n'existe encore, comportement
  **strictement inchangé** pour le cas courant) : le "restant" disponible
  pour un NOUVEAU retour est le montant du règlement moins ce que les
  AUTRES retours ont déjà consommé — leurs dépenses déclarées (comptées
  qu'ils soient réceptionnés ou non, une dépense déclarée reste déclarée)
  PLUS le montant déjà effectivement RENDU par ceux d'entre eux
  réceptionnés (jamais un retour encore en attente, cet argent n'a pas
  matériellement bougé). Réutilisée par `creerRetourCaisseAction`,
  `modifierRetourCaisseAction` (avec `excludeRetourId`, pour ne jamais
  compter ses propres anciennes lignes comme celles d'un autre retour) et
  `declarerRetourAssistantAction` (voir Tâche 4) — **une seule formule**,
  jamais un second calcul divergent.
- **Conséquence mathématique assumée** : une fois qu'un premier retour a
  intégralement "résolu" le montant du règlement (dépenses + montant
  réceptionné = montant du règlement, par construction), un retour
  SUIVANT sur ce même règlement a par nature un "restant" nul — son
  `montantARetourner` sera donc `0`, et ses dépenses viennent uniquement
  s'AJOUTER au total déjà déclaré (visible sur "Solde à régulariser", qui
  peut alors devenir négatif — signal d'anomalie déjà existant et
  documenté, jamais plafonné). Comportement voulu, pas une limitation :
  un retour complémentaire sert à documenter/corriger la répartition
  justifiée/non justifiée, pas à faire réapparaître de l'argent physique
  qui n'existe plus dans le règlement d'origine.
- **`RetoursCaisseSection`/`RetourCaisseRow`** (Collaborateur) —
  affichent désormais TOUS les retours d'un règlement (`retours: RetourData[]`,
  plus `retour: ... | null` unique) : chaque retour existant garde son
  propre bloc détail + son propre bouton "Modifier" (réservé au déclarant
  original, non réceptionné) ; le bouton de déclaration change de libellé
  ("Déclarer un retour de caisse" / "Déclarer un nouveau retour de
  caisse") selon qu'il en existe déjà ou non, et disparaît tant qu'un
  retour reste en attente.
- **Vérifications, parcours réel (comptes de test, rejeu réseau direct
  des Server Actions)** : retour #1 (60 000 FCFA dépensés sur un règlement
  de 100 000, 40 000 FCFA à retourner) créé puis réceptionné par
  l'Assistant Finance ; retour #2 (20 000 FCFA de dépense additionnelle)
  refusé tant que le #1 restait en attente, accepté après sa réception
  (`montantARetourner` alors `0`, conforme à la formule) ; cumul recoupé
  en base : dépenses totales = 60 000+20 000 = 80 000 FCFA, retours reçus
  = 40 000+0 = 40 000 FCFA — exactement la somme des deux retours,
  jamais seulement le dernier.

#### 3. Écran "Voir" avant "Réceptionner" (Finance/Assistant)

- **`RetoursEnAttenteTable.tsx`** — la colonne "Détail des dépenses"
  redevient un simple résumé de LECTURE (plus de `MarquerNonJustifiee`
  inline) ; la colonne "Actions" ne propose plus que "Voir" (`<Link>` vers
  `/treso/finance/retours/[id]`, même convention que "Traiter" sur
  `DemandesACategoriserTable.tsx`) — "La liste garde 'Voir' comme SEULE
  action directe" (consigne explicite), donc "Marquer non justifiée" a
  aussi été retirée de la liste, pas seulement "Réceptionner".
- **`/treso/finance/retours/[id]/page.tsx`** (nouvelle) — détail complet
  d'un retour (règlement d'origine, total dépensé, à retourner, non
  justifié, chaque `DepenseLigne` avec pièce jointe téléchargeable) ; le
  bouton **"Réceptionner"** (`ReceptionnerAction.tsx`, Client) et l'action
  **"Marquer non justifiée"** (`MarquerNonJustifiee`, réutilisée telle
  quelle) vivent désormais UNIQUEMENT ici. Même garde d'accès que la liste
  (`treso.receptionner_retour` complet, `treso.valider_demande` lecture
  seule avec bannière) — jamais un contrôle dupliqué différemment.
  Fonctionne aussi bien pour un retour Collaborateur classique que pour un
  retour créé par l'Assistant Finance (Tâches 4/5 ci-dessous), y compris
  sur une demande `CLOTUREE` (badges "Assistant Finance"/"Réouverture
  exceptionnelle" affichés le cas échéant) — c'est
  `receptionnerRetourAction` elle-même qui autorise ou refuse selon le
  contexte, jamais une condition dupliquée sur cette page.
- **Vérifications, parcours réel** : liste confirmée sans bouton
  "Réceptionner" ni "Marquer non justifiée" directs (0 occurrence) ; clic
  "Voir" → détail complet affiché (règlement, dépenses, "Total dépensé") ;
  "Réceptionner" depuis le détail fonctionne (retour passe à
  `estReceptionne: true`, confirmé en base et à l'écran).

#### 4. L'Assistant Finance déclare les dépenses sur toute demande, retour ou pas

**Diagnostic** : `marquerDepenseNonJustifieeAction` et la synthèse
automatique en ligne `SANS_PIECE` (formulaire simplifié Collaborateur)
existaient déjà, mais uniquement pour RECLASSIFIER une ligne déjà
déclarée par le collaborateur — rien ne permettait à Finance de créer
elle-même la déclaration initiale en l'absence totale de retour soumis.

- **`declarerRetourAssistantAction(reglementId, lignes, motifReouverture?)`**
  (nouvelle, `treso/finance/retours/retourActions.ts`) — réservée à
  `treso.receptionner_retour`. Réutilise directement `DepenseLigne` (même
  table, mêmes colonnes que le formulaire Collaborateur — schéma de
  validation dupliqué à dessein dans ce fichier plutôt qu'importé du
  fichier Collaborateur, pour garder les deux domaines de permission
  physiquement séparés) : montant/objet/date/nature/justification/
  commentaire/pièce jointe par ligne, motif obligatoire si `SANS_PIECE`
  (même contrainte que le formulaire détaillé du Collaborateur).
- **Ne réceptionne JAMAIS automatiquement** — crée le retour
  `estReceptionne: false`, exactement comme une déclaration normale ;
  la réception reste une action séparée
  (`receptionnerRetourAction`, inchangée). Décision délibérée : même la
  règle impérative "Déclarer un retour ≠ réceptionner un retour, deux
  actions et deux acteurs distincts" reste respectée AU NIVEAU DE
  L'ACTION (deux clics, deux écrans) même quand c'est le même Assistant
  qui se substitue au collaborateur absent pour les deux étapes — jamais
  fusionnées en une seule pour ce cas exceptionnel.
- **`RetourCaisse.creeParAssistant`** (nouveau champ, migration
  `20260922150935_retours_multiples_assistant_reouverture_exceptionnelle`) —
  `true` uniquement pour un retour créé par cette action (`declarantId`
  porte alors l'id de l'Assistant, pas du collaborateur) ; affiché comme
  badge informatif partout où un retour est listé (liste, détail, écran
  Collaborateur), jamais une condition de calcul.
- **Interface** : `RetoursCaisseFinanceSection.tsx` (nouvelle, affichée
  sur `treso/finance/demandes/[id]/page.tsx` pour TOUT statut de demande,
  y compris `CLOTUREE` — voir Tâche 5) liste, pour chaque règlement Caisse
  confirmé, ses retours existants (lien "Voir le détail") puis, si
  `treso.receptionner_retour` ET qu'aucun retour n'est déjà en attente sur
  ce règlement, le déclencheur "Aucun retour du collaborateur — déclarer
  les dépenses" (`RetourAssistantTrigger.tsx` → `DeclarerRetourAssistantForm.tsx`,
  même structure de lignes dynamiques que `RetourCaisseForm.tsx` détaillé,
  réutilise `PieceJointeUpload`). Historique : action `declaration_retour_assistant`
  (`ACTION_LABELS`, `DemandeHistorique.tsx`) — volontairement VISIBLE au
  Collaborateur (comme `declaration_retour`/`reception_retour`), jamais
  dans `ACTIONS_GESTION_INTERNE` : c'est une information sur SON ARGENT,
  pas une donnée de gestion interne à masquer.
- **Vérifications, parcours réel + rejeu réseau (comptes de test)** :
  demande réglée sans aucun retour soumis → Assistant Finance déclare via
  le vrai formulaire (upload réel d'une pièce jointe pour une ligne
  justifiée, motif obligatoire pour une ligne `SANS_PIECE`) → retour créé
  avec `creeParAssistant: true`, confirmé en base ; réceptionné avec
  succès depuis l'écran de détail (Tâche 3). Responsable Finance : ne voit
  pas le déclencheur sur son propre écran (permission absente), rejeu
  réseau direct de `declarerRetourAssistantAction` refusé
  (`"Action non autorisée."`). DG : refusé de la même façon.

#### 5. Réouverture exceptionnelle post-clôture pour retour de caisse oublié

Réutilise intégralement le mécanisme de la Tâche 4 (même action, même
formulaire) — la seule différence est le statut de la demande au moment
de l'appel.

- **`RetourCaisse.motifReouvertureExceptionnelle`** (nouveau champ,
  même migration que ci-dessus) — `null` pour tout retour normal (déclaré
  par le collaborateur, ou par l'Assistant sur une demande NON clôturée).
  `declarerRetourAssistantAction` exige ce motif (min **10 caractères**,
  plus strict que le motif de rejet habituel — 3 caractères ailleurs dans
  le module — vu la gravité de rouvrir un dossier clôturé) **uniquement**
  si `demande.statut === "CLOTUREE"` au moment de l'appel ; sinon jamais
  demandé. Historique : action DISTINCTE `reouverture_exceptionnelle_retour`
  (jamais confondue avec `declaration_retour_assistant` ni
  `declaration_retour`), également visible au Collaborateur.
- **`receptionnerRetourAction`** — sa garde `demande.statut === "CLOTUREE"`
  refuse désormais **SAUF** si `retour.motifReouvertureExceptionnelle`
  n'est pas `null` : la SEULE porte de sortie de ce verrou, et elle ne
  s'ouvre que pour CE retour précis (un `RetourCaisse` normal sur la même
  demande resterait, lui, bloqué si jamais il existait — cas impossible en
  pratique puisque `creerRetourCaisseAction` bloque déjà toute nouvelle
  déclaration Collaborateur sur une demande `CLOTUREE`).
- **Aucune autre action n'est réactivée** — `validerLignesAction`,
  `categoriserLigneAction`, `creerReglementAction`, `cloturerDemandeAction`
  n'ont reçu AUCUNE modification : leurs propres gardes de statut
  (déjà existantes, jamais touchées par cette tâche) continuent de tout
  refuser sur une demande `CLOTUREE`, motif de réouverture ou non. Le
  statut de la demande lui-même (`Demande.statut`) n'est jamais modifié
  par cette exception — reste strictement `CLOTUREE` avant, pendant et
  après, à l'affichage comme en base.
- **Vérifications, parcours réel + rejeu réseau (demande de test menée
  jusqu'à `CLOTUREE`)** :
  - Déclaration sans motif → refusée (validation zod).
  - Déclaration avec un motif de 5 caractères → refusée
    ("10 caractères minimum").
  - Déclaration avec un motif valide (une phrase complète) → acceptée,
    `motifReouvertureExceptionnelle` renseigné en base.
  - Statut de la demande confirmé `CLOTUREE` avant/après la déclaration
    (base ET affichage), jamais réapparue dans "Demandes en attente" ni
    "Retours en attente" (exclue par `RETOUR_EN_ATTENTE_WHERE`, qui filtre
    déjà les demandes `CLOTUREE` — c'est justement pourquoi cette
    réception ne pouvait se faire que depuis l'écran de détail de la
    demande/du retour, jamais depuis la liste générale).
  - Réception réussie malgré le statut `CLOTUREE` (badge "Réouverture
    exceptionnelle" visible sur l'écran de détail du retour).
  - Rejeu réseau direct de `validerLignesAction`, `categoriserLigneAction`
    et `creerReglementAction` sur cette même demande, APRÈS la réouverture
    exceptionnelle → les trois toujours refusées, chacune pour sa propre
    raison déjà existante (permission/statut de ligne déjà décidée/aucun
    montant restant à régler) — confirme qu'aucune de ces actions n'a été
    réactivée par cette tâche.

#### 6. Visibilité des pièces jointes pour le Collaborateur

Conséquence directe de la Tâche 2 (`RetoursCaisseSection` affichant
désormais TOUS les retours d'un règlement, y compris ceux créés par
l'Assistant Finance) : **aucun changement de code séparé n'a été
nécessaire** — `DetailDepenses` affichait déjà, sans condition, le lien
"Télécharger la pièce jointe" pour toute `DepenseLigne` qui en possède
une, et `GET /api/treso/pieces-jointes/[id]` autorisait déjà le créateur
de la demande (voir "Pièce jointe (fonctionnelle)") — jamais de logique
spécifique au déclarant de la ligne. Le lien est donc automatiquement
apparu, en lecture seule (aucune action de modification/suppression n'a
jamais existé sur cet écran Collaborateur), dès que la Tâche 2 a cessé de
limiter l'affichage à `retours[0]`.

**Vérification, parcours réel avec upload de fichier réel** : Assistant
Finance déclare une dépense justifiée avec une pièce jointe réellement
uploadée (formulaire réel, `PieceJointeUpload`) → réceptionnée → le
Collaborateur, sur `/treso/demandes/[id]`, voit la ligne de dépense ET le
lien "Télécharger la pièce jointe" → téléchargement réel effectué avec
succès (`200`, contenu du fichier correctement servi).

#### Vérifications transverses et nettoyage

- Aucune régression : dashboard Finance, "Retours en attente", reporting,
  "À décaisser", "Toutes les demandes" tous chargés avec succès (200,
  aucune erreur JS non interceptée) après l'ensemble des changements.
- 5 demandes de test (+ règlements, retours, lignes de dépense, pièces
  jointes, historique) créées pour l'occasion, supprimées après
  vérification. **Piège rencontré pendant le nettoyage, même leçon déjà
  documentée dans ce fichier** ("toujours annuler un règlement confirmé
  AVANT de supprimer la Demande/le Reglement sous-jacents") : les
  règlements de test ayant été créés directement en base (`estConfirme:
  true`, sans passer par `confirmerReglementAction`) pour accélérer la
  mise en place, aucune écriture `JournalCaisse` `SORTIE` ne leur
  correspondait — mais les RÉCEPTIONS de retours, elles, passaient bien
  par la vraie `receptionnerRetourAction` et ont donc créé de vraies
  écritures `JournalCaisse` `ENTREE` (80 000 FCFA au total, sur plusieurs
  écritures). Repéré en comparant le solde de caisse avant/après
  nettoyage plutôt que supposé correct ; corrigé en supprimant
  explicitement, par `demandeId`, toutes les écritures `JournalCaisse`
  liées aux demandes de test avant de supprimer ces dernières — solde de
  caisse revérifié cohérent (diminution exactement égale au total des
  écritures retirées).
- `tsc --noEmit`, `eslint` et `next build` (66 routes, dont la nouvelle
  `/treso/finance/retours/[id]`) passent sans erreur avant et après
  nettoyage. Route de diagnostic temporaire et scripts de vérification
  supprimés après usage ; dépendance `playwright` désinstallée
  (`--no-save`, jamais ajoutée à `package.json`/au lockfile).

#### Retirer la saisie de justification par le Collaborateur

Règle produit explicite : le Collaborateur ne doit **jamais** saisir
lui-même motif, justification ou pièce jointe sur un retour de caisse —
uniquement date et montant. Toute classification (justifié/non justifié,
motif, pièce jointe) reste exclusivement l'action de l'Assistant Finance,
qu'un vrai retour existe ou non (voir "L'Assistant Finance déclare les
dépenses..." ci-dessus).

**Diagnostic : le chemin détaillé existait encore, "formulaire simplifié"
n'était qu'un défaut, pas la seule option.** `RetourCaisseForm.tsx`
proposait toujours, en plus des deux champs date/montant, un lien "→
formulaire détaillé" (mode `create`) rouvrant plusieurs lignes de dépense
avec objet/justification/commentaire/pièce jointe SAISIS PAR LE
COLLABORATEUR LUI-MÊME — chemin déjà documenté dans ce fichier comme
"reste disponible... pour qui veut réellement justifier précisément" au
moment de sa création, avant que la présente règle produit ne soit
énoncée. Le mode `edit` ("Modifier" un retour pas encore réceptionné)
était, lui, TOUJOURS détaillé, sans même de mode simple.

**Corrigé — retiré de l'interface ET du type accepté par la Server Action,
pas seulement masqué** : `creerRetourCaisseAction`/`modifierRetourCaisseAction`
(`treso/demandes/[id]/retourActions.ts`) ont vu leur signature RÉDUITE de
`(reglementId, lignes: LigneDepenseInput[], dateRetour?)` à
`(reglementId, montantRetourne: number, dateRetour: string)` — le
paramètre `lignes` (objet/justification/commentaire/pièceJointeUrl
arbitraires) a été supprimé PUREMENT ET SIMPLEMENT, pas seulement ignoré :
un rejeu réseau direct ne peut plus techniquement transmettre de
justification, quel que soit le contournement de l'UI tenté. Le type
`LigneDepenseInput`/le schéma `ligneDepenseSchema` (détaillés) ont été
supprimés du fichier — plus aucune trace de saisie détaillée côté
Collaborateur.

- **`construireLigneSynthetique(montantDepense, date)`** (nouvelle,
  serveur) — génère la SEULE ligne `DepenseLigne` désormais possible pour
  un retour Collaborateur : toujours `justification: "SANS_PIECE"`,
  commentaire fixe ("Déclaration simplifiée..."), jamais de pièce jointe —
  aucune de ces valeurs n'est plus jamais lue depuis une entrée client.
  Réutilisée à l'identique par `creerRetourCaisseAction` et
  `modifierRetourCaisseAction`.
- **`RetourCaisseForm.tsx`** — réécrit : plus de `formeSimple`/toggle,
  plus de lien "formulaire détaillé", plus d'import de `Select`/`Textarea`/
  `PieceJointeUpload`/`JUSTIFICATION_OPTIONS`. Le mode `edit` (bouton
  "Modifier" d'un retour Collaborateur pas encore réceptionné) utilise
  désormais EXACTEMENT le même formulaire simple (date + montant),
  préremplis depuis `retour.dateRetour`/`retour.montantARetourner` — plus
  jamais l'ancien éditeur multi-lignes.
- **Conséquence assumée sur `modifierRetourCaisseAction`** : puisque le
  Collaborateur ne peut plus produire qu'une seule ligne synthétique,
  l'ancien diff "par id" (préservant une ligne inchangée et sa pièce
  jointe) n'a plus de sens — remplacé par un remplacement INTÉGRAL des
  lignes existantes à chaque modification. Un éventuel retour créé AVANT
  cette tâche via l'ancien formulaire détaillé (plusieurs lignes, pièces
  jointes) perdrait ce détail à la première modification suivante — aucun
  cas de ce type trouvé en pratique (voir vérifications), comportement
  documenté ici si le cas se présentait.
- **`RetourCaisseRow.tsx`** — le "Total dépensé" affiché reste inchangé
  (dérivé des `DepenseLigne` réellement en base, jamais du formulaire) ;
  seul le point d'entrée d'édition a changé de props
  (`montantRetourneInitial`/`dateRetourInitiale` au lieu de
  `lignesInitiales`).
- **Aucun changement côté Assistant Finance** — `declarerRetourAssistantAction`/
  `marquerDepenseNonJustifieeAction` (`treso/finance/retours/retourActions.ts`)
  restent la SEULE voie de classification, avec leur capacité intacte
  (objet/justification/commentaire/pièce jointe, y compris en l'absence de
  tout retour Collaborateur) — ce sont des fichiers/permissions
  entièrement distincts (`treso.receptionner_retour`, jamais
  `treso.declarer_retour`), non touchés par cette tâche.

**Vérifications, parcours réel (comptes de test réels, inspection précise
du DOM — pas un simple test de présence de mot dans la page, un contrôle
`querySelector` par type de champ)** :
- Formulaire de déclaration Collaborateur : exactement 2 champs visibles
  (Date du retour, Montant à retourner), **0 `<select>`, 0 `<textarea>`,
  0 `<input type="file">`** — confirmé par comptage direct des éléments du
  DOM, pas par recherche de texte (un premier essai de vérification par
  mot-clé a produit de faux positifs à cause du propre texte explicatif du
  formulaire — "qui se chargera elle-même de le classer... pièce jointe,
  motif" — corrigé en comptant les éléments de formulaire réels).
- Retour déclaré (montant partiel retourné) → recoupé en base : **une
  seule** `DepenseLigne`, `justification: "SANS_PIECE"`, commentaire fixe
  généré par le serveur — jamais un choix transmis par le client.
- Assistant Finance : retour bien visible dans "Retours en attente",
  "Marquer non justifiée" fonctionnelle sur la ligne synthétique,
  réception réussie ; déclencheur "Aucun retour du collaborateur —
  déclarer les dépenses" toujours disponible sur l'écran Finance (capacité
  de classification intacte, y compris après réception du retour
  Collaborateur — s'applique alors à un ÉVENTUEL futur règlement/retour,
  pas de régression).
- Collaborateur : après réception par l'Assistant, le retour s'affiche en
  lecture seule ("Réceptionné") sur son écran, sans aucun bouton "Marquer
  non justifiée" ni autre action de classification — confirmé par
  comptage (0 occurrence).
- `tsc --noEmit`, `eslint` et `next build` passent sans erreur.

### L'Assistant Finance détaille réellement le retour (remplace le générique) + signalement d'erreur par le Collaborateur

Trois tâches liées, traitées ensemble : la ligne `DepenseLigne` générique
("Dépenses non détaillées", `SANS_PIECE`) produite automatiquement par le
formulaire simplifié du Collaborateur (voir "Retirer la saisie de
justification par le Collaborateur" ci-dessus) et par
`declarerRetourAssistantAction` (cas "0 retour", voir "L'Assistant Finance
déclare les dépenses...") ne pouvait jusqu'ici qu'être marquée "non
justifiée" globalement — jamais réellement détaillée (libellé réel,
montant par nature de dépense, pièce jointe individuelle).

#### Mécanisme UNIFIÉ de détail réel (`detaillerDepensesRetourAction`)

**Une seule façon de détailler, peu importe l'origine du retour** — la
demande explicitement de ne jamais dupliquer un second mécanisme a été
respectée en reconnaissant que les deux origines (retour réellement soumis
par le Collaborateur, ou déclaré par l'Assistant en son absence) produisent
déjà exactement la même forme : un `RetourCaisse` portant une ligne
générique unique. `declarerRetourAssistantAction` (Tâche "L'Assistant
Finance déclare les dépenses...") a donc été **réduite** à
`(reglementId, motifReouverture?)` — elle ne crée plus qu'un retour +
UNE ligne générique `SANS_PIECE` couvrant tout le montant restant à
expliquer (`calculerMontantARetournerNet`, formule déjà existante,
inchangée), exactement comme le fait déjà le formulaire simplifié
Collaborateur. Le paramètre `lignes` détaillées qu'elle acceptait est
purement et simplement supprimé — plus aucune saisie de ligne à la
création, peu importe qui déclare.

- **`detaillerDepensesRetourAction(retourId, lignes: LigneDetailInput[])`**
  (nouvelle, `treso/finance/retours/retourActions.ts`) — réservée à
  `treso.receptionner_retour` (Assistant Finance uniquement, comme toutes
  les actions de ce type ; Responsable Finance et DG exclus). Remplace
  **intégralement** les lignes actuelles du retour (génériques ou déjà
  détaillées lors d'un appel précédent) par le nouveau détail — jamais un
  ajout, toujours un remplacement complet dans la même transaction
  (`deleteMany` puis recréation).
  ```ts
  interface LigneDetailInput {
    libelle: string;
    montant: number;
    pieceJointeFournie: boolean;   // état EXPLICITE, jamais déduit du silence
    pieceJointeUrl?: string;        // requis si pieceJointeFournie
    justifiee: boolean;
    motif?: string;                 // requis si !justifiee (3 caractères minimum)
  }
  ```
  `justifiee: true` → `justification: "FACTURE"` (la pièce jointe éventuelle
  faisant foi) ; `justifiee: false` → `justification: "SANS_PIECE"` +
  `motifNonJustifie`/`motifNonJustifieParId`/`motifNonJustifieAt` renseignés
  directement dans la transaction (mêmes champs que
  `marquerDepenseNonJustifieeAction`, jamais un second appel à cette
  action pour des lignes qui n'ont pas encore d'id).
- **Validation stricte du total** — la cible n'est **jamais** recalculée
  depuis `Reglement.montant` : c'est la somme des lignes ACTUELLES du
  retour (`retour.depenses`, avant remplacement) qui fait foi — cette
  action ne modifie donc jamais `montantARetourner`, seule la RÉPARTITION
  du total déjà établi change. Comparaison en centimes entiers, écart
  exact renvoyé dans le message de refus : `"La somme des lignes (X FCFA)
  ne correspond pas au total dépensé de ce retour (Y FCFA) — écart de Z
  FCFA en trop/manquant."` — vérifié en pratique (écart de 1 000 FCFA
  manquant correctement détecté et chiffré).
- **Pièce jointe, état explicite** — aucune nouvelle colonne : le SERVEUR
  refuse simplement (`superRefine` zod) toute ligne où `pieceJointeFournie:
  true` sans `pieceJointeUrl`, message "Téléversez le fichier, ou indiquez
  qu'aucune pièce jointe n'est fournie." — jamais un champ silencieusement
  vide. Réutilise `POST /api/treso/pieces-jointes/upload` tel quel (déjà
  accessible à l'Assistant Finance via sa permission
  `treso.effectuer_reglement`, faisant partie de la garde OR existante de
  cette route).

#### Verrouillage et exception ciblée — `SignalementRetour`

**Structure retenue : une table dédiée `SignalementRetour`, pas un simple
champ réutilisable sur `RetourCaisse`** (choix explicitement laissé libre
par la demande) — décision motivée par la différence de nature avec
`motifReouvertureExceptionnelle` (un champ figé, un seul usage possible par
retour) : un signalement peut légitimement se reproduire plusieurs fois
sur la vie d'un même retour (signalé → résolu → signalé à nouveau si une
nouvelle erreur est constatée), et nécessite un historique complet
auditable (qui a signalé/résolu, quand, avec quel commentaire) — un champ
unique écraserait cet historique à chaque nouveau signalement.
```prisma
model SignalementRetour {
  id             String       @id @default(cuid())
  retourCaisseId String
  retourCaisse   RetourCaisse @relation(fields: [retourCaisseId], references: [id])
  commentaire    String
  signaleParId   String
  signalePar     User         @relation("SignalementRetourSignalePar", fields: [signaleParId], references: [id])
  signaleAt      DateTime     @default(now())
  estResolu      Boolean      @default(false)
  resoluParId    String?
  resoluPar      User?        @relation("SignalementRetourResoluPar", fields: [resoluParId], references: [id])
  resoluAt       DateTime?
}
```
Migration purement additive `20260923094649_signalement_retour_detail_reel`.
Un seul signalement `estResolu: false` ("actif") autorisé à la fois par
retour — un second signalement pendant que le premier est encore actif
est refusé côté serveur (`"Un signalement est déjà en cours de traitement
pour ce retour : attendez qu'il soit résolu avant d'en soumettre un
nouveau."`), vérifié en pratique.

- **`signalerErreurRetourAction(retourId, commentaire)`**
  (`treso/demandes/[id]/retourActions.ts`, côté Collaborateur) — réservée
  à `treso.declarer_retour`, revérifie que le créateur de la demande liée
  est bien l'utilisateur connecté. Commentaire obligatoire (**10 caractères
  minimum**, même seuil que `motifReouvertureExceptionnelle` — gravité
  comparable, une erreur signalée rouvre exceptionnellement un dossier déjà
  traité). Trace une `HistoriqueEntry` (action `signalement_retour`,
  volontairement **visible** au Collaborateur — c'est sa propre action) et
  notifie l'équipe Finance via `notifierParPermission("treso.receptionner_retour",
  ...)` (mécanisme déjà existant, jamais dupliqué) — atteint donc
  spécifiquement l'Assistant Finance, jamais le Responsable Finance/DG qui
  n'ont pas cette permission.
- **Exception ciblée dans `detaillerDepensesRetourAction`** — refuse
  normalement toute modification d'un retour déjà `estReceptionne`, SAUF
  s'il existe un `SignalementRetour` actif pour ce retour précis (même
  principe que `motifReouvertureExceptionnelle`/`receptionnerRetourAction`
  pour la réouverture post-clôture, jamais un mécanisme divergent) :
  message de refus inchangé sinon
  (`"Ce retour de caisse a déjà été réceptionné : la modification du
  détail nécessite un signalement actif du collaborateur."`).
- **Auto-résolution dans la MÊME transaction** — si la correction
  s'appuie sur un signalement actif, celui-ci passe à `estResolu: true`
  (`resoluParId`/`resoluAt`) au moment même où les nouvelles lignes sont
  écrites : le retour se **reverrouille automatiquement** (sans signalement
  actif restant, une tentative suivante est refusée exactement comme
  avant tout signalement) — vérifié en pratique (nouvelle tentative après
  correction → refusée avec le même message que l'état initial).
- **Historique, action distincte** — `correction_signalement_retour`
  (jamais confondue avec `detaillage_retour`, le premier détaillage
  normal sans signalement) : "traçabilité complète et distincte de la
  correction elle-même", conformément à la demande. Les trois nouvelles
  actions (`detaillage_retour`, `signalement_retour`,
  `correction_signalement_retour`) sont ajoutées à `ACTION_LABELS`
  (`DemandeHistorique.tsx`) et **volontairement exclues** de
  `ACTIONS_GESTION_INTERNE` — restent visibles au Collaborateur, comme
  `declaration_retour_assistant`/`reouverture_exceptionnelle_retour` déjà
  documentées : c'est une information sur SON ARGENT, jamais de la
  gestion interne à masquer.
- **`supprimerUtilisateurAction`** (admin/users) étendue avec 2 relations
  supplémentaires (`signalementRetour.signaleParId`/`resoluParId`, même
  pattern exact que `motifNonJustifieParId`) — un compte ayant signalé ou
  résolu au moins une erreur ne peut plus être supprimé définitivement.

#### Le Collaborateur voit le détail réel, jamais le générique

`DetailDepenses` (`RetourCaisseRow.tsx`, côté Collaborateur, déjà
existant) affiche désormais, par ligne, dans l'ordre : le libellé réel
(`objet`, déjà affiché — reste "Dépenses non détaillées" tant que
l'Assistant n'a rien détaillé, devient le vrai libellé une fois détaillé,
sans aucun changement de code nécessaire pour ce point précis puisque le
composant lisait déjà ce champ) ; le lien "Télécharger la pièce jointe" OU
la mention **explicite** "Aucune pièce jointe fournie." (jamais un silence
muet — remplace l'ancien "Aucune pièce jointe.") ; puis un statut à trois
états, nouveau : "Justifiée." (vert) si `justification !== "SANS_PIECE"`,
"Non justifiée (auteur) : motif" (orange) si un `motifNonJustifie` existe,
ou "Détail non encore renseigné par l'équipe Finance." (neutre) pour la
ligne générique pas encore traitée — ce troisième cas couvre exactement
la période entre la déclaration et le détaillage par l'Assistant.
Toujours en LECTURE SEULE, aucune action de modification côté
Collaborateur au-delà du signalement (voir ci-dessus).

`RetoursCaisseSection.tsx` transmet désormais aussi
`motifNonJustifie`/`motifNonJustifiePar` par ligne (jamais exposés avant
cette tâche côté Collaborateur — l'auteur du motif Finance devient
visible, cohérent avec le fait que c'est son propre argent) et le
signalement **actif** éventuel de chaque retour, pour que
`SignalerErreurRetour` (nouveau, colocalisé) affiche déjà un signalement
en cours plutôt que de proposer d'en ouvrir un second voué à l'échec
serveur.

#### Vérifications, parcours réel (rejeu réseau direct via une route de diagnostic temporaire dans un vrai contexte de requête, comptes de test réels, dev server redémarré après la migration)

Méthodologie : plutôt que de deviner le protocole interne des Server
Actions Next.js, une route API temporaire (`/api/diag-tmp`, supprimée
après usage) a servi de point d'entrée pour rejouer les vraies fonctions
de Server Action dans un **vrai contexte de requête** (cookies de session
réels obtenus par une vraie connexion Auth.js/Credentials) — le contrôle
de permission (`getSession()`/`hasPermission()`) s'exécute donc
exactement comme en production, sans raccourci. Deux demandes de test
créées via le vrai formulaire (Server Action `creerDemandeAction`).

- **Scénario A (retour réellement soumis par le collaborateur)** : demande
  validée (60 000 FCFA), réglée en Caisse et confirmée, retour partiel
  déclaré par le Collaborateur (40 000 FCFA retournés, 20 000 FCFA à
  détailler → ligne générique `SANS_PIECE` auto-créée, confirmé en base).
  - Détail avec somme incorrecte (19 000 FCFA au lieu de 20 000) → refusé,
    message exact : "écart de 1 000 FCFA manquant."
  - Détail avec somme correcte (12 000 FCFA justifiée + pièce jointe PDF
    réellement uploadée, 8 000 FCFA non justifiée + motif) → réussi ;
    recoupé en base (2 lignes réelles, `pieceJointeId` renseigné sur la
    première, `motifNonJustifie` sur la seconde).
  - Page Collaborateur relue : libellés réels présents, lien "Télécharger
    la pièce jointe" présent, "Aucune pièce jointe fournie." pour la
    ligne sans pièce, "Justifiée." affiché, motif Finance affiché, **zéro
    occurrence** du texte générique "Dépenses non détaillées" — confirmé
    par recherche exacte dans le HTML rendu.
  - Responsable Finance ET DG refusés sur `detaillerDepensesRetourAction`
    (rejeu réseau direct, "Action non autorisée.").
  - Retour réceptionné (Assistant) → nouvelle tentative de modification
    SANS signalement actif → refusée avec le message de verrou attendu.
  - Signalement sans commentaire → refusé (message de validation
    zod) ; commentaire valide (>10 caractères) → accepté, notification
    créée pour l'Assistant Finance (recoupée en base, titre "Erreur
    signalée sur un retour de caisse"). Second signalement pendant que
    le premier reste actif → refusé.
  - Correction avec le signalement actif → réussie, message "Détail
    corrigé — signalement résolu, retour reverrouillé." ; recoupé en
    base : signalement passé à `estResolu: true`. Nouvelle tentative de
    modification APRÈS cette correction, sans nouveau signalement →
    refusée exactement comme avant tout signalement (reverrouillage
    confirmé).
  - Responsable Finance ET DG refusés sur `signalerErreurRetourAction`
    (rejeu réseau direct, "Action non autorisée.").
- **Scénario B (demande SANS aucun retour soumis, 0 retour)** : demande
  validée (30 000 FCFA), réglée en Caisse et confirmée, aucun retour
  déclaré par le Collaborateur. L'Assistant Finance appelle
  `declarerRetourAssistantAction` (retour + ligne générique 30 000 FCFA,
  confirmé en base) puis **le même** `detaillerDepensesRetourAction` que
  le Scénario A (20 000 FCFA justifiée + 10 000 FCFA non justifiée avec
  motif) → réussi du premier coup, confirmant le mécanisme réellement
  **unifié** — aucune divergence de comportement entre les deux origines.
  Page Collaborateur relue : les deux libellés réels présents, "Aucune
  pièce jointe fournie." affiché, badge "Déclaré par l'Assistant Finance"
  toujours présent (inchangé).
- **Nettoyage** : les 2 demandes de test (+ un troisième brouillon orphelin
  issu d'un script de vérification interrompu en cours de route) et toutes
  leurs entités liées (lignes, règlements, retours, dépenses, signalements,
  allocations, historique, écritures `JournalCaisse`) supprimés
  explicitement par `demandeId` — solde de caisse revérifié identique
  avant/après (4 480 000 FCFA). Route de diagnostic temporaire et scripts
  de vérification supprimés après usage.
- `tsc --noEmit` et un vrai `next build` passent sans erreur après
  nettoyage.

### Retours hors flux normal : Banque, externe, post-clôture, correction d'un retour signalé

Quatre mécanismes distincts, volontairement séparés dans le code (modèles, actions, écrans,
reporting) malgré leur ressemblance de surface. Garde « Responsable Finance » utilisée partout
ci-dessous : `treso.valider_demande` ET PAS `treso.approuver_validation_complete` (exclut le DG,
qui porte aussi `valider_demande`). « Assistant Finance » = `treso.receptionner_retour`.

#### Retour sur règlement Banque (`JournalBanque`)

> **⚠️ REMPLACÉ une seconde fois par le lot G bis (2026-10-19, plus bas)** : un fonds versé par banque n'a plus de déclaration ni de réception de retour ;
> son retour est un **retour externe rattaché** (Responsable Finance). Le paragraphe suivant (lot G) est lui aussi superseded sur ce point.
>
> **⚠️ REMPLACÉ pour tout NOUVEAU retour par le lot G (2026-10-14, plus bas)** : un retour sur un fonds versé par banque suit désormais le
> même circuit qu'un fonds de caisse (date + montant, dépenses détaillées par l'Assistant) et est **rendu en espèces à la caisse** — sa
> réception écrit une `ENTREE` dans `JournalCaisse`. Plus de bordereau ni d'écriture `JournalBanque` `RETOUR`. Les **anciens** retours Banque
> (`RetourCaisse.versementBancaire = true`, posé par migration) gardent exactement le traitement ci-dessous (non modifiables, réception sans
> écriture de caisse) : une écriture déjà passée n'est jamais modifiée. Les puces ci-dessous ne décrivent plus que ces anciens retours.

- Un retour est possible sur un règlement `BANQUE` (avant : refusé). Modélisé comme un **versement
  bancaire justifié** : **bordereau de versement (pièce jointe) OBLIGATOIRE** et montant > 0, côté
  Collaborateur (`creerRetourCaisseAction(reglementId, montant, date, bordereauUrl)`) comme côté
  Assistant (`declarerRetourAssistantAction(..., bordereauUrl, montantRetourneBanque)`, plafonné au restant).
- **Aucun solde banque** : ni `getSoldeBanque()`, ni contrôle de disponibilité, ni rapprochement.
  `JournalBanque` est une table de **traçabilité** : `SORTIE` à la confirmation d'un règlement
  Banque, `ANNULATION` à son annulation, `RETOUR` à la déclaration du retour (avec `pieceJointeId`).
- La réception d'un retour Banque **n'écrit jamais dans `JournalCaisse`** (le flux Caisse et son
  contrôle de solde restent intacts). `modifierRetourCaisseAction` est refusée pour un retour Banque
  (grand livre en ajout seul, retour appuyé par un bordereau).
- « Fonds remis à régulariser » et les indicateurs du dashboard restent **Caisse uniquement** ; la
  Banque apparaît dans « Réglé Banque » et les feuilles Excel « Retours de caisse » (colonne
  « Mode du règlement ») et « Mouvements banque ».

#### Retour externe (hors demande) — `RetourExterne`

- Argent revenu en caisse suite à un règlement fait hors système (ex. chèque). **Autonome par défaut** :
  aucun lien avec `Demande`/`Reglement`/`RetourCaisse`/`RetourExceptionnel` — non rattaché, ne jamais
  le compter dans les calculs de ces objets. **Depuis le lot G bis (2026-10-19)** il peut en plus être
  **rattaché** à une demande + un article (`demandeId`/`ligneDemandeId`, facultatifs) : voir « Lot G bis ».
- `creerRetourExterneAction` : **Responsable Finance seul**, effet immédiat et définitif (pas de
  double validation). Personne = `collaborateurId` **XOR** `nomExterne` (jamais les deux ni aucun,
  contrainte applicative). Montant du chèque initial = **information déclarative non vérifiée**.
  **Deux pièces jointes obligatoires et distinctes** : `pieceJointeChequeId` (chèque initial ;
  nullable en base uniquement pour les lignes antérieures à son ajout) et `pieceJointeId` (retour).
- Écrit une `ENTREE` `JournalCaisse` (`source: "retour_externe"`) + `HistoriqueEntry`
  (`entity: "RetourExterne"`, `action: "retour_externe"`) : `getSoldeCaisse()` n'a pas eu besoin de changer.
- Écran `/treso/finance/retours-externes` (formulaire + historique), entrée « Retour externe » dans
  la sidebar et section du dashboard Finance, Responsable seulement. Excel : feuille « Retours
  externes » (filtre de période seul), libellé « Retour externe (hors système) » dans « Journal de caisse ».

#### Retour exceptionnel post-clôture — `RetourExceptionnel`

- Argent rendu après la clôture d'une demande (`CLOTUREE`). **Saisie par l'Assistant Finance
  UNIQUEMENT** (le Responsable ne voit ni ne peut utiliser la saisie), statut
  `EN_ATTENTE_VALIDATION` : **aucune écriture de caisse à ce stade**, aucune notification.
- **Plafond** à la saisie : `getTotalRegle − getRetoursRecus` (montant réglé moins retours déjà reçus).
- **Validation/rejet : Responsable Finance seul** (jamais l'auteur de la saisie ; rejet = motif
  obligatoire, l'Assistant peut resaisir). **Décision confirmée le 2026-09-25 : le Responsable Finance valide,
  pas le DG** ; la spec citait la permission du DG (`treso.approuver_validation_complete`) par confusion de nom
  (rôle vs nom de permission).
- À la validation : `ENTREE` `JournalCaisse` (`source: "retour_exceptionnel_post_cloture"`), notification
  du collaborateur (montant + date), historique dédié. **Priorité de couverture** : la part du montant qui
  **couvre le solde à régulariser encore ouvert** (`ecart = réglé − dépenses − retours reçus`, plafonné à 0)
  ne réduit **aucune** dépense ; seul l'**excédent** réduit les dépenses — d'abord les « dépenses sans
  pièce formelle » (motif Finance renseigné), puis « Dépenses non détaillées », **jamais les dépenses
  justifiées**. Un résidu non imputable est signalé (message + historique) et laisse le solde négatif
  (signal d'anomalie, jamais plafonné).
- **Non rétroactif** : les retours exceptionnels validés avant cette règle ne sont pas recalculés.
- Reporting « Régularisations » : la période s'applique à la **date de validation** (`valideAt`), pas à la
  date de création de la demande.
- **Affichage « À retourner »** (Collaborateur ET Finance, source unique) : `getCouvertureRetoursPostCloture`
  impute les retours exceptionnels validés sur les retours **non réceptionnés** (plus ancien d'abord) ;
  `etatRetourAffiche` (`lib/retourAffichage.ts`) en déduit « Montant retourné » (réceptionné ; ex-« Retourné à la compta », lots I et I bis),
  « Retourné » (couvert par un retour post-clôture — autre sens, ne pas confondre) ou le solde restant.
  Ne jamais dupliquer cette logique dans un écran.

#### Correction d'un retour réceptionné signalé en erreur

Principe : **on ne modifie jamais une écriture déjà passée** ; toute correction post-réception est une
nouvelle écriture qui référence le retour d'origine et le signalement.
- `SignalementRetour.montantPropose` (facultatif, **informatif**, ne déclenche rien) saisi par le
  Collaborateur avec son commentaire (≥ 10 caractères).
- **Montant proposé > réceptionné** (argent qui rentre) : `declarerRetourComplementaireAction`
  (Assistant seul) crée un `RetourCaisse` complémentaire (`signalementOrigineId`) de l'écart calculé côté
  serveur, réceptionné ensuite par le cycle normal (écriture propre). Retire l'écart de la ligne
  « non détaillé » du retour d'origine ; refusé s'il n'y en a pas assez (corriger d'abord le détail).
- **Montant proposé < réceptionné** (argent qui sort) : `RemboursementRetour` — proposé par l'Assistant
  (montant ≤ réceptionné − proposé, motif, **pièce jointe obligatoire**), **validé/rejeté par le Responsable**
  (séparation des tâches). `SORTIE` `JournalCaisse` à la validation seulement, **refusée si solde de caisse
  insuffisant** ; la dépense du retour d'origine est relevée du même montant par une **ligne dédiée** « Dépense complémentaire
  (signalement) » (`SANS_PIECE`, **motif renseigné**, jamais fusionnée dans « non détaillé ») : elle est ainsi éligible à
  `justifierDepenseApresReceptionAction` (pièce jointe après coup) et reprise comme une entrée normale par le formulaire de détail.
- **RÈGLE — l'argent et la documentation sont deux choses séparées** : un signalement n'est résolu **que** par la correction du
  détail (`detaillerDepensesRetourAction`), **jamais** par la régularisation de caisse (déclaration d'un complément, validation d'un
  remboursement). Bug corrigé : résolu à la validation du remboursement, il re-verrouillait le retour réceptionné avant que le détail
  des dépenses ait pu être corrigé. Conséquence : le signalement reste actif après la régularisation, donc l'écart doit se calculer
  sur le **reçu net** (`getRecuNetSignalement` : réceptionné + compléments du signalement − remboursements validés ou en attente)
  et non sur le seul montant réceptionné, sinon le même écart pourrait être régularisé deux fois (second complément / second
  remboursement) — `declarerRetourComplementaireAction` et `proposerRemboursementRetourAction` refusent quand il est soldé, et
  l'écran affiche « Régularisation de caisse effectuée : il reste à corriger le détail ».
- **« Montant à retourner définitif »** (écrans Finance ET Collaborateur, `getMontantsDefinitifsRetours` + `detailMontantDefinitif`) :
  net = réceptionné + compléments liés à un signalement (réceptionnés ou non) − remboursements **validés** (pas ceux en attente),
  affiché **seulement** s'il existe au moins un complément ou un remboursement validé, avec le détail « (50 000 reçus − 5 000
  remboursés) ». Ne modifie jamais « Montant retourné » (montant brut réceptionné ; ex-« Retourné à la compta »). Visible du Collaborateur : c'est son argent.
- Les remboursements **validés** viennent en déduction des retours reçus (`getRetoursRecus`,
  `getSoldesARegulariserParReglements`, `getMesDemandesDetail`, reporting « Fonds remis »).
- Traçabilité : historique de la demande (`retour_complementaire_signalement`, `remboursement_retour_*`,
  visibles du Collaborateur) ; Excel « Compléments et remboursements ».
- `ajusterTotalDeclareRetourAction` : en cas de hausse, **fusionne** avec la ligne « non détaillé » existante.
- **Garde `CLOTUREE` commune** : `signalerErreurRetourAction`, `declarerRetourComplementaireAction`,
  `proposerRemboursementRetourAction` (et le détail/la réception) refusent sur une demande `CLOTUREE`, sauf retour en
  réouverture exceptionnelle (`motifReouvertureExceptionnelle`). Le **signalement** doit porter cette même garde (serveur
  ET bouton masqué côté Collaborateur, `RetourData.peutSignaler`) : bug corrigé — sans elle, un signalement créé sur une
  demande clôturée ne pouvait jamais être résolu (toutes les actions de régularisation refusent) et bloquait tout nouveau
  signalement sur ce retour. Un signalement déjà actif reste affiché en lecture seule.
- **Décision assumée (2026-09-25)** : `validerRemboursementRetourAction`/`rejeter…` **n'ont volontairement PAS de garde
  `CLOTUREE`**. Un remboursement proposé avant la clôture reste valide si la demande se clôture entre-temps : l'argent
  peut bouger après clôture via ce circuit dédié, dont le Responsable Finance est le verrou (double validation, jamais
  sur sa propre proposition) — même principe que le retour exceptionnel post-clôture. Ne pas ajouter de garde ici : cela
  forcerait à traiter en urgence tout remboursement légitime avant la clôture.

#### Justification après réception

`justifierDepenseApresReceptionAction` (Assistant seul) : sur une « dépense sans pièce formelle », joint la
pièce manquante, la ligne devient « Dépense justifiée » (montant, retour et écriture de caisse inchangés).
**Refusée sur une demande `CLOTUREE`** sauf retour en réouverture exceptionnelle ; l'historique garde
l'ancien motif. Conséquence : une ligne réduite par un retour post-clôture (demande clôturée) ne peut en
pratique pas être justifiée ensuite.

#### RÈGLE — ordre des opérations dans `getSoldesARegulariserParReglements`

Le solde à régulariser est calculé **par règlement**, et une demande peut avoir **plusieurs règlements**
(règlements partiels, fonctionnalité prévue — indicateur « Règlements partiels à compléter »). L'imputation
des retours exceptionnels post-clôture (niveau **demande**) **doit toujours venir APRÈS la soustraction des
dépenses et des retours reçus de chaque règlement** : d'abord sur les soldes encore positifs, du plus ancien
au plus récent, le reliquat éventuel sur le dernier. Bug corrigé : appliquée avant, l'imputation plafonnait
sur le montant brut du 1ᵉʳ règlement (ex. 60 000 + 40 000, retour exceptionnel de 30 000 → règlement 1 =
−30 000 au lieu de 0, règlement 2 = 40 000 au lieu de 10 000). Ne pas remonter ce bloc avant la boucle des
retours.

#### Formulaire de détail des dépenses (`DetaillerDepensesForm`)

Le bouton « Enregistrer le détail » démarre **désactivé**, s'active dès qu'une entrée est ajoutée/modifiée/
retirée, se désactive après un enregistrement réussi (cycle répétable sans recharger) ; état de chargement,
message de confirmation et `router.refresh()` après succès.

### Réinitialisation avant mise en production (usage unique)

> **⚠️ L'écran est refondu en 4 étapes par le lot R (2026-10-22, plus bas, « Lot R »)** : simulation → sauvegarde → levée du verrou (si un verrou existe) → remise à zéro, plus la désactivation des comptes de test ensuite ; l'ordre est vérifié par le serveur à partir de l'audit.
> **⚠️ Puis verrou DÉFINITIF par le lot S (2026-10-23, « Lot S »)** : plus d'étape de levée dans l'application ; le verrou ne se lève que par UPDATE SQL.
> **⚠️ Partiellement REMPLACÉ par le lot N (2026-10-30, plus bas, « Lot N + O »)** : la purge couvre désormais TOUTES les tables de test (classement table par table
> `reinitialisationClassification.ts`), le verrou peut être levé volontairement par une commande SQL qui garde l'audit, et la même logique existe en ligne de commande
> (`prisma/reinitialiser-production.ts`). La liste « Purgé / Jamais purgé » ci-dessous décrit l'état d'AVANT le lot N.

Purge des données de TEST des modules Trésorerie et Pointage RH / FeedbackApp en une seule action, puis désactivation
définitive. Écran `/systeme/reinitialisation`, route de sauvegarde `GET /api/systeme/reinitialisation/sauvegarde`,
logique dans `backend/src/reinitialisation.ts`.

- **Accès** : permission dédiée `systeme.reinitialiser`, **DG seul** (seed + migration `20260925100000_reinitialisation_systeme`),
  jamais héritée d'`estAdmin` (`hasPermission` n'a aucun contournement admin). Rattachée à un module **technique `systeme`**,
  exclu de `getAccessibleModules` (aucune carte), de `/admin/modules` et de la matrice `/admin/roles` ; `toggleRolePermissionAction`
  refuse toute permission `systeme.*`. Lien de navigation « Réinitialisation » visible seulement avec la permission ET tant que non exécutée.
- **Purgé** (une seule transaction Prisma, isolation sérialisable, ordre = enfants avant parents d'après les FK) :
  1 `RemboursementRetour` · 2 `JournalBanque` · 3 `RetourExterne` · 4 `PieceJointe` · 5 `SignalementRetour` · 6 `DepenseLigne` ·
  7 `RetourCaisse` · 8 `ReglementCategorieAllocation` · 9 `JournalCaisse` · 10 `RetourExceptionnel` · 11 `Reglement` ·
  12 `LigneDemande` · 13 `Demande` · 14 `HistoriqueEntry` (entity ∈ Demande, LigneDemande, JournalCaisse, RetourExterne) ·
  15 `Notification` TRESORERIE — puis Pointage/Feedback (ordre validé par Thierry) : 16 `CorrectionPointage` · 17 `Pointage` ·
  18 `Absence` · 19 `PlageAbsenceAutorisee` · 20 `Feedback` · 21 `Notification` (RH, POINTAGE) · 22 `HistoriqueEntry`
  (Pointage, PointageQR, PointageGeo). Le solde d'ouverture (`JournalCaisse`) est donc purgé et pourra être redéfini une fois.
- **Jamais purgé** : `User`, `Role`, `Permission`, `RolePermission`, `Module`, `PermissionDelegation`, `Service`, `Categorie`, `Objet`,
  `ParametrageHoraire`, `JourFerie`, `FcmToken` (les jetons push survivent), notifications ADMIN/SYSTEME, audit Admin/Auth
  (le cron d'absences lit les activations de compte dans `HistoriqueEntry`).
- **Sauvegarde ↔ purge** : la route renvoie un JSON (méta + lignes des tables purgées) et son SHA-256 (`X-Backup-Sha256`) ; la purge
  **relit les mêmes données dans sa propre transaction, recalcule l'empreinte et refuse si elle diffère** (les données ont changé
  depuis la sauvegarde). Elle supprime donc exactement ce qui a été sauvegardé. Les fichiers `uploads/` ne sont **pas** dans le JSON.
- **Confirmation forte** : mot exact `REINITIALISER` (revérifié côté serveur) ; le bouton n'est actif qu'après téléchargement de la sauvegarde.
- **Usage unique** : table `ReinitialisationSysteme` (jamais purgée) = flag définitif + journal d'audit (date, utilisateur, décompte
  par table, empreinte, fichiers supprimés/échecs). `verrou` constant et unique : deux exécutions simultanées ne peuvent pas réussir
  toutes les deux. Une fois posée : la page n'affiche plus que l'audit, la sauvegarde répond 409, le lien de navigation disparaît.
  Conséquence : le compte du DG qui l'a déclenchée n'est plus supprimable (`supprimerUtilisateurAction`).
- **Fichiers** : supprimés de `uploads/` APRÈS le commit (hors transaction, garde anti path traversal) ; un échec de fichier
  n'annule rien et est compté.
- **Après la purge** : régler `SYSTEM_START_DATE` sur la date de bascule (le cron `/api/cron/absences` ignore tout ce qui est antérieur) —
  `.env` en local ; **en production, variable de l'onglet Environment de Dokploy** (`docker-compose.raw.yml` : défaut `2026-10-01`).
  Rappel affiché au DG (message de succès et page d'audit). Non automatisable depuis l'application. La numérotation `DEM-AAAA-NNNNNN`
  repart de 1 (elle est dérivée du nombre de demandes).
- **Testé** sur une base PostgreSQL jetable (jamais la base de développement) : purge complète via l'interface (bouton grisé sans
  sauvegarde / mot incomplet / mot en minuscules), données gardées intactes, refus sans permission, mot faux, empreinte absente/fausse/
  périmée, seconde exécution refusée, **une seule exécution réussit sur deux simultanées**, et **atomicité** (échec forcé sur la dernière
  écriture ⇒ rollback complet, aucune ligne supprimée).

### Blocage du règlement Caisse si solde insuffisant

**Diagnostic** : `getSoldeCaisse()` (`backend/src/tresorerie.ts`, déjà
réutilisée par `SoldeCaisseTrendChart`/le dashboard Finance) existait déjà
et restait la seule source de vérité du solde — mais `confirmerReglementAction`
ne la consultait jamais avant de confirmer un règlement `CAISSE` : rien
n'empêchait de faire passer la caisse en négatif (le contrôle bloquant
existant à cet endroit ne portait que sur le budget partagé par Catégorie,
jamais sur le solde de caisse lui-même).

- **Contrôle ajouté dans `confirmerReglementAction`**, juste après le
  contrôle de budget déjà existant, **uniquement pour `mode: "CAISSE"`**
  (un règlement `BANQUE` n'est jamais concerné, conformément à la règle
  impérative n°3 du module) : si `montant du règlement > getSoldeCaisse()`,
  refuse avec un message citant les deux montants et renvoyant
  explicitement vers "Nouvelle alimentation de caisse" (le bouton déjà
  existant sur `/treso/finance/solde-ouverture`) :
  `"Solde de caisse insuffisant : X FCFA disponibles pour un règlement de Y
  FCFA — réalimentez la caisse (« Nouvelle alimentation de caisse ») avant
  de confirmer."`
- **Réutilise `getSoldeCaisse()` telle quelle** — aucune nouvelle fonction
  de calcul créée. Le règlement en cours de confirmation est encore
  `estConfirme: false` au moment de l'appel, donc pas encore compté dans
  le solde retourné : comparaison directe, sans avoir besoin de l'exclure
  explicitement.
- **Portée volontairement limitée à la confirmation** (`confirmerReglementAction`) —
  `creerReglementAction` (création du brouillon) n'a reçu aucun contrôle
  équivalent : un brouillon Caisse peut toujours être créé même si son
  montant dépasse le solde actuel (le solde peut changer entre la création
  du brouillon et sa confirmation, ex: une alimentation de caisse entre
  les deux) — seule la confirmation, moment où l'argent sort réellement,
  est le bon endroit pour ce contrôle, cohérent avec le contrôle de budget
  déjà en place au même endroit.

**Vérifications, parcours réel + rejeu réseau direct (comptes de test)** :
- Demande de test validée à un montant délibérément supérieur au solde de
  caisse (solde + 100 000 FCFA) → règlement Caisse créé en brouillon avec
  succès (`creerReglementAction`, jamais bloquée à cette étape) → tentative
  de confirmation (`confirmerReglementAction`, rejeu réseau direct) →
  **refusée**, message exact confirmé (montants corrects, mention du
  bouton d'alimentation).
- **Règlement Banque du même montant, sur la même demande** → créé ET
  confirmé sans aucun blocage (jamais concerné par le solde de caisse) —
  confirme la portée `mode: "CAISSE"` uniquement.
- **Alimentation de caisse réelle** (`alimenterCaisseAction`, montant
  suffisant pour couvrir l'écart, pièce jointe réellement uploadée) →
  solde de caisse recoupé en base après alimentation → le règlement Caisse
  précédemment refusé est confirmé avec succès une fois le solde suffisant
  (après avoir annulé le règlement Banque de test pour libérer le reste à
  régler consommé par ce dernier — sans rapport avec le contrôle de solde
  lui-même, contrainte de test uniquement).
- Nettoyage complet : demandes de test et leurs règlements/lignes/historique
  supprimés, écriture `JournalCaisse` de l'alimentation de test retrouvée
  précisément via son `HistoriqueEntry` (motif distinctif) et supprimée —
  solde de caisse revérifié identique avant/après (4 480 000 FCFA).
- `tsc --noEmit` et un vrai `next build` (65 routes) passent sans erreur.

### Aucune date dans le passé (demande et retour de caisse)

**Diagnostic** : deux champs de date saisis manuellement existaient déjà,
aucun des deux ne refusait une date passée.
- **Création de demande** — "Date de livraison souhaitée"
  (`Demande.dateLivraisonSouhaitee`, champ optionnel de l'en-tête,
  `DemandeForm.tsx`/`creerDemandeAction`) : validée uniquement pour son
  format (`Date.parse`), jamais pour sa position dans le temps.
- **Retour de caisse** — "Date du retour" (`RetourCaisseForm.tsx`,
  `creerRetourCaisseAction`/`modifierRetourCaisseAction`) : déjà contrainte
  à ne pas précéder le dernier règlement confirmé sur la demande
  (`getDateDernierReglementConfirme`, voir "Libellés et validations sur le
  formulaire de retour") — mais rien n'empêchait une date dans le passé
  par ailleurs (ex: une demande dont le dernier règlement remonte à
  plusieurs mois autoriserait n'importe quelle date passée après cette
  borne).

**Contrainte ajoutée aux deux endroits, jamais en remplacement de
l'existant** — comparaison en granularité JOUR (chaînes `YYYY-MM-DD`),
même convention que le reste du module : la date du jour reste autorisée
(`>=`, jamais `>`), toute date future reste autorisée.

- **`demandeSchema.dateLivraisonSouhaitee`** (`treso/demandes/nouvelle/actions.ts`)
  — second `.refine()` ajouté au schéma zod déjà existant :
  `v >= new Date().toISOString().slice(0, 10)`. Champ toujours optionnel
  (`!v || ...`) — l'absence de date n'est jamais concernée.
  `DemandeForm.tsx` : `min={aujourdHui}` + `hint="Ne peut pas être dans le
  passé."` sur l'`Input`, confort de saisie seulement, revérifié de toute
  façon côté serveur.
- **`dateRetourSchema`** (`treso/demandes/[id]/retourActions.ts`, partagée
  par `creerRetourCaisseAction`/`modifierRetourCaisseAction`) — même
  second `.refine()` ajouté à ce schéma UNIQUE (jamais dupliqué), donc les
  deux actions en héritent automatiquement. **Les deux contraintes
  s'appliquent simultanément** : le refus "pas dans le passé" est vérifié
  par ce refine avant même que l'action ne charge le dernier règlement
  confirmé ; le refus "pas avant le dernier règlement" (contrôle déjà
  existant, inchangé) s'applique ensuite — la plus restrictive des deux
  l'emporte naturellement, sans logique de combinaison explicite à écrire.
  `RetourCaisseForm.tsx` : `dateMinEffective` = la PLUS RÉCENTE de
  `aujourdHui` et `dateMin` (la date du dernier règlement, si fournie),
  posée comme `min` du champ — jamais un simple remplacement de `dateMin`,
  les deux bornes coexistent et c'est la plus contraignante qui pilote le
  champ.

**Point signalé, non tranché unilatéralement** — la demande anticipait
explicitement la question "si un flux existant crée déjà des demandes/
retours avec une date passée par défaut, ce qui casserait avec cette
nouvelle règle" : vérifié qu'aucun flux du projet ne le fait.
`dateLivraisonSouhaitee` est toujours soit omise (valeur par défaut vide
côté formulaire, `useState("")`), soit saisie explicitement par le
Collaborateur — jamais pré-remplie avec une date passée par le code.
`RetourCaisseForm` initialise sa date à `dateRetourInitiale ?? new
Date().toISOString().slice(0, 10)` (aujourd'hui), jamais une date passée
par défaut. Aucune régression trouvée, mais signalé explicitement comme
demandé plutôt que simplement affirmé sans vérification.

**Vérifications, parcours réel + rejeu réseau direct (comptes de test)** :
- Création de demande avec date de livraison **hier** → refusée
  (`fieldErrors.dateLivraisonSouhaitee`, formulaire ET rejeu réseau
  direct) ; **aujourd'hui** → acceptée ; **demain** → acceptée.
- Retour de caisse avec date **hier** → refusé
  (`"La date du retour ne peut pas être dans le passé."`).
- Retour de caisse avec date **aujourd'hui**, égale à la date de
  confirmation réelle du dernier règlement → accepté (les deux contraintes
  satisfaites simultanément, le cas normal).
- **Cas combiné isolé sur un règlement dédié** (`confirmeAt` avancé
  artificiellement à demain via une écriture directe — un règlement ne
  peut jamais être confirmé dans le futur en usage réel, ce cas n'existe
  donc que pour exercer les DEUX contraintes indépendamment) : date de
  retour **aujourd'hui** (pas dans le passé) mais **avant** ce règlement
  confirmé "demain" → refusée par la règle déjà existante ("dernier
  règlement confirmé"), confirmant que les deux contraintes s'appliquent
  bien ensemble et non l'une en remplacement de l'autre ; date **demain**
  (valide sur les deux critères à la fois) → acceptée.
- Nettoyage complet : demandes de test et règlements associés supprimés ;
  solde de caisse revérifié identique avant/après.
- `tsc --noEmit` et un vrai `next build` (65 routes) passent sans erreur.

### Finance peut définir le budget d'une catégorie, comme l'Admin

**Diagnostic** : `modifierBudgetCategorieAction` (`admin/categories/actions.ts`)
était réservée à `isAdmin()` seul — décision antérieure explicite du
projet ("le toggle et le budget restent réservés à l'Admin", voir "Gestion
des Catégories/Objets ouverte à Finance"), jamais remise en cause jusqu'ici.
La demande actuelle étend spécifiquement le BUDGET au Responsable Finance,
sans toucher au toggle Activer/Désactiver ni à l'Assistant Finance.

- **`peutModifierBudget()`** (nouvelle, `admin/categories/actions.ts`) —
  `isAdmin()` OU (`treso.valider_demande` ET PAS
  `treso.approuver_validation_complete`). **`treso.valider_demande` seule
  ne suffit pas** : le rôle DG la possède aussi (il valide/rejette les
  demandes au même titre que Finance) — même conflit de spécification déjà
  rencontré et tranché de façon identique pour "Restreindre 'Déléguer des
  accès'"/"Description du besoin modifiable" (voir CLAUDE.md) : la seconde
  condition exclut spécifiquement le DG (`treso.approuver_validation_complete`,
  jamais transmise à Finance dans le seed) sans jamais comparer de nom de
  rôle en dur. **Décision appliquée par cohérence avec ce précédent
  répété du projet, pas explicitement demandée pour cette tâche précise**
  (signalé ici plutôt que tranché silencieusement) : le DG ne peut de
  toute façon pas atteindre `/treso/finance/categories`
  (`treso.gerer_categories` absente de son rôle), donc cette exclusion
  n'a d'effet concret qu'en cas de rejeu réseau direct par un compte DG.
  L'Assistant Finance n'a de toute façon jamais `treso.valider_demande` —
  exclu structurellement, sans logique supplémentaire nécessaire pour lui.
- **`CategoriesList.tsx`** — nouvelle prop `canModifierBudget` (défaut =
  `isAdmin`, pour ne rien changer à l'appel existant depuis
  `/admin/categories`, où l'Admin garde son accès inchangé), DISTINCTE de
  `isAdmin` : pilote désormais SEULE l'affichage du bloc "Budget alloué"
  (`BudgetAlloueField`), jamais fusionnée avec `isAdmin` qui continue de
  piloter Activer/Désactiver seul, resté réservé à l'Admin, inchangé.
- **`treso/finance/categories/page.tsx`** — calcule `canModifierBudget`
  avec EXACTEMENT la même garde que `peutModifierBudget()` côté serveur
  (jamais une condition divergente entre l'affichage et la Server Action),
  la transmet à `CategoriesList`.
- **Toggle Activer/Désactiver — inchangé**, toujours réservé à `isAdmin()`
  seul (`toggleCategorieActiveAction`), jamais touché par cette tâche.
  **⚠️ REMPLACÉ par le lot J bis (2026-10-20, plus bas)** : la Finance (`treso.gerer_categories`) désactive / réactive elle aussi.

**Vérifications, parcours réel + rejeu réseau direct (comptes de test)** :
- Catégorie de test créée par Finance (`treso.gerer_categories`, mécanisme
  déjà existant, inchangé) → Responsable Finance modifie son budget
  (`modifierBudgetCategorieAction`, rejeu réseau direct) → **réussi**,
  recoupé en base (500 000 FCFA).
- Assistant Finance tente de modifier ce même budget → **refusé**
  (`"Action non autorisée."`), budget resté inchangé en base après la
  tentative.
- DG tente de modifier ce même budget (rejeu réseau direct, bien qu'il ne
  puisse pas atteindre la page elle-même) → **refusé**, même raison.
- Toggle Activer/Désactiver sur cette catégorie : Finance → refusé
  (`"Action non autorisée."`) ; Admin → réussi (catégorie désactivée avec
  succès) — comportement strictement inchangé.
- Nettoyage : catégorie de test supprimée après vérification.
- `tsc --noEmit` et un vrai `next build` (65 routes) passent sans erreur.

### Bon de caisse et reçu PDF

Deux documents PDF distincts par règlement, mêmes règles d'accès (401 non
authentifié, 404 introuvable/non confirmé, 403 sinon) : Finance/DG (une des
permissions `categoriser_demande`/`valider_demande`/`effectuer_reglement`/
`receptionner_retour`/`voir_dashboard_finance`), **ou** le créateur de la
demande.

- **Reçu** (`GET /api/treso/reglements/[id]/recu`) — document complet :
  montant validé, montant du règlement, total réglé à ce jour, solde validé
  restant à régler, bénéficiaire, validateur(s), régleur.
- **Bon de caisse** (`GET /api/treso/reglements/[id]/bon-de-caisse`) —
  uniquement pour un règlement `mode: CAISSE` (400 sinon), volontairement
  minimaliste : affiche **seulement** le montant de ce règlement précis,
  jamais le montant demandé/validé/reste à régler.

### Dépense directe

Finance peut créer une demande pour un bénéficiaire qui n'intervient pas
lui-même (prime de stage, dotation carburant, dépense entreprise,
collective) : `Demande.typeDemande` (`STANDARD`/`DEPENSE_DIRECTE`),
`natureDepenseDirecte`. Permission dédiée `treso.saisir_depense_directe`
(Finance uniquement, pas le DG). Une fois créée, suit exactement le même
circuit qu'une demande standard (validation, règlement, fonds remis,
clôture). Le bénéficiaire, même s'il a un compte Collaborateur, ne voit
jamais cette demande dans son propre « Mes demandes » (filtré par
créateur, jamais par bénéficiaire).

### Verrou de clôture — validation complète du DG

Concerne **uniquement** la clôture, jamais le règlement (une demande peut
être intégralement réglée sans aucune intervention du DG).

- `Demande.validationCompleteParDG` / `dgApprobateurId` / `dgApprouveAt`.
- `approuverValidationCompleteAction` — réservée à
  `treso.approuver_validation_complete` (DG uniquement dans le seed),
  possible dès que `montantValide > 0` (pas besoin d'attendre une
  validation totale). Pas de retrait direct.
- `rejeterValidationCompleteAction` (avant approbation) et
  `annulerValidationCompleteAction` (après approbation, motif obligatoire)
  — aucune des deux n'édite l'historique : chaque décision crée une
  **nouvelle** `HistoriqueEntry`, jamais une réécriture. L'annulation est
  refusée si la demande est déjà `CLOTUREE`.
- `cloturerDemandeAction` refuse tant que `validationCompleteParDG` n'est
  pas `true` — seule condition ajoutée, avant toute la logique métier
  existante de clôture (totale : motif libre ; partielle : motif
  obligatoire).

**Vérification de la règle de clôture à double validation — diagnostic
demandé par Finance/DG, AUCUN écart de code trouvé.** Signalement : le DG
aurait pu « valider complètement » une demande sans que ça corresponde au
comportement attendu (règle non négociable : règlement possible sans le
DG, mais clôture exigeant DEUX actions distinctes — approbation DG PUIS
clôture Finance, jamais l'une sans l'autre ni l'inverse).

- **Séparation par permission, vérifiée dans le seed ET dans la base de
  dev partagée** (requête directe sur `RolePermission`) : le rôle « DG »
  n'a jamais `treso.cloturer_demande`, le rôle « Finance » n'a jamais
  `treso.approuver_validation_complete` — aucun rôle métier réel ne cumule
  les deux (seule l'exception déjà connue et documentée du rôle « Admin »,
  hors circuit métier normal, les cumule).
- **Reproduit en pratique de bout en bout** (comptes de test réels
  Finance/DG/Collaborateur, demande jetable créée pour l'occasion,
  Server Actions appelées directement avec vérification de permission
  intacte, état relu en base à chaque étape — jamais une simple lecture de
  code) :
  1. Finance tente `cloturerDemandeAction` AVANT toute approbation DG →
     refusé (`"La clôture nécessite l'approbation complète du DG au
     préalable."`), confirmé par le message ET par le statut inchangé en
     base.
  2. DG appelle `approuverValidationCompleteAction` → succès,
     `validationCompleteParDG` passe à `true` en base — **mais le
     `statut` de la demande reste strictement inchangé**
     (`VALIDEE_NON_REGLEE` dans le test, jamais `CLOTUREE`) : cette action
     ne fait QUE déverrouiller, elle ne clôture jamais rien par
     elle-même.
  3. DG tente `cloturerDemandeAction` directement → refusé
     (`"Action non autorisée."`, `treso.cloturer_demande` absente de son
     rôle) : le DG ne peut structurellement pas clôturer seul, même après
     sa propre approbation.
  4. Finance appelle enfin `cloturerDemandeAction` → succès, `statut`
     passe à `CLOTUREE` en base seulement à cette étape.
- **Conclusion : comportement déjà rigoureusement conforme à la règle des
  deux validations, à chaque étape, prouvé par l'état réel en base et non
  par supposition.** Aucun correctif de logique nécessaire.
- **Cause probable de la confusion, corrigée par un seul ajout d'affichage** :
  un DG n'a jamais accès à la section « Clôture » (`ClotureActions.tsx`,
  visible seulement avec `treso.cloturer_demande`) — après avoir approuvé,
  son écran ne montre plus qu'une confirmation d'approbation, sans aucune
  indication que Finance doit encore agir séparément. Combiné au fait
  qu'une demande déjà réglée affiche un badge de statut « Réglée » en vert
  (succès), un DG peut raisonnablement conclure que son approbation a
  terminé le dossier. **Correctif appliqué** (`treso/finance/demandes/[id]/page.tsx`) :
  une phrase explicite («&nbsp;Cette approbation ne clôture pas la
  demande : elle reste ouverte tant que l'équipe Finance n'a pas elle-même
  cliqué sur «&nbsp;Clôturer&nbsp;».&nbsp;») s'affiche désormais après une
  approbation DG tant que la demande n'est pas `CLOTUREE`, **uniquement**
  pour un lecteur qui n'a pas `treso.cloturer_demande` (donc jamais
  affichée à Finance, qui voit déjà les boutons de clôture juste en
  dessous — pas de message redondant). Aucun changement de logique, aucune
  nouvelle permission, aucune nouvelle action.
- Nettoyage : demande de test, règlement (annulé pour neutraliser son
  écriture `JournalCaisse`), et historique associés supprimés après
  vérification.

### Circuit de validation des demandes — moteur (commit 3, 2026-10-06)

Les décisions du 2026-10-06 (voir « Services et responsables » plus bas pour les règles du demandeur) appliquées côté
serveur ; les écrans (frise, boutons grisés, files) arrivent au commit 4, les notifications et rappels au commit 5.
**Les commits 3 et 4 se déploient ensemble** : sans les écrans du commit 4, une nouvelle demande d'un collaborateur
reste à l'étape Service (aucun écran pour la valider).

- **Moteur pur** `backend/src/circuitDemande.ts` (57 tests vitest : chaque transition, chaque cas du demandeur,
  la frise) : `determinerParcours` (cas a > b > c > d, dépense directe), `transition` (qui peut agir, vers quelle
  étape), `actionsPossibles`, `messageAttente`, `friseProgression`. **Application en base**
  `backend/src/circuitDemandeDb.ts` : `initialiserCircuit`, `appliquerTransitionCircuit` (changement d'étape
  conditionné à l'étape lue : deux décisions simultanées, une seule passe), `corrigerEtResoumettre`.
- **Modèle** (migration `20261006120000_circuit_validation_demandes`) : `Demande.etapeCircuit` (SERVICE, FINANCE, DG,
  REJET_DG, DECISION_FINALE, TERMINEE, A_CORRIGER, ABANDONNEE ; sans valeur par défaut, chaque création choisit sa
  première étape), parcours figé à la soumission (`etapeServiceRequise`, `etapeFinanceRequise`, `modeEtapeDG` :
  NON_REQUISE / OPTIONNELLE / OBLIGATOIRE), `soumiseAuDG`, `approbationClotureNonRequise`, `niveauRejet` (avec
  `motifRejet`), `tourCircuit`, `descriptionDemandeur` et `LigneDemande.libelleDemandeur` (dernière version écrite
  par le demandeur). `StatutDemande` gagne `ABANDONNEE` (terminal, comme REJETEE et CLOTUREE).
  `calculerStatutDemande` reste la seule fonction du statut : une demande reste EN_ATTENTE_VALIDATION pendant tout
  le circuit. **Aucun champ de la validation complète n'est retiré.**
- **Données existantes** : demandes en cours (en attente, aucune ligne décidée) → étape Finance, Service non requise ;
  toutes les autres → TERMINEE, inchangées (y compris les anciennes demandes aux lignes toutes rejetées, qui restent
  sans issue comme avant).
- **Rejets** : tout rejet mène à « À corriger » (`rejeterDemandeAction`, lignes toutes rejetées) ; REJETEE ne reste
  que pour les anciennes demandes. Le demandeur corrige (lignes, montants, motif, pièce jointe) et resoumet — le
  circuit repart de la première étape applicable, parcours recalculé, tour + 1, version précédente recopiée en JSON
  dans l'historique (`correction_demande`), `descriptionOriginale`/`libelleOriginal` jamais réécrites — ou
  abandonne. **Limite assumée** : une ligne retirée à la correction est supprimée ; ses entrées d'historique
  `validation_ligne`/`rejet_ligne` ne s'affichent plus, mais la version recopiée les contient.
- **Étape DG** (`treso.decider_dg`, nouvelle, donnée par la migration aux rôles qui portent `systeme.reinitialiser` —
  le DG seul —, **jamais** à ceux qui portent `approuver_validation_complete` : en production, Finance et Admin la
  portent aussi ; vérifié sur une base qui reproduit ce cas, seul le DG la reçoit) : validation
  → décision finale Finance, et **vaut l'approbation de clôture** (`validationCompleteParDG`, `dgApprobateurId`) —
  règle unique `DECISION_DG_VAUT_APPROBATION_CLOTURE` ; rejet → retour à la Finance (resoumettre ou renvoyer au
  demandeur). Cas (b) : le DG décide ligne par ligne, décision finale. Cas (a) : approbation de clôture non requise
  (`approbationClotureObtenue`, seule lecture de la règle, utilisée par `cloturerDemandeAction`) ;
  `approuverValidationCompleteAction` la refuse. File « Validations complètes en attente » :
  `VALIDATION_COMPLETE_EN_ATTENTE_WHERE` (jamais les demandes émises par le DG).
- **Deux personnes distinctes pour une validation complète** : le compte qui décide comme Finance
  (`Demande.decideurFinanceId`, posé à la décision Finance, repris par la migration pour les demandes déjà décidées)
  et celui qui approuve comme DG (étape DG : `dgApprobateurId` ; approbation de clôture) ne sont jamais le même, et
  aucun n'est le demandeur — `MESSAGE_DEUX_PERSONNES` dans `transition` (décision Finance après l'étape DG, étape DG
  après une décision Finance) et `refusApprobationCloture` (`approuverValidationCompleteAction`), plus
  `validerComplementaireAction`. Une resoumission après correction remet à zéro ces décisions
  (`decideurFinanceId`, `validationCompleteParDG`, `dgApprobateurId`) : elles portaient sur l'ancienne version,
  l'historique les garde. Test : un compte portant toutes les permissions de décision réussit la première étape et
  échoue à la seconde (vitest, et Playwright dans les deux ordres).
- **Personne ne décide sa propre demande**, sauf la dépense directe saisie par Finance (décision 6, entrée
  `exception_depense_directe` dans l'historique). Le cas (b) se repère par le service nommé « Finance »
  (`SERVICE_FINANCE`) ou par les permissions du RÔLE (`decider_finance`, `effectuer_reglement`,
  `receptionner_retour`) ; le cas (a) par `treso.decider_dg` sur le rôle.
- **Assistant Finance** : garde `modifier_description`, refusée côté serveur tant que la décision finale n'est pas
  prise (`decisionFinalePrise`). Ses actions d'exécution restaient déjà impossibles avant (`montantValide` nul).
- **Permissions de décision jamais délégables** (`PERMISSIONS_DECISION_NON_DELEGABLES` : `decider_finance`,
  `soumettre_dg`, `decider_dg`, `approuver_validation_complete`) : l'octroi est refusé et une délégation existante
  n'est jamais comptée par `getSession()`.
- **Actions** : existantes branchées sur le moteur (`validerLignesAction` — Finance ou DG selon l'étape —,
  `validerTotalementAction`/`validerPartiellementAction` pour la dépense directe, `rejeterDemandeAction`,
  `cloturerDemandeAction`, description et libellés) ; nouvelles dans `treso/circuit/actions.ts` (étape Service,
  soumission et resoumission au DG, décision DG, abandon, correction et resoumission), sans écran avant le commit 4.
- **Commit 4, morceau 1 — écrans Finance** : frise d'avancement `components/tresorerie/FriseCircuit.tsx` (Service,
  Finance, DG si soumise ou imposée, Assistant ; étape en cours, faites, « non requise » ; calcul `friseProgression`),
  affichée sur la page Finance d'une demande ; files par étape sur `/treso/finance/demandes` (Étape Finance — plus le
  reliquat d'une dépense directe —, Rejetées par le DG, Décision finale : `FILES_FINANCE_WHERE`), et l'indicateur
  « À traiter » n° 1 du tableau de bord compte exactement ces files (`DEMANDES_A_TRAITER_FINANCE_WHERE`) ; boutons
  Valider / Rejeter / Soumettre au DG (`CircuitFinanceActions.tsx`, décision ligne par ligne) toujours visibles, grisés
  hors de l'étape de la Finance avec la phrase du moteur (`raisonIndisponible`, la même que le serveur renverrait) ;
  après un rejet du DG : Resoumettre au DG / Rejeter vers le collaborateur (motif obligatoire). Libellés
  d'historique des actions du circuit (`DemandeHistorique`), étapes lisibles (`LIBELLE_ETAPE_CIRCUIT`). Vérifié :
  Playwright 29/29 (chaque étape, avec captures, mobile 390 px).
- **Commit 4, morceau 2 — écran du responsable de service** : `/treso/service` (« Demandes de mon service à
  valider » : demandes à l'étape Service dont le compte est le responsable ACTUEL du service du demandeur,
  `demandesServiceAValiderWhere`, jamais un autre service) et `/treso/service/[id]` (lignes, montant, motif dans la
  version du demandeur, pièces jointes, frise, historique sans la gestion interne Finance ; introuvable — 404 — pour
  tout autre compte) ; boutons Valider / Rejeter (motif de 3 caractères minimum, `rejeterEtapeServiceAction` =
  `rejeterDemandeAction` + rafraîchissement) grisés hors de l'étape avec la phrase du moteur. Aucune permission
  requise : c'est `Service.responsableId` qui désigne le décideur (un responsable sans droit Trésorerie, ex. RH, y
  accède). Menu « Mon service » avec compteur (`NavItem.compteur`), seulement pour un responsable d'au moins un
  service. Le responsable du service du demandeur peut aussi télécharger les pièces jointes de la demande
  (`/api/treso/pieces-jointes/[id]`). Vérifié : Playwright 23/23 (responsable-commercial@, collaborateur de
  Commercial, refus serveur pour le responsable d'un autre service et pour le demandeur).
- **Commit 4, morceau 3 — écrans du DG** : `/treso/dg` (« Étape DG », `treso.decider_dg` : « Soumises par la
  Finance » et « Demandes de la Finance » = cas b ; `demandesEtapeDGWhere`) et `/treso/dg/[id]` (lignes une par une,
  montants, motif, pièces, frise, historique). Demande soumise : Valider (vaut l'approbation de clôture) / Rejeter
  (motif ≥ 3, retour à la Finance). Cas b : décision ligne par ligne avec le composant de la Finance
  (`LignesValidationTable`, sans catégorisation ni libellé), finale, et « Rejeter la demande » (renvoi au demandeur,
  `rejeterDemandeEtapeDGAction`). Boutons grisés hors étape avec la phrase du moteur (règle des deux personnes
  comprise). Menu « Étape DG » avec compteur. File « Validations complètes en attente » conservée pour les demandes
  jamais soumises, sans les demandes du DG connecté (aussi dans les compteurs du tableau de bord Finance et de
  l'accueil). `treso.decider_dg` ouvre aussi les pièces jointes des demandes. Vérifié : Playwright 33/33 (dg@,
  finance@, collaborateur@, responsable-commercial@ : rejet DG puis resoumission, cas b, file, action hors étape
  refusée, deux personnes).
- **Commit 4, morceau 3b — décision 3 et conflit d'intérêts** : `treso.creer_demande` donnée à Finance, Assistant
  Finance et DG (seed, et migration `20261007090000_creer_demande_finance_dg` : rôles portant `decider_finance`,
  `effectuer_reglement` ou `decider_dg`, jamais un nom de rôle ; idempotente) — création et « mes demandes » ouvertes
  par cette permission. **Personne n'exécute l'argent de sa propre demande** (`refusExecutionPropreDemande`) : créer,
  modifier, confirmer (décaisser) ou annuler un règlement, réceptionner un retour. **Limite** : un Assistant Finance
  seul ne peut pas régler sa propre demande, et aucune délégation ne le contourne aujourd'hui (Finance n'a plus
  `effectuer_reglement` dans son rôle, donc ne peut pas le déléguer) — il faut un second compte Assistant Finance.
  Vérifié : migration (3 rôles, rejouée sans effet), Playwright 14/14.
- **Commit 4, morceau 3c — gardes de conflit d'intérêts (2026-10-07)** : `refusExecutionPropreDemande(demande, userId)`
  refuse désormais le demandeur **et le bénéficiaire** (compte du portail, garde 8). `refusConflitInteret(db, cible,
  userId)` (`circuitDemandeDb.ts`) retrouve la demande depuis un règlement, un retour de caisse, une ligne de dépense,
  un remboursement ou un retour exceptionnel, et sert de garde serveur (après le contrôle de permission) à :
  déclaration des dépenses par l'Assistant, détail, ajustement du total, marquage non justifié, justification après
  réception, retour complémentaire (gardes 1, 2) ; proposition, validation et rejet d'un remboursement (garde 3) ;
  saisie, validation et rejet d'un retour exceptionnel post-clôture (garde 4) ; description et libellés de lignes
  (garde 6). **Garde 9** : une dépense directe dont le bénéficiaire est son auteur (Finance pour elle-même) suit le
  cas `DEPENSE_DIRECTE_POUR_SOI` (étapes Service et Finance non requises, étape DG obligatoire, décision du DG vaut
  approbation de clôture) ; sans lignes, le DG décide le montant avec `ValidationActions` sur `/treso/dg/[id]`
  (`validerTotalementAction`/`validerPartiellementAction` acceptent `treso.decider_dg`, le moteur filtrant par
  étape). **Non codés, volontairement** : catégoriser (garde 5) et clôturer (garde 7) sa propre demande.
  `treso.declarer_retour` donnée à Finance, Assistant Finance et DG (seed, migration
  `20261007120000_declarer_retour_finance_dg`, par permission sœur, idempotente) : ils déclarent le retour de leurs
  propres demandes comme tout demandeur. Vérifié : migration (3 rôles, rejouée sans effet), vitest (67 tests du
  moteur, 260 au total), Playwright 22/22 avec un second compte Assistant Finance qui agit à la place du demandeur.
- **Commit 4, morceau 4 — écrans du demandeur et de l'Assistant Finance (2026-10-07)** :
  - **Demandeur** (Collaborateur, et Finance, Assistant ou DG sur leurs propres demandes), `/treso/demandes/[id]` :
    frise, étape en cours ; à « À corriger », niveau et motif du rejet avec **Corriger et resoumettre**
    (`CorrectionDemande.tsx` : lignes, quantités, prix, motif, nouvelle pièce jointe ; une dépense directe n'a que le
    motif) et **Abandonner** (confirmation avant l'action). Badge « À corriger ». Le demandeur voit toujours SA version
    (`descriptionDemandeur ?? descriptionOriginale ?? description`, idem `libelleDemandeur` pour les lignes) — corrige
    un défaut : après une correction, l'ancien libellé (`libelleOriginal`) s'affichait.
  - **Historique** (`DemandeHistorique`) : chaque `correction_demande` s'affiche lisiblement (tour, rejet, montant,
    lignes et décisions) avec « Lignes retirées à cette correction » (`lireVersionCorrection`,
    `lignesRetireesParCorrection`) ; les entrées validation/rejet d'une ligne retirée restent listées. La version
    recopiée porte désormais l'auteur et la date de chaque décision (`decidePar`, `decideAt` ; absents des versions
    antérieures). Le motif de l'achat d'une version n'est pas montré au Collaborateur (gestion interne).
  - **Assistant Finance** (`estExecutantFinance` : règlement ou réception sans `decider_finance`/`decider_dg`) : avant
    la décision finale (`attendDecisionFinale` : ni terminée ni abandonnée), tous ses boutons sont grisés avec
    « En attente de la validation finale. » — `raisonIndisponible` remplace « Action non autorisée. » pour lui ; le
    serveur, lui, refuse comme avant. Ils se dégrisent à la décision finale.
  - **Sa propre demande** (demandeur ou bénéficiaire) : règlement (ajout, modification, confirmation = décaissement,
    annulation), déclaration par l'Assistant, réception, détail, justification, ajustement et remboursement grisés ou
    masqués avec la phrase du serveur (`refusExecutionPropreDemande`).
  - Vérifié : vitest (70 tests du moteur, 264 au total), Playwright 35/35 sur base jetable (collaborateur@,
    responsable-commercial@, finance@, dg@, assistant-finance@ et un second Assistant) : rejet aux niveaux Service,
    Finance (lignes toutes rejetées) et DG (cas b), rejet DG puis renvoi au demandeur, deux corrections avec lignes
    retirées, resoumissions, abandon, DG demandeur corrigeant sa demande, bénéficiaire, mobile 390 px.
- **Commit 4, morceau 5 — nettoyage (2026-10-08)** :
  - **`treso.valider_demande` retirée du DG** (décision 10 ; seed et migration
    `20261008090000_valider_demande_retiree_du_dg`) : la migration la retire des rôles qui portent `treso.decider_dg`
    sans `treso.decider_finance`, sans nommer de rôle ; idempotente. Sur une base qui reproduit la production
    (Finance et Admin avec `approuver_validation_complete`, DG avec `valider_demande`), seul le DG la perd ; un rôle
    combiné DG + Finance la garde. Le DG décide à l'étape DG et approuve la clôture ; il ne fait plus de validation
    complémentaire d'une dépense directe et n'a plus la file « Demandes en attente de validation ».
  - Les écrans de consultation anciennement liés à `valider_demande` acceptent aussi `treso.voir_dashboard_finance`
    (« Toutes les demandes », « Retours en attente » et le détail d'un retour en lecture seule, retours exceptionnels).
  - L'alerte d'accueil « demande(s) en attente de validation » compte exactement les files Finance
    (`DEMANDES_A_TRAITER_FINANCE_WHERE`, jamais l'étape Service), seulement pour un compte avec `treso.decider_finance`.
  - `/delegations` ne propose plus les 4 permissions de décision (`PERMISSIONS_DECISION_NON_DELEGABLES`), qui ne sont
    pas délégables (le serveur les refusait déjà) ; une note l'indique.
  - Une ancienne délégation de `valider_demande` accordée par le DG ne compte plus (calcul dynamique de
    `getSession`), mais la ligne de délégation reste en base.
- **Commit 5 — notifications et rappels (2026-10-09)** : migration `20261009090000_circuit_notifications_rappels`
  (`Demande.etapeCircuitDepuis`, posée à chaque changement d'étape par `circuitDemandeDb.ts`, reprise de l'historique
  pour les demandes existantes ; `Demande.dernierRappelAt`). Logique pure dans `backend/src/circuitNotifications.ts`,
  envoi par le service existant (`notify` : base, cloche, push, e-mail) dans `frontend/src/lib/notificationsCircuit.ts`
  — aucun second système. Après chaque passage d'étape (création comprise), `notifierEtapeCircuit` relit la demande et
  notifie **seulement ceux qui peuvent agir**, mêmes règles que `transition` : Service → responsable actuel du service
  (actif) ; Finance et rejet DG → `decider_finance` ou `soumettre_dg` ; décision finale → `decider_finance` sauf le DG
  qui a validé ; DG → `decider_dg` sauf le décideur Finance ; À corriger → le demandeur, avec niveau et motif ;
  Terminée → le demandeur (montant validé) et `effectuer_reglement` (ni demandeur ni bénéficiaire). Jamais l'auteur de
  l'action, jamais le demandeur (sauf l'auteur d'une dépense directe à l'étape Finance). Une étape sautée ne notifie
  personne. L'ancien « Demande à approuver » envoyé à TOUS les porteurs de `approuver_validation_complete` (Finance et
  Admin en production) est remplacé : « à décider (étape DG) » quand le DG agit à l'étape DG, « à approuver avant
  clôture » seulement si l'approbation reste due (pas après une validation à l'étape DG, pas pour une demande du DG),
  à ceux que `refusApprobationCloture` n'écarte pas. Rejet de l'approbation de clôture : `soumettre_dg` (au lieu de
  `valider_demande`). **Rappels** : à 48 h à la même étape (Service, Finance, DG, rejet DG, décision finale, à
  corriger), aux destinataires actuels de l'étape, au plus un par 24 h et par demande (2026-10-09, au lieu d'un par
  heure) — calculés à la volée après
  l'affichage d'une page du portail (`after()` dans `(dashboard)/layout.tsx`), réservation conditionnée à
  `dernierRappelAt` (deux affichages simultanés : un seul rappel). Vérifié : vitest (22 tests, 293 au total),
  Playwright 31/31 sur base jetable (collaborateur@, responsable-commercial@, finance@, dg@, assistant-finance@, Finance
  et Admin portant l'approbation de clôture comme en production).
- **Vérifié** : vitest (63 tests du moteur, 256 au total) ; migration sur une base jetable portant des demandes dans
  tous les états (aucun écart schéma/base, partie permission rejouée sans effet) ; couche base sur base seedée, 35
  scénarios (cas a à d, dépense directe, rejet et resoumission DG, concurrence, correction avec versions, abandon,
  file DG) ; Playwright, 11 contrôles sur les écrans existants (création → bonne étape, Finance refusée à l'étape
  Service, lignes toutes rejetées → À corriger, Assistant et description, délégation refusée et délégation existante
  ignorée).

### Séparation Responsable Finance / Assistant Finance (2026-09-21)

Séparation stricte des tâches (segregation of duties) au sein de l'équipe
Finance — objectif business confirmé : réduire le risque de fraude en
s'assurant qu'une seule personne ne peut jamais à la fois valider une
dépense ET la régler. Le rôle « Finance » existant (dans son usage métier
« Responsable Finance ») garde la décision (valider/rejeter, clôturer,
alimentation caisse/solde d'ouverture/dépense directe) ; un nouveau rôle
fixe « Assistant Finance » reçoit l'exécution (règlement/décaissement,
réception des retours de caisse).

**Diagnostic préalable (avant toute modification)** — trois actions à
isoler ou confirmer déjà isolées :

| Action | État trouvé |
|---|---|
| `validerTotalementAction`/`validerPartiellementAction`/`rejeterDemandeAction` | Déjà `treso.valider_demande`, isolée — inchangé. |
| `confirmerReglementAction`/`creerReglementAction`/`modifierReglementAction`/`annulerReglementAction` | Déjà `treso.effectuer_reglement`, isolée — inchangé dans son principe, retirée du rôle Finance (voir plus bas). |
| Réception de retour / `marquerDepenseNonJustifieeAction` | Déjà `treso.receptionner_retour`, isolée — inchangé dans son principe, retirée du rôle Finance (voir plus bas). |
| `alimenterCaisseAction` | **PAS isolée** : gardée par `isAdmin() OU treso.effectuer_reglement`, une vérification PARTAGÉE avec le règlement, jamais une permission dédiée. |
| `definirSoldeOuvertureAction`/`corrigerSoldeOuvertureAction` | **PAS isolées** : même garde partagée `isAdmin() OU treso.effectuer_reglement` que l'alimentation — les trois actions du module solde d'ouverture ne faisaient techniquement qu'une seule et même vérification. |
| `creerDepenseDirecteAction` | **Déjà isolée** : `treso.saisir_depense_directe`, une permission dédiée de longue date — aucune isolation nécessaire. |

**Isolation de deux nouvelles permissions** — `treso.alimenter_caisse` et
`treso.corriger_solde_ouverture` (cette dernière couvre volontairement À
LA FOIS `definirSoldeOuvertureAction` — la définition initiale, unique —
ET `corrigerSoldeOuvertureAction` — la correction ultérieure : même écran,
même concept métier de « gérer le solde d'ouverture », jamais deux
permissions pour deux actions du même formulaire). Les trois Server
Actions du fichier `solde-ouverture/actions.ts` pointent désormais vers
ces permissions dédiées au lieu de `treso.effectuer_reglement`.

**Nouveau rôle fixe « Assistant Finance »** — `estAdmin: false`,
`peutRecevoirFeedback: true` (comme les autres rôles non-Admin, valeur par
défaut du champ), **`peutEtreBeneficiaireDelegation: true` DÈS LA
CRÉATION** (voir "Délégation individuelle de permissions" — second cas
explicite après « Collaborateur », pas un oubli : un Responsable Finance
doit pouvoir déléguer au cas par cas l'une des trois actions que
l'Assistant n'a pas par défaut). Permissions par défaut : uniquement
`treso.effectuer_reglement` + `treso.receptionner_retour`.

**Retrait DÉFINITIF sur le rôle « Finance »** (choix produit assumé et
daté 2026-09-21, **volontairement PAS documenté comme un correctif de
bug** — le comportement précédent n'était pas un défaut, c'était le
fonctionnement voulu avant cette tâche) : `treso.effectuer_reglement` et
`treso.receptionner_retour` retirées de ses `RolePermission`, désormais
l'exclusivité du rôle « Assistant Finance ». Le rôle Finance gagne en
contrepartie `treso.alimenter_caisse`/`treso.corriger_solde_ouverture`
(aucune régression : il les avait déjà implicitement via l'ancienne garde
partagée).

- Migration `20260921000000_separation_finance_responsable_assistant`
  (idempotente, `ON CONFLICT DO NOTHING` partout — même schéma que les
  rattrapages `feedback.moderer` précédents) : crée les deux permissions,
  les attribue à Finance, crée le rôle Assistant Finance avec ses deux
  permissions par défaut, puis retire `effectuer_reglement`/
  `receptionner_retour` du rôle Finance. `seed.ts` mis à jour en parallèle
  (nouveau rôle, nouvelles permissions, `rolePermissionMap` réécrite,
  nouveau compte de test `assistant-finance@simassurances.test`) pour
  qu'une base neuve obtienne directement le bon état sans dépendre de
  cette migration.
- `treso/finance/layout.tsx` — **aucune modification de logique
  nécessaire** : la garde OR admettait déjà `treso.effectuer_reglement`/
  `treso.receptionner_retour`, donc le nouveau rôle Assistant Finance y
  accède directement sans changement (confirmé en pratique). Les deux
  nouvelles permissions y ont tout de même été ajoutées par principe (voir
  "Aide-mémoire — permissions actuelles").

**Boutons visibles mais désactivés, jamais absents** (au lieu du masquage
conditionnel `{canX ? <Action/> : null}` déjà en place ailleurs dans le
module) — changement de convention volontaire pour cette tâche
spécifiquement, afin que la séparation des tâches soit LISIBLE sur l'écran
plutôt que de disparaître silencieusement :

- **`ValidationActions.tsx`** — nouvelle prop `disabled` (remplace le
  masquage `{canValider ? ... : null}` de la page appelante) : les 3
  boutons restent visibles, désactivés + message explicite si `disabled`.
- **`ReglementForm.tsx`** (bouton d'entrée "Ajouter un règlement") et
  **`ReglementRow.tsx`** (Modifier/Confirmer/Annuler par règlement) — même
  principe, nouvelle prop `disabled`/reprise de `canEffectuerReglement`
  sans plus jamais conditionner le RENDU du bouton, seulement son état.
  `ReglementsSection.tsx` : `resteARegler > 0` reste la seule condition
  d'affichage (état métier, jamais une permission).
- **`solde-ouverture/page.tsx`** — garde de PAGE élargie (Admin OU
  `corriger_solde_ouverture` OU `alimenter_caisse` OU
  `effectuer_reglement` OU `receptionner_retour`) : un Assistant Finance
  sans délégation doit pouvoir ATTEINDRE cette page pour voir ses boutons
  désactivés, pas se heurter à une redirection en amont. `SoldeOuvertureForm`/
  `SoldeOuvertureCorrection` reçoivent chacun leur(s) prop(s)
  `disabled`/`canCorriger`/`canAlimenter` — les deux boutons d'entrée de
  `SoldeOuvertureCorrection` ("Corriger le solde d'ouverture" et "Nouvelle
  alimentation de caisse") se désactivent indépendamment l'un de l'autre
  (un compte peut avoir reçu une délégation sur l'un sans l'autre).
- **`depenses-directes/nouvelle/page.tsx`** — même principe : garde de
  page élargie (`saisir_depense_directe` OU `effectuer_reglement` OU
  `receptionner_retour`), `DepenseDirecteForm` reçoit `disabled` (désactive
  uniquement le bouton de soumission, tous les champs restent
  consultables/remplissables — l'autorité réelle reste la Server Action).
- **Nav (`(dashboard)/layout.tsx`)** — `canGererSoldeOuverture`/
  `canSaisirDepenseDirecte` élargis avec la même liste de permissions que
  les gardes de page correspondantes, pour que le lien apparaisse dans la
  sidebar de l'Assistant Finance sans délégation (sinon la page serait
  atteignable par URL directe mais jamais découvrable).
- **`/treso/finance/retours` ("Retours en attente")** : à l'origine
  volontairement PAS étendu, laissé en `redirect()` strict sur
  `treso.receptionner_retour` seule — point explicitement signalé sans
  être tranché unilatéralement. **Résolu par la tâche suivante** ("Accès
  lecture seule du Responsable Finance à Retours en attente" ci-dessous) :
  le Responsable Finance y a désormais bien un accès de consultation
  complet, boutons visibles mais désactivés — plus un point ouvert.

**Vérifications, parcours réel + rejeux réseau (comptes de test
uniquement, aucune donnée réelle touchée)** :

- **Assistant Finance** : demande de test vue avec boutons
  validation/rejet visibles et désactivés (`disabled=""` confirmé dans le
  HTML rendu, message explicite affiché) ; rejeu réseau direct de
  `validerTotalementAction` → refusé (`"Action non autorisée."`).
- **Finance (Responsable)** valide normalement la même demande
  (`validerTotalementAction` → succès, statut `VALIDEE_NON_REGLEE`
  confirmé en base).
- **Une fois validée**, Finance voit "Ajouter un règlement" visible mais
  désactivé (`disabled=""` + message confirmés dans le HTML) ; rejeu
  réseau direct de `confirmerReglementAction` (avec un id de règlement
  arbitraire, le contrôle de permission précède toute lecture DB) →
  refusé.
- **Assistant Finance effectue alors, pour de vrai, tout le cycle
  d'exécution sur cette même demande** : crée le règlement (brouillon),
  le confirme (`JournalCaisse` SORTIE créée), puis réceptionne le retour
  déclaré par le collaborateur (`JournalCaisse` ENTREE créée) — les trois
  appels réussissent.
- **Finance garde "Nouvelle alimentation de caisse"/"Corriger le solde
  d'ouverture"/"Nouvelle dépense directe" pleinement fonctionnels** :
  les trois exécutées pour de vrai avec succès (petits montants de test,
  nettoyés après coup — la correction du solde d'ouverture à l'identique
  a un impact net nul par construction, les deux alimentations de test
  d'1 FCFA ont été supprimées directement, faute de mécanisme de
  compensation pour cette action précise).
- **Assistant Finance ne peut faire aucune des trois par défaut** : les
  trois rejeux réseau directs refusés (`"Action non autorisée."`).
- **Délégation ciblée testée pour de vrai** : Finance délègue
  `treso.alimenter_caisse` à l'Assistant Finance via
  `accorderDelegationAction` (le vrai flux de `/delegations`) →
  l'Assistant peut alors effectuer une alimentation de caisse réelle,
  **mais reste refusé sur les deux autres actions non déléguées**
  (`corrigerSoldeOuvertureAction`/`creerDepenseDirecteAction`) — plafond
  strict confirmé. Délégation révoquée après vérification
  (`revoquerDelegationAction`).
- **Flux complet de bout en bout, sans régression sur le verrou de
  clôture déjà vérifié** (voir "Vérification de la règle de clôture à
  double validation" ci-dessus) : demande créée (collaborateur) →
  Responsable Finance valide → Assistant Finance règle et réceptionne →
  Finance tente de clôturer AVANT l'approbation DG → refusé → DG approuve
  la validation complète (`validationCompleteParDG` passe à `true`,
  statut inchangé) → **Assistant Finance tente de clôturer → refusé**
  (`treso.cloturer_demande` reste l'exclusivité du rôle Finance, jamais
  donnée à l'Assistant) → Finance clôture → succès. Confirme qu'aucune
  régression n'a été introduite sur cette logique déjà vérifiée
  précédemment.
- Compte de test `assistant-finance@simassurances.test` créé directement
  en base (seed non rejoué sur cette base de dev partagée, comme pour
  toute nouvelle donnée de seed sur une base déjà initialisée) avec les
  mêmes paramètres que `seed.ts` — conservé comme fixture permanente,
  même statut que les 5 autres comptes de test. Demandes/règlements/
  retours/historique de test supprimés après vérification ; solde de
  caisse revérifié identique avant/après (4 975 000 FCFA).
- `tsc`/`eslint` clean, vrai `next build` réussi (65 routes).

### Accès lecture seule du Responsable Finance à Retours en attente

Suite directe de la tâche ci-dessus : le Responsable Finance, désormais
dépourvu de `treso.receptionner_retour`, se retrouvait totalement
redirigé hors de `/treso/finance/retours` ("Retours en attente") — point
explicitement signalé sans être tranché unilatéralement. Demande
confirmée : garder un accès de CONSULTATION complet (montants,
collaborateurs, statuts), boutons d'action visibles mais désactivés,
jamais un redirect.

- **`retours/page.tsx`** — la garde devient `treso.receptionner_retour`
  **OU** `treso.valider_demande` : le premier obtient un accès complet
  (`disabled={false}`), le second un accès lecture seule
  (`disabled={true}`, bannière explicite en haut de page). Un compte
  n'ayant NI L'UNE NI L'AUTRE (DG, Collaborateur) reste redirigé — dans la
  pratique via la garde plus générale de `finance/layout.tsx` en amont
  (aucune des deux permissions ne fait partie de son ensemble de
  permissions Trésorerie), jamais atteint le `redirect()` propre à cette
  page, mais le résultat observable (redirection) est strictement
  identique à avant.
- **`RetoursEnAttenteTable.tsx`** — nouvelle prop `disabled`, propagée au
  bouton "Réceptionner" (colonne Actions) et à `MarquerNonJustifiee`
  (colonne "Détail des dépenses") : les deux restent visibles, jamais
  retirés du rendu.
- **`MarquerNonJustifiee.tsx`** (partagé avec `RegularisationSummary.tsx`,
  voir "Détail des dépenses sur l'écran de Régularisation") — nouvelle
  prop `disabled` : désactive uniquement le DÉCLENCHEUR ("Marquer non
  justifiée"), jamais le motif déjà enregistré (toujours affiché en pure
  lecture, sans rapport avec `disabled`). L'appel depuis
  `RegularisationSummary` reste inchangé (non concerné, cette tâche ne
  touche que la liste agrégée `/treso/finance/retours`).
- **Message explicite plutôt qu'une répétition par ligne** — une seule
  bannière en tête de page ("Consultation en lecture seule : ...") au lieu
  d'un texte explicatif sous CHAQUE bouton désactivé (contrairement au
  reste du module, ex: `ValidationActions`) : cette page est une liste
  avec potentiellement plusieurs dizaines de lignes, répéter la même
  phrase sous chaque bouton "Réceptionner" et chaque "Marquer non
  justifiée" aurait été redondant et bruyant — adaptation délibérée du
  principe "visible mais désactivé", pas un oubli du message explicatif.

**Vérifications, parcours réel + rejeux réseau (comptes de test
uniquement, aucune donnée réelle touchée)** :

- Demande de test créée → validée (Responsable Finance) → réglée et
  confirmée (Assistant Finance, `treso.effectuer_reglement`) → retour
  déclaré par le collaborateur avec une ligne `SANS_PIECE` (pour exercer
  aussi "Marquer non justifiée").
- **Responsable Finance** : page chargée avec succès (200, jamais un
  redirect), bannière lecture seule présente, liste complète visible
  (référence, collaborateur, montant, mode CAISSE), bouton "Réceptionner"
  ET déclencheur "Marquer non justifiée" tous deux confirmés
  `disabled=""` dans le HTML rendu. Rejeu réseau direct de
  `receptionnerRetourAction` → refusé (`"Action non autorisée."`).
- **Assistant Finance** : page chargée sans la bannière lecture seule,
  bouton "Réceptionner" confirmé SANS `disabled` dans le HTML (seul
  `aria-busy="false"` présent) — puis réceptionne réellement le retour
  avec succès, sans aucune régression par rapport au comportement
  d'avant cette tâche.
- **Collaborateur** (ni `receptionner_retour` ni `valider_demande`) :
  toujours redirigé (intercepté par la garde de `finance/layout.tsx` en
  amont, résultat final identique à avant cette tâche).
- **Piège rencontré et corrigé pendant le nettoyage** : après suppression
  directe de la demande de test, les deux écritures `JournalCaisse`
  qu'elle avait produites (SORTIE 15 000 du règlement, ENTREE 0 de la
  réception) ont survécu avec `demandeId` mis à `null`
  (`JournalCaisse.demandeId` est une relation optionnelle, comportement
  Prisma par défaut `SET NULL` — jamais un blocage de suppression), un
  déséquilibre permanent de -15 000 FCFA sans rapport avec cette tâche
  elle-même. Repéré en revérifiant le solde de caisse avant/après
  nettoyage (4 960 000 au lieu des 4 975 000 attendus) plutôt que supposé
  correct — corrigé en supprimant directement ces deux écritures
  devenues orphelines (aucune information reconstituable ne s'y
  rattachait plus une fois `demandeId` nul, contrairement à une écriture
  encore liée à une vraie demande). Solde de caisse revérifié restauré
  à 4 975 000 FCFA. Enseignement pour toute future tâche de ce type :
  toujours annuler un règlement confirmé (`annulerReglementAction`, crée
  l'écriture compensatoire) AVANT de supprimer la `Demande`/le `Reglement`
  sous-jacents, jamais après.
- `tsc`/`eslint` clean, vrai `next build` réussi (65 routes).

### Traçabilité d'une demande après règlement/clôture

Signalement : une demande réglée + retour réceptionné disparaît (à raison)
des listes "Demandes en attente de validation"/"Retours en attente" — mais
aucun moyen quotidien ne permettait ensuite de la retrouver, en particulier
une fois `CLOTUREE`, où elle semblait avoir complètement disparu.

**Diagnostic fait avant toute correction** :
- **Écran de détail (`treso/finance/demandes/[id]/page.tsx`)** : reste
  bien accessible directement par URL/ID une fois `CLOTUREE` (jamais un
  `notFound()`/crash — la branche `CLOTUREE` a toujours existé), MAIS
  **masquait deux blocs d'information** avant cette tâche : `ReglementsSection`
  (liste des règlements, mode, auteur, dates, liens "Télécharger le
  reçu"/"bon de caisse") n'était tout simplement jamais rendue dans cette
  branche ; et le détail ligne par ligne des dépenses/pièces jointes de
  `RegularisationSummary` (`canGererJustification`, voir "Détail des
  dépenses sur l'écran de Régularisation") restait invisible faute d'être
  transmis. Un règlement réglé-mais-pas-encore-clôturé, lui, affichait déjà
  tout correctement (branche inchangée, jamais concernée par le bug).
- **Écran de reporting (`/treso/finance/reporting`)** : son filtre
  `statut` couvre déjà bien les 11 valeurs de `StatutDemande`, CLOTUREE/
  REGLEE inclus (dérivé de `STATUT_DEMANDE_LABEL`, jamais une liste
  dupliquée). En revanche, ses tableaux sont des **agrégats par Catégorie
  × Objet** (`getReportingRows`), jamais une ligne par demande individuelle
  — rendre une ligne agrégée "cliquable vers le détail" n'a structurellement
  aucun sens (plusieurs dizaines de demandes possibles derrière une seule
  ligne). Le reporting n'a donc PAS été modifié : ce n'est pas l'outil
  pour "retrouver UNE demande précise", et forcer un lien dessus aurait
  été un correctif de façade plutôt qu'une vraie solution.

**Conclusion : les deux (correctif + nouvel écran), pas un choix entre les
deux** — le correctif du détail répare l'information une fois qu'on a
déjà l'ID/la référence ; il manquait toujours un moyen de la RETROUVER
sans la connaître à l'avance, d'où le nouvel écran.

**1. Correctif du détail (`page.tsx`, `RegularisationSummary.tsx`)** :

- Branche `CLOTUREE` : ajoute `<ReglementsSection ... canEffectuerReglement={false} />`
  (si `montantValide > 0`) et passe `showDetail` (nouvelle prop, voir
  ci-dessous) à `RegularisationSummary`. `canEffectuerReglement={false}`
  **inconditionnel** (jamais la permission réelle du lecteur) : une fois
  clôturée, plus AUCUN compte ne peut agir, quel que soit son rôle —
  cohérent avec le bandeau déjà affiché ("plus aucune action n'est
  possible"), jamais une question de permission à ce stade.
- **`RegularisationSummary.tsx`** — `canGererJustification` (action
  "Marquer non justifiée") et `showDetail` (visibilité du détail
  ligne par ligne) sont désormais deux props DISTINCTES (`showDetail`
  défaut = `canGererJustification`, pour ne rien changer à l'appel
  existant côté écran actif) : permet d'afficher le détail en LECTURE
  SEULE (`showDetail` seul) sans jamais proposer une action vouée à
  l'échec côté serveur (`canGererJustification` resterait `false`). Une
  ligne non justifiée sans motif, ni réceptionnée ni gérable, affiche
  désormais "Non justifiée, jamais traitée par Finance." (nouveau texte,
  remplace l'ancien silence — cette branche n'existait pas avant, seule
  `canGererJustification` contrôlait tout le bloc jusqu'ici).

**2. Nouvel écran "Toutes les demandes"** (`/treso/finance/demandes/toutes`,
complément DÉLIBÉRÉ, jamais un remplacement) :

- **`ToutesLesDemandesFiltersForm`/`ToutesLesDemandesTable`** — même
  pattern GET natif que `ReportingFiltersForm`/même pattern `DataTable` +
  lien "Voir le détail" que `DemandesACategoriserTable`. Filtres :
  référence (texte libre, `contains` insensible à la casse), créateur,
  statut — volontairement simple, ce n'est pas un écran d'analyse.
  Aucune pagination (volume toujours modeste, même hypothèse que le reste
  du module).
- **Accès** : `treso.valider_demande` OU `treso.effectuer_reglement` OU
  `treso.receptionner_retour` — couvre Responsable Finance, Assistant
  Finance ET DG, jamais RH ni Collaborateur. Nouveau flag de nav
  `canVoirToutesLesDemandes` (distinct de `canAccesFinanceDemandes`,
  jamais fusionné avec lui) propagé `(dashboard)/layout.tsx` →
  `AppShell.tsx` → `Sidebar.tsx`/`nav.ts`, item `exact: true` (évite qu'il
  s'allume à tort sur `/treso/finance/demandes`, son préfixe strict).
  **Nuance non corrigée, sans rapport avec cette tâche** : visiter cette
  page allume AUSSI "Demandes en attente de validation" dans la sidebar
  (cet item-là n'a pas `exact`) — comportement déjà préexistant pour
  `/treso/finance/demandes/[id]` (le détail), pas quelque chose que cette
  tâche a introduit ni dû corriger (`page.tsx`/`RetoursEnAttenteTable.tsx`
  existants restent intouchés, comme demandé).
- **Jamais de modification des écrans filtrés existants** ("Demandes en
  attente de validation", "Retours en attente") — confirmé par diff vide
  sur `demandes/page.tsx`, `DemandesACategoriserTable.tsx`,
  `retours/page.tsx`, `RetoursEnAttenteTable.tsx`.

**Vérifications, parcours réel (comptes de test, deux demandes créées
pour l'occasion)** :
- Demande réglée + retour réceptionné (jamais clôturée) : absente des
  deux listes filtrées, détail toujours pleinement consultable par
  Finance (déjà correct avant cette tâche, reconfirmé).
- Demande menée jusqu'à `CLOTUREE` (validation → règlement confirmé →
  retour réceptionné → validation complète DG → clôture Finance) :
  détail affiche désormais règlement (montant, mode, auteur, lien "Télécharger
  le reçu"), détail de la dépense déclarée (pièce jointe consultable),
  Personnes intervenantes (Validateur/Régleur/Clôturé par), bandeau de
  clôture et motif — confirmé identique pour un accès Finance ET DG.
- Nouvel écran : les deux demandes de test y apparaissent sans filtre ;
  `?statut=CLOTUREE` isole bien la seconde ; `?reference=...` isole bien
  la première ; les liens "Voir le détail" pointent vers les bons ID.
  Accès confirmé 200 pour Finance/Assistant/DG, redirect confirmé pour
  RH/Collaborateur.
- `tsc`/`eslint` clean, vrai `next build` réussi (66 routes).

**Point découvert pendant la vérification, sans rapport avec cette tâche,
signalé par transparence** : une demande "NOURRITURE DE LA PAUSE"
(référence `DEM-2026-000004`, créée par le compte de test Collaborateur à
10:48 le 2026-09-21, réglée et déjà approuvée par le DG) existait dans la
base de dev partagée sans porter aucun marqueur de donnée de test
(`(à supprimer)` ou équivalent) — elle ne correspond à aucun script créé
par cette session. **Volontairement non touchée** (ni elle, ni son
règlement, ni son retour, ni ses écritures `JournalCaisse`) : pourrait
être un test manuel effectué en parallèle sur cette même base partagée. À
confirmer : s'il s'agit bien d'une donnée de test oubliée, la nettoyer ;
sinon, la laisser suivre son cours normal.

### Budget partagé par Catégorie

> **⚠️ Partiellement REMPLACÉ par le lot J (2026-10-19, plus bas)** : le budget d'une catégorie est un **paramétrage validé par le DG** (date d'effet, seuils, restes
> à chaque validation, alertes orange/rouge) ; `Categorie.budgetAlloue` n'est plus lu ni écrit. La règle « consommé au règlement, jamais plafonné à 0, refus de
> l'ensemble à la confirmation » reste exacte, appliquée au budget EN VIGUEUR. Le reste de cette section décrit l'état d'avant le lot J.

Le budget appartient à la **Catégorie** (nature de la dépense), jamais au
demandeur, au bénéficiaire ni à son service — une enveloppe partagée entre
toutes les demandes de cette catégorie.

- **`Categorie.budgetAlloue`** (`Decimal?`) — `null` = aucune limite.
- L'argent est retiré au moment du **règlement**, jamais à la validation :
  une demande peut être validée totalement sans blocage, seule la
  confirmation d'un règlement vérifie le budget.
- **`getBudgetRestantCategorie`** retourne la valeur brute, **jamais
  plafonnée à 0** (un négatif signale un vrai dépassement).
- Contrôle bloquant dans `confirmerReglementAction`, après la vérification
  `montantValide` déjà existante — sans effet si la demande n'a pas de
  `categorieId` ou si sa Catégorie n'a pas de `budgetAlloue`.
- Aucun renouvellement automatique périodique — l'Admin réajuste
  manuellement `budgetAlloue` si besoin.
- Ancien mécanisme (`Demande.budgetDisponible` par demande,
  `Demande.posteBudgetaireId` en étiquette décorative) **retiré
  définitivement**.

**Budget visible au moment de la catégorisation** — l'écran de
catégorisation Finance (`treso/finance/demandes/[id]/CategorisationForm.tsx`)
affiche, dès qu'une Catégorie est sélectionnée dans le Select, un aperçu
(`BudgetCategorieApercu`) : budget alloué / déjà consommé / restant
disponible. Réutilise directement **`getMontantConsommeCategorie`**
(la même fonction que le contrôle bloquant du règlement, jamais recalculée
séparément) — le `restant` est dérivé inline avec la formule identique à
`getBudgetRestantCategorie` (`budgetAlloue - consomme`), sans rappeler
cette dernière : `budgetAlloue` est déjà disponible dans le tableau
`categories` chargé par la page (`page.tsx`), la rappeler aurait
réintroduit une requête redondante pour une valeur déjà en mémoire (voir
"Diagnostic de latence — requêtes redondantes" plus haut). Calculé une
seule fois côté serveur pour **toutes** les catégories proposables
(`Promise.all`), jamais recalculé au changement de Select côté client —
même volume que `categories`/`objets`, déjà chargé une fois par la page.
Purement informatif : aucune action, aucun blocage ici — le contrôle
bloquant réel reste au règlement (`confirmerReglementAction`), une
catégorie déjà en dépassement reste sélectionnable, Finance est seulement
prévenue à l'avance.

**Mise à jour majeure depuis "Catégorisation par ligne"** (voir cette
section plus bas) : `getMontantConsommeCategorie` ne lit plus directement
les règlements — elle lit désormais `ReglementCategorieAllocation`
(allocation budgétaire EXPLICITE, choisie par Finance à chaque règlement,
jamais un calcul implicite dérivé de `Demande.categorieId`). Tous les
principes ci-dessus (décompte au règlement, jamais plafonné à 0, contrôle
bloquant à la confirmation) restent inchangés — seule la SOURCE du calcul
a changé, nécessaire depuis qu'une demande peut avoir plusieurs lignes de
catégories différentes.

### Dashboard Finance — zone « À traiter » (6 indicateurs)

| # | Indicateur | Définition |
|---|---|---|
| 1 | Demandes en attente de validation | `statut ∈ {EN_ATTENTE_VALIDATION, PARTIELLEMENT_VALIDEE}` **et** `reliquatRejete: false` |
| 2 | Montants validés restant à régler | reste à régler > 0, rien réglé encore |
| 3 | Règlements partiels à compléter | reste à régler > 0, déjà réglé en partie |
| 4 | Fonds remis à régulariser | règlements CAISSE confirmés dont le solde à régulariser ≠ 0 (y compris si aucun retour n'a encore été déclaré) |
| 5 | Retours de fonds en attente de réception | retours non réceptionnés d'une demande toujours `VALIDEE`-équivalente |
| 6 | Dépenses non justifiées à suivre | `DepenseLigne` `SANS_PIECE` dont le règlement lié a un solde à régulariser ≠ 0 |

Le solde de caisse (incluant un éventuel solde d'ouverture) reste affiché
en bandeau **distinct**, jamais comme une 7ᵉ carte « à traiter ». Le
DG voit en plus une section séparée « Validation complète (DG) » (nombre
de demandes en attente de son approbation). Les indicateurs 2 et 3 sont
mutuellement exclusifs ; 4/5/6 peuvent se recouper sur un même règlement.
« Décaissements à régulariser » (demandes entièrement réglées, candidates
à la clôture) n'est plus une des 6 cartes mais reste accessible via un
lien secondaire en bas de page.

### Refonte visuelle du dashboard Finance

Refonte **purement esthétique/structurelle** de `/treso/finance` — aucune
nouvelle règle métier, aucune donnée fictive : chaque ajout visuel
réutilise une fonction de calcul déjà existante ailleurs dans le module,
jamais un second calcul divergent. Palette SIM Assurances inchangée
(bleu `#004B9C`/`#51AEE2`, fond clair) ; `StatCard` et le reste de la
coquille applicative (sidebar, header) **non modifiés**, pour ne jamais
faire dériver le style des autres écrans qui réutilisent ces mêmes
composants partagés (dashboard général, "Mon tableau de bord").

- **Courbe d'évolution du solde de caisse** (`SoldeCaisseTrendChart.tsx`,
  posée dans le bandeau "hero" existant, pour le renforcer visuellement
  plutôt que lui ajouter un élément concurrent) — SVG tracé à la main
  (pas de bibliothèque de graphiques, volume de points toujours modeste).
  Données : **`getEvolutionSoldeCaisse(joursMax = 30)`**
  (`dashboardFinance.ts`) — cumul chronologique RÉEL des écritures
  `JournalCaisse` (ordre `createdAt`, jamais `dateOperation` : c'est
  l'ordre d'écriture qui a réellement fait varier le solde), sur les 30
  derniers jours ou depuis la toute première écriture si le grand livre
  est plus jeune. Le dernier point de la courbe est toujours strictement
  égal à `getSoldeCaisse()`. Retourne aussi `depuis` (date de début
  réellement retenue), pour que les autres graphiques de la page décrivent
  EXACTEMENT la même période. Cas vide (moins de 2 points dans la
  fenêtre) : message clair plutôt qu'un graphique trompeur.
- **Donut Caisse/Banque** (`ReglementsModeDonut.tsx`) — répartition des
  règlements confirmés (non annulés) par mode depuis `depuis`
  (**`getRepartitionReglementsParMode`**, groupée sur `confirmeAt`).
  Anneau vide (`EmptyState`) si aucun règlement confirmé sur la période,
  jamais un anneau à 0% trompeur.
- **Barres de budget par Catégorie** (`BudgetCategorieBars.tsx`) — top 5
  catégories actives ayant un budget alloué, triées par montant consommé
  décroissant (**`getTopCategoriesBudget`**, réutilise directement
  `getMontantConsommeCategorie` — la même fonction que le contrôle
  bloquant du règlement et l'aperçu de catégorisation, jamais un second
  calcul). Barre rouge et texte de dépassement si `consomme > budgetAlloue`
  (le montant affiché reste la valeur brute, jamais plafonnée).
- **Icônes ajoutées** : `trending-up`, `pie-chart` (`icons.tsx`), style
  "outline" identique au reste du jeu d'icônes maison.

**Piège React 19 rencontré et corrigé** : un `<title>` SVG par point de la
courbe (infobulle native au survol) provoquait une erreur d'hydratation —
React 19 hisse automatiquement TOUT élément `<title>` vers `<head>` comme
s'il s'agissait du titre du document, sans distinguer le `<title>`
SVG (décoratif) du `<title>` HTML de métadonnées. Confirmé en reproduisant
l'erreur puis en l'éliminant en retirant ces `<title>` — pas de solution
fiable trouvée pour garder une infobulle native SVG dans ce contexte,
omise volontairement plutôt que de rouvrir ce bug. À garder à l'esprit
pour tout futur graphique SVG maison dans le projet.

#### Cartes "À traiter" : `FinanceActionCard.tsx` (dédié, `StatCard` intact)

Suite à un retour utilisateur, les 6 cartes "À traiter" utilisent
désormais **`FinanceActionCard.tsx`** (nouveau, colocalisé avec la page,
utilisé UNIQUEMENT ici) plutôt que `StatCard` — **`StatCard` lui-même
n'est pas modifié**, aucun autre écran (dashboard général, "Mon tableau de
bord" Collaborateur, section "Validation complète (DG)" sur cette même
page) n'est visuellement affecté. Différences volontaires par rapport à
`StatCard` :

- **Badge d'icône teinté par `tone`** (`bg-{tone}-bg`/`text-{tone}`) —
  contrairement à `StatCard`, qui utilise un aplat bleu uniforme sur
  toutes ses icônes (choix délibéré antérieur, documenté dans
  `StatCard.tsx`, non remis en cause).
- **Barre d'accent verticale sur le bord gauche** (`bg-{tone}`), pas la
  barre horizontale en tête de `StatCard`.
- **Survol combinant élévation ET léger changement de teinte de fond**
  (`hover:bg-{tone}-bg`) plutôt que la seule élévation de `StatCard`.

**Piège Tailwind v4 rencontré et corrigé** : `hover:shadow-elevated-lg`
(pattern déjà utilisé par `StatCard`/`Card` dans tout le projet) **ne
génère aucune règle CSS** — `.shadow-elevated`/`.shadow-elevated-lg`
(`globals.css`) sont des classes CSS ordinaires, jamais enregistrées comme
utilitaires Tailwind (ni `@utility`, ni jeton `--shadow-*`) : un préfixe
de variante comme `hover:` ne peut s'appliquer qu'à un utilitaire que
Tailwind reconnaît. **Confirmé en pratique que ce défaut est resté invisible
partout ailleurs jusqu'ici** (l'effet "ombre plus marquée au survol" de
`StatCard`/`Card` n'a probablement jamais fonctionné). Essais qui n'ont
PAS marché non plus, dans l'ordre : valeur arbitraire `hover:shadow-[...]`
(aucune règle générée, deux ombres séparées par une virgule au niveau
racine du crochet) ; `@utility` maison avec `hover:` préfixé (la classe de
base compile, mais son `hover:` reste sans effet, cause non identifiée
avec certitude malgré plusieurs essais, y compris un nom sans rapport avec
la famille `shadow-*` et un vidage complet du cache Turbopack). **Solution
retenue** : une classe CSS ordinaire avec son **propre `:hover` écrit à la
main** (`.card-shadow-hover:hover { box-shadow: ...; }`, `globals.css`),
appliquée SANS préfixe `hover:` (le survol est déjà dans le sélecteur) —
fonctionne de façon fiable, vérifié en pratique (valeur de `box-shadow`
recalculée au survol réel). `.shadow-elevated-lg` reste inchangée (déjà
sans effet en `hover:` partout où elle est utilisée) : la corriger
globalement aurait changé visuellement `StatCard`/`Card` sur tous les
autres écrans, hors périmètre de cette tâche.

#### Cartes "Analyse" cliquables

Les deux cartes de la section "Analyse" redirigent désormais vers l'écran
de reporting existant — **aucun nouvel écran créé**, `Card` (composant
partagé) non modifié : la variante cliquable est construite directement
dans `treso/finance/page.tsx` (un `<Link>` stylé comme `Card` + le même
langage d'interaction que `FinanceActionCard`, élévation + flèche
discrète).

- **Donut "Règlements par mode de paiement"** → `/treso/finance/reporting?du=<depuis>`
  — `depuis` est la date de début RÉELLE de la fenêtre du donut/de la
  courbe (`getEvolutionSoldeCaisse`), reprise telle quelle. Le reporting
  supporte déjà un filtre de période en GET (`du`/`au`,
  `parseReportingFilters`) : aucun nouveau paramètre ajouté côté
  reporting, vérifié avant d'écrire ce lien.
- **Barres "Suivi budgétaire — catégories les plus consommées"** →
  `/treso/finance/reporting#suivi-budgetaire` — `/treso/finance/categories`
  (écran de gestion des Catégories ouvert à Finance) a été explicitement
  écarté : cet écran, pour un utilisateur Finance non-Admin, ne montre
  JAMAIS le budget partagé ni sa consommation (limité à créer/supprimer,
  voir "Gestion des Catégories/Objets ouverte à Finance") — la section
  "Suivi budgétaire" du reporting (déjà existante, `getReportingSuiviBudgetaire`,
  **toutes** les catégories avec budget, pas seulement le top 5 du
  dashboard) est le seul écran qui montre réellement "le détail complet du
  budget par catégorie" demandé. Ancre `id="suivi-budgetaire"` ajoutée sur
  cette section (seul changement apporté à `reporting/page.tsx`).

### Reporting et export

> **⚠️ REMPLACÉ par le lot F (2026-10-21, plus bas) pour tout le tableau « par demande » et ses feuilles annexes** : un SEUL tableau (demande → articles →
> événements) sur la page et sur une SEULE feuille Excel « Reporting ». Les feuilles Demandes, Retours de caisse, Mouvements banque, Retours externes et Fonds remis n'existent
> plus (ni `reportingDemandeLigne.ts`, `reportingRetourCaisse.ts`, `getReportingParDemande`, `getReportingRetoursCaisse`, `getReportingFondsRemis`). Restent : la synthèse par catégorie
> (feuille renommée « Synthèse par catégorie »), le suivi budgétaire, le Dashboard et le Journal de caisse. La suite de cette section décrit l'état d'AVANT le lot F.

`backend/src/reporting.ts` / `treso/finance/reporting/page.tsx` / export
Excel. **Depuis le 2026-10-08 : une seule ligne par demande** (voir « Retouches Trésorerie du 2026-10-08 » plus bas) —
feuilles : Demandes (une ligne par demande), Mouvements banque, Retours externes, Fonds remis, Journal de caisse,
Reporting (synthèse par catégorie/objet), Suivi budgétaire, Dashboard.

Colonnes du tableau agrégé (par Catégorie puis Objet) :

| Colonne | Formule |
|---|---|
| Demandé | somme de tous les montants, tout statut confondu (y compris `REJETEE`) |
| Validé | somme de `Demande.montantValide` |
| Restant à valider | `max(0, Demandé − Validé)` |
| Réglé / Réglé Caisse / Réglé Banque | règlements confirmés non annulés, ventilés par mode |
| Validé restant à régler | `max(0, Validé − Réglé)` |

**« Fonds remis » (seul) désigne toujours un montant strictement Caisse**
(feuille/section dédiées, `mode: "CAISSE"` explicite) — à ne jamais
confondre avec **« Fonds remis (Caisse + Banque) »**, libellé spécifique à
`RegularisationSummary`/`ARegulariserTable` où le montant (`getTotalRegle`)
agrège les deux modes. Tout nouvel écran doit choisir le bon libellé selon
la fonction de calcul utilisée.

Libellés utilisateur actuels (écran/PDF/Excel — noms de champs Prisma
inchangés) : « Écart » → **Solde à régulariser**, « Dépense déclarée » →
**Dépense effectuée**, « Montant décaissé » → **Fonds remis**.

Filtres disponibles : période, demandeur, **bénéficiaire** (distinct du
demandeur), service, catégorie/objet, mode, statut, type de demande.

### Retouches Trésorerie du 2026-10-08 (catégorie obligatoire, retour nul, reporting par demande)

Aucune migration, aucun droit ni garde de conflit d'intérêts modifié, aucune écriture comptable existante touchée.

- **Catégorie obligatoire pour valider** (⚠️ depuis le lot I, seulement à partir d'une date fixée par la Finance, nulle = jamais : voir « Lot I ») (`backend/src/categorisationObligatoire.ts`, pur, partagé serveur/écran) : une
  ligne VALIDÉE doit porter une catégorie, une ligne rejetée non. Serveur : `validerLignesAction` (Finance à l'étape
  Finance et à la décision finale, DG pour les lignes du cas b, nouvelle décision après une correction — les lignes
  repassent en attente), `validerTotalementAction`/`validerPartiellementAction`/`validerComplementaireAction` (dépense
  directe sans ligne, y compris le DG pour une dépense directe de la Finance pour elle-même). Écran : « Valider » grisé
  par ligne avec la phrase, « Valider totalement / partiellement / complémentaire » grisés pour une dépense directe sans
  catégorie (« Rejeter » reste possible). Non concernés (ne valident aucune ligne) : validation de l'étape Service,
  validation du DG d'une demande soumise (la Finance décide ensuite les lignes), approbation de clôture. Retirer la
  catégorie d'une ligne déjà validée n'a aucun chemin : `categoriserLigneAction` refuse une ligne décidée et exige une
  catégorie, `categoriserDemandeAction` refuse hors attente, une catégorie utilisée ne se supprime pas. Il n'existe pas de
  bouton « tout valider » : la décision groupée est l'unique « Enregistrer les décisions » de `validerLignesAction`.
- **Retour nul** (`backend/src/retourNul.ts`) : quand le montant à rendre calculé vaut 0 sur un règlement Caisse, la
  réception (`receptionnerRetourAction`, bouton « Constater le retour nul ») n'écrit **aucun** mouvement dans
  `JournalCaisse` ; l'historique de la demande reçoit `retour_nul_constate` (auteur, date, heure, montants). Mêmes
  gardes qu'avant (`treso.receptionner_retour`, jamais le demandeur ni le bénéficiaire) ; réception désormais
  conditionnée (`updateMany` sur `estReceptionne: false` : deux clics simultanés, une seule écriture). Côté
  collaborateur, quand un retour a déjà tout couvert, plus de bouton de déclaration mais « Rien à rendre… » ;
  `creerRetourCaisseAction` refuse aussi ce cas. Le chemin de l'Assistant reste : déclarer (« Aucun retour du
  collaborateur »), détailler, constater.
- **Reçu PDF du retour** (`GET /api/treso/retours/[id]/recu`, `lib/pdf/RetourReceiptDocument.tsx`, styles partagés
  avec `ReceiptDocument`) : disponible dès que le retour est réceptionné ou constaté nul ; référence
  `<demande>-RC<rang>` (rang parmi les retours réceptionnés de la demande, ordre de réception) ; accès = celui de
  l'écran du retour (`receptionner_retour`, `valider_demande`, `voir_dashboard_finance`) ou le créateur de la demande ;
  404 tant que non réceptionné, 403 sinon. Liens sur le détail Finance du retour et sur l'écran du collaborateur.
- **Reporting une ligne par demande** (`backend/src/reportingDemandeLigne.ts` pur + `getReportingParDemande` dans
  `reporting.ts`, requêtes groupées) : écran (`ReportingDemandesTable`, en tête de page, synthèses par catégorie
  conservées en dessous) et feuille Excel « Demandes » ont les mêmes colonnes (`COLONNES_REPORTING_DEMANDE`) :
  Référence, Créée le, Type, Statut, Étape du circuit, Demandeur, Service, Bénéficiaire, Lignes d'articles, Demandé,
  Validations (Service, Finance, DG), Validé, Règlements, Réglé, Dépenses, Dépensé, Dont justifié, Retours de caisse,
  Remboursements, Ajustements et régularisations, Retourné, Solde. Cellules multi-valeurs = un élément par ligne.
  Totaux = mêmes règles que `getTotalRegle`/`getDepensesDeclarees`/`getRetoursRecus`/`getEcart`. Feuilles retirées :
  Validations, Règlements, Retours de caisse, Régularisations, Dépenses effectuées, Dépense sans pièce formelle,
  Compléments et remboursements ; leurs huit fonctions `getReporting…Detail` (et `parseMontantValideCetteEtape`) ont
  été supprimées de `reporting.ts` (2026-10-09, 534 lignes).
- Vérifié : vitest (24 nouveaux tests, 364 au total), tsc, eslint, `next build` ; base PostgreSQL 16 jetable
  (migrations depuis zéro, `migrate diff` vide) ; Playwright 47/47 (refus serveur par rejeu de la Server Action, rejet
  sans catégorie accepté, dépense directe catégorisée puis validée, retour nul de bout en bout sans écriture de caisse,
  reçu 200/403/404, Assistant bénéficiaire grisé, reporting et export sur une ligne par demande, filtre bénéficiaire,
  mobile 390 px).

#### Soumission au DG ligne par ligne (2026-10-10, suite des retouches)

> **⚠️ Partiellement REMPLACÉ par le lot B (2026-10-15, plus bas)** : la règle 4 « décision finale bloquée tant qu'une ligne attend le DG »
> et l'étape « Décision finale » ne s'appliquent plus aux demandes à articles (la Finance décide article par article, sans attendre le DG ;
> l'étape se déduit des articles). Le reste (soumission ligne par ligne, DG définitif, clôture règle 5, notifications) tient.

Migration idempotente `20261010100000_lignes_soumises_dg` (aucun rôle ni permission créés) : `LigneDemande.soumiseAuDG`,
`soumiseDGAt`/`soumiseDGParId`, `decisionDG` (enum `DecisionLigneDG` : VALIDEE/REFUSEE, `null` = en attente du DG),
`decisionDGAt`/`decisionDGParId`, `motifRefusDG`. La décision finale de la ligne reste `statutValidation`.
- **Règles** (moteur pur `circuitDemande.ts`, tests `circuitLignesDG.test.ts`) : à l'étape Finance (ou à la décision
  finale, ou pendant que le DG décide), la Finance (`treso.soumettre_dg`) soumet les lignes choisies
  (`SOUMETTRE_LIGNES_DG`, catégorie obligatoire, `refusSoumissionLignes`) ; la demande passe ou reste à l'étape DG. Le DG
  (`treso.decider_dg`) ne voit et ne décide que les lignes soumises, une par une (`DECIDER_LIGNE_DG`, motif ≥ 3 au refus) ;
  la dernière décidée passe la demande à la décision finale. Une ligne rejetée revient à la Finance : resoumise, ou
  refusée définitivement à la décision finale. **DG définitif** (décision du 2026-10-10, `refusDecisionsFinales`) : une
  ligne validée par le DG reste validée (son auteur et sa date sont gardés), une ligne refusée par le DG n'est jamais
  validée par la Finance seule, et la Finance ne rejette plus la demande entière dès qu'une ligne est validée par le DG.
  **Décision finale bloquée** tant qu'une ligne soumise attend le DG (`MESSAGE_LIGNES_EN_ATTENTE_DG`). Deux personnes :
  un compte qui a décidé une ligne comme DG ne prend pas la décision finale. Catégorie d'une ligne soumise (en attente ou
  validée) verrouillée.
- **Clôture (règle 5, un seul endroit)** : `approbateurClotureParLignesDG` + constante
  `APPROBATION_CLOTURE_SI_TOUTES_LIGNES_VALIDEES_PAR_DG` — la décision finale vaut approbation de clôture du DG (au nom
  du DG qui a validé) seulement si toutes les lignes validées l'ont été par le DG ; sinon le DG l'approuve à la fin.
- **Inchangés** : cas b (DG obligatoire, il décide toutes les lignes d'un coup, `validerLignesAction`), dépense directe
  sans ligne (soumission et décision de la demande entière, étape « Rejet DG »), garde 8, rappels (48 h puis 24 h ; une
  soumission complémentaire à l'étape DG ne change pas `etapeCircuitDepuis`).
- **Base** (`circuitDemandeDb.ts`) : `soumettreLignesAuDG`, `deciderLigneDG`, verrou `SELECT … FOR UPDATE` sur la demande
  (aussi dans `appliquerTransitionCircuit`) pour que deux décisions simultanées ne manquent jamais le passage à la
  décision finale. Actions `soumettreLignesAuDGAction` / `deciderLigneDGAction` (`treso/circuit/actions.ts`), tout refus
  annule la transaction. Historique : `soumission_lignes_dg`, `validation_ligne_dg`, `refus_ligne_dg` (visibles du
  collaborateur, comme `soumission_dg`).
- **Écrans** : Finance (`LignesValidationTable` : état DG par ligne, cases « Soumettre / Resoumettre au DG », décisions
  verrouillées selon le DG ; plus de bouton « Soumettre au DG » de la demande entière), DG (`DecisionLignesDG` : lignes
  soumises seulement), frise (« 2 lignes sur 4 soumises · 1 en attente… », `detailLignesDG`).
- **Notifications** : le DG à chaque soumission ; la Finance qui peut agir (`decider_finance` ou `soumettre_dg`) à chaque
  rejet (`notificationRefusLigneDG`) — le rejet de la dernière ligne en attente n'envoie que la notification de décision
  finale (décompte validées/refusées), jamais deux.
- **Rattrapage** (décision du 2026-10-10, selon l'étape) des demandes soumises par l'ancien circuit : toutes leurs lignes
  « soumises » ; étape DG : en attente ; décision finale : validées par le DG (auteur et date de son approbation) ; rejet
  DG : refusées (motif du rejet) et la demande passe à la décision finale ; terminées : historique seulement.
- Reporting : colonne « Validations » complétée par ces actions (sinon incomplète). `supprimerUtilisateurAction` compte
  les 2 nouvelles relations vers `User`.
- Vérifié : vitest (31 tests, 396 au total), tsc, eslint, `next build` ; migration depuis zéro (72) et sur une base dans
  l'ancien état (rattrapage contrôlé ligne par ligne, rejeu sans effet), `migrate diff` vide ; Playwright 39/39
  (soumission partielle, rejet puis resoumission, blocage et rejet serveur de la décision finale, DG définitif côté
  serveur, clôture mixte et tout-DG, notifications, historique, mobile 390 px).

- **« Soumettre au DG » par article, raisons visibles (lot 2, 2026-10-13)** : diagnostic d'un clic « sans effet » en production — le
  serveur ne se tait jamais (chaque refus de `soumettreLignesAuDG` renvoie sa phrase), c'est l'écran qui ne montrait ni bouton ni
  raison (aucune case sans `treso.soumettre_dg`, raison de l'article calculée mais jamais affichée, bouton global grisé sans
  phrase). Aucune règle ni contrôle serveur changé. Chaque carte d'article porte un bouton « Soumettre au DG » (« Resoumettre »
  après un refus du DG), **toujours visible**, grisé avec sa raison en dessous (`RaisonVisible`, texte foncé ≥ 14 px, jamais le
  gris pâle). Cases à cocher et bouton global conservés (« Cochez au moins un article. »). Phrases dans
  `backend/src/soumissionDGEcran.ts` (pur, testé) : `raisonSoumissionDemande` (assistant en attente de la validation finale →
  demande émise par la Finance « le DG la décide d'office » / par le DG « non requise » → permission absente « Votre rôle n'a pas la
  permission de soumettre au DG. Contactez un administrateur. » → phrase du moteur, via `transition` avec un article fictif
  soumettable), `raisonSoumissionArticle` (article non catégorisé : « Catégorisez cet article avant de le soumettre au DG. »),
  `raisonBoutonGlobalSoumission`, `bandeauEtapeDG`. Bandeau en tête de liste à l'étape DG quand un article attend le DG (le texte
  ajoute que la soumission d'autres articles reste possible, règle du moteur). Test e2e : `e2e/soumission-dg-article.mjs` (31 contrôles).
  **À vérifier en production** : le rôle Finance porte-t-il `treso.soumettre_dg` ? La migration `20261006100000` ne l'a donnée qu'aux
  rôles ayant `valider_demande` SANS `approuver_validation_complete`.
- **Détail des dépenses sans retour (2026-10-10)** : l'Assistant Finance détaille directement depuis la demande (`detaillerDepensesReglementAction`, règlement Caisse, demande non clôturée) ; le détail est rangé dans une fiche de régularisation (`RetourCaisse` créé d'office, `estFicheRegularisation`), montant à rendre = remis − détaillé (`calculerMontantARetournerNet`, inchangée) ; une déclaration ultérieure du collaborateur complète cette fiche (`completerFicheRegularisation`), la réception écrit seule en caisse ; retour nul possible, plus préalable.
- **Correction du détail par l'Assistant (2026-10-10, suite du constat)** : tant que la demande n'est pas clôturée (réouverture exceptionnelle : règle existante), ni la réception du retour (retour nul compris) ni un signalement ne conditionnent plus la correction (`detaillerDepensesRetourAction`, `modifierDepenseDetailleeAction`, `detaillerResteAction`) ; un signalement actif reste résolu par la correction. **Pas de suppression** : une ligne se corrige par modification (libellé, montant, type avec ou sans pièce formelle, pièce jointe), motif obligatoire. Aucune dépense n'a d'écriture de caisse : correction sur l'enregistrement ; retour à total fixé (déclaré, ou réceptionné : remis − retourné, lié à l'écriture de la réception) → l'écart va dans la ligne de reste, une hausse au-delà est refusée (`planModificationDepense`) et un changement du montant rendu passe par complément / remboursement ; fiche de régularisation → total libre, montant à rendre recalculé.
- **Reste « Dépenses non détaillées »** : calculé (ligne réécrite à chaque correction, ni modifiable ni supprimable), affiché comme reste avec « Détailler » (`detaillerResteAction`, `planAjoutLignes`) qui le transforme en vraies lignes. **Un seul composant** `components/tresorerie/DetailDepensesRetour.tsx` (totaux `totauxDetailRetour` : remis, détaillé, reste, sans pièce formelle, retourné ; lignes « Modifier » ; reste « Détailler ») sur l'écran du retour et dans la Régularisation de la demande ; l'écran du retour affiche aussi l'historique de la demande. Le collaborateur voit les lignes à jour en lecture seule et l'historique.
- **Historique** : `detaillage_retour` (« Dépenses détaillées par l'Assistant Finance » : saisie et « Détailler »), `modification_depense` (JSON avant/après dont le type, motif, phrase `resumeModificationDepense`), anciennes entrées `suppression_depense` toujours lisibles ; aucune migration ; la « catégorie » d'une dépense = son type (justifiée / sans pièce formelle), `DepenseLigne` n'ayant pas de catégorie.

### Autonomie des articles (chantier en cours, lots A à F — décisions validées le 2026-10-13)

Objectif : qu'un article d'une demande vive sa vie propre (bénéficiaire, pièces, décision, règlement, retour), sans casser le
circuit. Chantier livré **par lots A à F, déployés en production seulement ensemble** : un état intermédiaire doit être sûr
(jamais incohérent), pas forcément complet. Décisions validées, à appliquer telles quelles :

1. **Étape Service** : le responsable valide la demande entière, avant la Finance. L'autonomie des articles commence à la Finance.
2. **Un règlement concerne un seul article.**
3. **Validation du DG** : comportement actuel conservé (règle des deux personnes), appliqué par article.
4. **Article rejeté : définitif.** Si tous les articles sont rejetés, la demande repart en correction comme aujourd'hui.
5. **Clôture** : au niveau de la demande, seulement quand tous les articles sont terminés. Retour de caisse et régularisation par article dès qu'il est réglé.
6. **Garde 8** : bloquée si le compte est créateur ou bénéficiaire de l'article concerné.
7. **Statut affiché** : les 11 valeurs sont conservées ; libellé « En cours » + compteur d'articles traités.
8. **Budget** : consommé au règlement, jamais à la validation.
9. **Devise** : unique par demande. **Date de livraison** : commune à la demande.
10. **Reporting** : une ligne par demande pour l'instant.
11. **Rappels 48 h** : un chronomètre par demande, remis à zéro à chaque événement d'un article.

#### Lot A — bénéficiaire et pièces jointes par article, « Appliquer à tous » (2026-10-14)

Ni le circuit, ni les étapes, ni les décisions, ni le règlement, ni les retours ne changent. Migration additive idempotente
`20261014090000_articles_beneficiaire_pieces` : `LigneDemande.beneficiaireType`/`beneficiaireUserId`/`beneficiaireNom`
(facultatifs, **vide = hérite**) et `PieceJointe.ligneDemandeId` (facultatif, clé `SET NULL`, plusieurs pièces par article,
index). **Aucune colonne sur `Reglement`.**

- **Héritage** (`backend/src/beneficiaireArticles.ts`, pur, partagé serveur/écran/PDF) : `Demande.beneficiaire*` reste le
  bénéficiaire PAR DÉFAUT ; un article sans bénéficiaire propre en hérite. Les lignes existantes en base héritent toutes
  (aucune reprise de données). Un article dont le bénéficiaire égale la valeur commune **n'enregistre rien** (règle appliquée
  aussi côté serveur, `choixPropreArticle`, jamais seulement par le formulaire). Deux noms libres sont le même bénéficiaire à
  la casse et aux accents près.
- **Pièces** : une pièce d'article porte `demandeId` ET `ligneDemandeId` ; la **pièce commune** reste sur la demande
  (`ligneDemandeId` vide), n'est jamais dupliquée, et s'affiche « Pièce commune » sous chaque article dès qu'au moins un
  article a un bénéficiaire ou des pièces propres (`detailsArticles`, `VueDetailsArticles.detaille`). Une ligne retirée à la
  correction laisse ses pièces sur la demande (clé `SET NULL`) : elles deviennent des pièces communes (limite assumée).
- **Formulaire** (`DemandeForm`) : bloc « Détails communs » (bénéficiaire en 3 modes + pièce commune + bouton « Appliquer à
  tous les articles ») ; sous chaque article « Détails de l'article » (`DetailsArticleEditeur`) avec le badge « Identique aux
  autres » / « Personnalisé », plusieurs pièces (`PiecesJointesMultiples`) et le lien « Rétablir la valeur commune ».
  « Appliquer à tous » remet le bénéficiaire de tous les articles sur la valeur commune (les pièces propres sont gardées) ;
  **confirmation si au moins un article est personnalisé**. La date de livraison et la devise restent dans l'en-tête.
- **Correction / resoumission** : `CorrectionDemande` et `corrigerEtResoumettre` portent le bénéficiaire (`undefined` =
  inchangé, `null` = hérite) et les nouvelles pièces de chaque article ; les pièces déjà jointes sont conservées ; la version
  recopiée dans l'historique mentionne le bénéficiaire propre d'un article. Le bénéficiaire par défaut de la demande n'est pas
  modifiable à la correction.
- **Affichage** : demandeur, responsable de service, DG et Finance montrent le bénéficiaire et les pièces de chaque article
  (`DetailsArticle`/`detailsArticleDe`) ; l'en-tête, les listes, les reçus (règlement et retour), le bon de caisse et le
  reporting disent **« Plusieurs bénéficiaires »** quand les articles diffèrent (`nomBeneficiaireDemande`), jamais un seul nom
  à tort. Filtre et options du reporting : bénéficiaire de la demande **ou** d'un article.
- **États intermédiaires sûrs** : (1) **garde 8** et **notifications** (« Demande à régler ») écartent le créateur et le
  bénéficiaire de N'IMPORTE QUEL article (`comptesConcernesDemande`, `refusConflitInteret`, `beneficiairesArticlesUserIds`) ;
  (2) **le règlement est refusé** (création, modification, confirmation) tant que les articles à payer n'ont pas tous le même
  bénéficiaire : « Cette demande a plusieurs bénéficiaires : le règlement par article arrive prochainement. » **(⚠️ blocage LEVÉ par le lot D : chaque article se règle avec SON bénéficiaire)** — seuls les articles
  VALIDÉS comptent quand il y en a (un article rejeté n'est jamais payé). L'annulation d'un règlement existant n'est pas bloquée.
- **Téléchargement des pièces** : droits de la demande inchangés, étendus au bénéficiaire d'un article. Un compte qui est
  bénéficiaire d'un article ne peut plus être supprimé définitivement (`supprimerUtilisateurAction`).
- Vérifié : vitest (18 tests dans `beneficiaireArticles.test.ts`), tsc, eslint, `next build`, migration depuis zéro et rejouée
  sans effet (`migrate diff` vide), `e2e/articles-beneficiaire-pieces.mjs` 34/34 (création par le vrai formulaire, base,
  affichage demandeur/Finance, droits de téléchargement, règlement bloqué, correction) et `soumission-dg-article.mjs` 31/31.

#### Lot B — décision Finance par article, statut et étape déduits des articles, files par article (2026-10-15)

Applique les décisions 3, 4, 5, 6, 7, 8 et 11 de la section « Autonomie des articles ». Ni le règlement par article (lot D), ni les retours (lot E),
ni le reporting (lot F) ne changent : le règlement reste au niveau de la demande (pot commun).

**Modèle d'état d'un article** (module pur `backend/src/etatArticles.ts`, `etatLigneCircuit(ligne, mode)`) :

| État | Quand | Qui l'attend |
|---|---|---|
| `A_DECIDER` | `EN_ATTENTE`, non soumis au DG | Finance |
| `CHEZ_DG` | soumis, sans décision du DG (cas b `OBLIGATOIRE` : tout article en attente) | DG |
| `VALIDEE_DG_A_CONFIRMER` | validé par le DG, `statutValidation` encore `EN_ATTENTE` | Finance (confirme, ne peut pas rejeter : DG définitif) |
| `REFUSEE_DG_A_TRANCHER` | refusé par le DG | Finance (resoumet au DG ou rejette définitivement, jamais valide seule) |
| `VALIDEE` / `REJETEE` | décision finale | personne — **définitif**, jamais de dévalidation |

- **Décision par sous-ensemble** : `validerLignesAction(demandeId, decisions[])` accepte une décision (valider, ou rejeter avec motif ≥ 3) pour un
  SOUS-ENSEMBLE d'articles, à des moments différents ; plus aucune obligation de couvrir toutes les lignes. La règle 4 (décision finale bloquée par le DG)
  **disparaît** : la Finance décide les articles qu'elle ne soumet pas pendant que le DG examine les autres. Tout passe par `deciderArticles`
  (`circuitDemandeDb.ts`) : verrou `FOR UPDATE`, `transition` du moteur, écriture des articles, **décideur Finance par article**
  (`LigneDemande.decideurFinanceId`, posé à une VALIDATION par la Finance seulement — rejeter n'engage pas d'argent), recalcul du montant validé,
  étape déduite, chronomètre remis à zéro, historique (une entrée par article + `decision_circuit`).
- **Étape DÉDUITE des articles** (`etapeDepuisArticles`) : Service / À corriger / Abandonnée restent posées explicitement ; sinon **Finance** dès
  qu'un article l'attend (prioritaire quand Finance et DG ont chacun des articles), **DG** s'il ne reste que des articles chez lui, **Terminée**
  quand tous sont traités avec au moins un validé, **À corriger** quand tous sont rejetés (comme avant, niveau Finance ou DG). La colonne
  `Demande.etapeCircuit` est CONSERVÉE et tenue à jour (rappels, file du Service, reporting la lisent) ; `REJET_DG` et `DECISION_FINALE` ne sont plus
  produits pour une demande à articles (gardés pour la dépense directe et les anciennes demandes, déduits des articles à l'affichage).
- **Statut déduit** (`statutDepuisLignes`, appelée par `calculerStatutDemande` qui reste le seul point d'écriture) : l'énumération garde ses 11
  valeurs (aucune migration d'enum). Tant qu'un article n'a pas de décision finale : `EN_ATTENTE_VALIDATION` (aucun validé) ou `PARTIELLEMENT_VALIDEE`,
  **affichés « En cours (x/n traités) »** (`affichageStatutDemande`, `libelleEnCours`). Tous traités avec au moins un validé : le statut suit le
  règlement du SEUL montant validé → **« Réglée » est atteignable avec un article rejeté** (défaut de l'ancienne règle, qui comparait à la somme
  demandée). Tous rejetés : `EN_ATTENTE_VALIDATION` + à corriger. Sans article (dépense directe) : règle d'origine inchangée.
- **Montant validé = somme des articles validés**, recalculée après chaque décision (colonne `montantValide` conservée et resynchronisée par
  `calculerStatutDemande` si elle dérive). **Règlement possible dès qu'un article est validé** (`peutEffectuerReglement` inchangée, sur `montantValide`) ;
  l'Assistant Finance n'attend plus « la validation finale » : `executionOuverte` = au moins un article validé ; description/libellé/motif d'un article
  par l'Assistant : seulement sur un article VALIDÉ.
- **Rejet de la demande entière** (`REJETER`) : possible tant qu'AUCUN article n'est décidé ni examiné par le DG ; **interdit dès qu'un article est
  validé** (ou validé par le DG), et — décision prise, plus stricte que la demande — dès qu'un article est rejeté ou chez le DG (un article rejeté est
  définitif, or le renvoi en correction remet tous les articles à zéro : on rejette alors les articles restants un par un, et « tous rejetés » renvoie
  en correction). `corrigerEtResoumettre` refuse aussi une demande dont un article est validé.
- **Règle des deux personnes et garde 8** : le décideur Finance (colonne + chaque article, `decideursFinanceDemande`) et l'approbateur DG (colonne +
  chaque décision d'article, `decideursDGDemande`) sont deux comptes distincts pour toute la demande ; `refusApprobationCloture` prend
  `decideursFinanceIds` (« aucun des décideurs Finance de la demande »). Le **créateur** ne décide aucun article de sa demande ; le **bénéficiaire
  d'un article** (le sien, sinon celui de la demande, `versLigneCircuit`) ne décide pas CET article (Finance et DG) : `MESSAGE_ARTICLE_BENEFICIAIRE`,
  affichée sous l'article (`raisonDecision`). Il décide les autres. `supprimerUtilisateurAction` compte `decideurFinanceId`.
- **Clôture** : comportement inchangé, mais `peutEtreCloturee` (seule lecture) exige tous les articles traités (aucun à décider ni chez le DG) et au
  moins un validé ; l'approbation de clôture du DG (`approuverValidationCompleteAction`, file « Validations complètes en attente »
  `VALIDATION_COMPLETE_EN_ATTENTE_WHERE`) n'est donnée/proposée que lorsque tous les articles sont traités. L'approbation acquise par les décisions du
  DG (règle 5) est calculée par le moteur sur les articles finaux ; cas b : la décision du DG vaut approbation quand la demande se termine.
- **Files et indicateurs = requêtes sur les ARTICLES** : `FILES_FINANCE_WHERE` (FINANCE = article non soumis à décider, REJET_DG = article refusé par le
  DG, DECISION_FINALE = article validé par le DG ; dépense directe/anciennes demandes : par étape), `DEMANDES_A_TRAITER_FINANCE_WHERE` (indicateur
  n° 1), `demandesEtapeDGWhere` (articles chez le DG, même quand la Finance en a d'autres ; cas b ; dépense directe à l'étape DG),
  `DEMANDES_EN_ATTENTE_VALIDATION_WHERE`. La page « Demandes en attente de validation » classe une demande dans la première file où elle a quelque
  chose à faire (jamais deux fois). « À régulariser » : tous les articles traités (comme la clôture).
- **Écrans** : tableau des articles (`LignesValidationTable`) par article — décision d'un sous-ensemble, « Enregistrer (n articles) » dès une décision,
  « Confirmer la validation » pour un article validé par le DG, « Rejeter définitivement » pour un article rejeté par le DG, compteur « x/n articles
  traités », « Déjà validé : X — montant qui sera ajouté : Y » ; page Finance unifiée pour une demande à articles vivante (tableau + circuit + règlement
  + régularisation + clôture sur le même écran) ; frise Finance/DG « en cours » ensemble avec compteur, phrase « En cours : x/n articles traités — en
  attente de la Finance (n) et du DG (m) » ; bandeau « Des articles attendent la décision du DG, les autres ne sont pas bloqués ».
- **Notifications et rappels** : l'étape ne changeant plus à chaque décision, `notificationsEtape(ctx, candidats, acteur, evenement)` prend un événement
  (`ETAPE`, `DECISION_ARTICLES`, `SOUMISSION_DG`, `DECISION_DG`) : décision de la Finance → le demandeur (articles décidés, montant validé) et les
  Assistants (« Demande à régler ») ; soumission → le DG seul ; le DG a fini son examen (plus d'article chez lui) → la Finance (articles à confirmer /
  à trancher) ; chaque refus d'un article → la Finance (inchangé). Rappels : `notificationsRappel` renvoie un rappel PAR audience (Finance et DG peuvent
  attendre ensemble). **Un chronomètre par demande** (`etapeCircuitDepuis`) **remis à zéro à chaque événement d'un article** (décision, soumission,
  décision du DG) — avant, une soumission complémentaire à l'étape DG ne le changeait pas.
- **Migration** `20261015090000_decision_finance_par_article` : `LigneDemande.decideurFinanceId` (+ clé étrangère `SET NULL`, index), idempotente ;
  rattrape les articles déjà VALIDÉS (décideur = `decideParId`, ou `Demande.decideurFinanceId` pour un article validé par le DG ; aucun pour le cas b).
  Aucune donnée de statut recalculée dans la migration.
- **Reprise des données — script MANUEL, jamais dans une migration** : `backend/prisma/recalculer-statuts-articles.ts` (logique pure testée :
  `repriseArticles.ts`). Recalcule, pour chaque demande à articles non terminale, le montant validé, l'étape (déduite) et le statut. **Simulation par
  défaut** (liste les changements, n'écrit rien) ; `--appliquer` écrit (une transaction par demande, entrée d'historique `reprise_statut_articles`).
  Idempotent. À lancer UNE fois après le déploiement : `cd backend && npx tsx prisma/recalculer-statuts-articles.ts` puis `... --appliquer`.
- **Tests réécrits** (anciens comportements) : `circuitDemande.test` (3 : signature de `refusApprobationCloture`), `circuitLignesDG.test` (soumission
  partielle, cas b, décision du DG, refus/resoumission, règle 4 → « n'est plus bloquée », clôture règle 5, notifications), `circuitNotifications.test` (1 :
  rappel par audience), `soumissionDGEcran.test` (2 : Assistant et bandeau) ; e2e `soumission-dg-article.mjs` (3 attentes). Ajoutés : `etatArticles.test`
  (31), `decisionArticles.test` (33), `repriseArticles.test` (7), e2e `articles-decision-finance.mjs` (65 contrôles).
- **Limite assumée / point ouvert** : pour une demande à articles dont la Finance et le DG ont chacun des articles, `Demande.etapeCircuit` vaut Finance (priorité) ;
  seuls les écrans/files qui lisent les articles montrent les deux. Le règlement reste un pot commun (lot D : un règlement par article).

#### Lot B bis — un seul geste par article (2026-10-16)

Retouche d'écran uniquement : aucune règle métier, permission ni migration ne change.
- **Plus de cases à cocher ni de bouton global « Soumettre au DG »** sur le tableau des articles : le bouton « Soumettre au DG » (« Resoumettre » après
  un refus du DG) de chaque article est le SEUL moyen de soumettre. L'interface n'envoie qu'un article ; `soumettreLignesAuDGAction` / `soumettreLignesAuDG`
  gardent leur capacité à traiter une liste. Supprimés : `raisonBoutonGlobalSoumission`, `MESSAGE_COCHER_UN_ARTICLE`, `MESSAGE_AUCUN_ARTICLE_SOUMETTABLE`, la
  sélection et son état. Introduction du bloc : `MESSAGE_INTRO_ARTICLES` (« Pour chaque article, la Finance choisit : Valider, Rejeter ou Soumettre au DG… »).
- **Demande décidée d'office par le DG (émise par la Finance) ou émise par le DG** : une seule phrase au niveau de la demande (`CircuitFinanceActions`),
  jamais de bouton « Soumettre au DG » pour une demande à articles ; le bouton de la demande entière ne subsiste que pour la dépense directe (sans article).
- **Rappel de la demande en tête de chaque article** (`components/tresorerie/EnteteDemandeArticle.tsx`) : numéro, demandeur, service, date, devise
  (interprétation minimale de « rattache en tête de la demande à chaque article »). Écrans Finance, DG (y compris cas b), Service et collaborateur.

#### Lot D — règlement par article, parcours de l'article, documents (2026-10-16)

Applique les décisions 2, 6 et 8 de la section « Autonomie des articles » (un règlement concerne un seul article ; garde 8 par article ; budget consommé
au règlement). Le statut de la demande reste dérivé des articles (`statutDepuisLignes`, « En cours (x/n traités) ») : l'énumération n'a pas bougé. Le
retour de caisse et la régularisation PAR ARTICLE sont le lot E (non codés) : ici, seulement leur lecture dans le parcours.

- **Modèle** : `Reglement.ligneDemandeId` (facultatif, clé `RESTRICT`, indexé). Vide pour une dépense directe (règlement au niveau de la demande,
  inchangé) et pour un règlement antérieur non rattaché. Migration `20261016090000_reglement_par_article` (additive, idempotente) qui rattache, sans doute
  possible, les règlements des demandes dont **un seul article est validé** (aucune écriture de caisse touchée). Vérifiée depuis zéro, rejouée sans effet.
- **Règle** (`backend/src/reglementArticle.ts`, pur, 17 tests) : on règle un article VALIDÉ sans toucher aux autres ; plusieurs règlements partiels d'un même
  article, dans la limite de SON montant validé (`resteAReglerArticle`, centimes exacts) — le plafond n'est plus le pot commun de la demande.
  `verdictReglementArticle` / `verdictConfirmationReglementArticle` (article choisi, de la demande, validé ; aucun règlement non rattaché ; montant) sont
  appelés par la création, la modification et la confirmation (`reglementActions.ts`). L'article d'un règlement ne change jamais. Devise et date restent
  communes à la demande. Le blocage « plusieurs bénéficiaires » du lot A est **supprimé** (`refusReglementPlusieursBeneficiaires` retirée).
- **Budget** : l'allocation est 100 % vers la catégorie de l'article (`allocationsReglementArticle`), aucune si l'article n'est pas catégorisé (ancien article) ;
  consommé à la confirmation uniquement (`getMontantConsommeCategorie`, inchangée). La répartition multi-catégories à saisir (`AllocationCategorieFields`,
  `construireAllocations`) disparaît : un article n'a qu'une catégorie. Les anciens règlements gardent leurs allocations ; `getCategoriesConcerneesDemande`
  n'est plus appelée (conservée).
- **Garde 8 par article** : `refusExecutionPropreReglement(demande, article, userId)` (`circuitDemande.ts`, `comptesConcernesArticle`) n'écarte que le créateur
  et le bénéficiaire de CET article ; le bénéficiaire d'un autre article peut régler celui-ci. Appliquée à la création, modification, confirmation, annulation
  d'un règlement et, via `refusConflitInteret` / `refusExecutionPropreSurReglement`, à tout ce qui touche les retours de CE règlement (réception, détail,
  remboursement…). Sans article visé (dépense directe, règlement non rattaché) : la garde de la demande entière, inchangée. Retour exceptionnel
  post-clôture, description, libellés : toujours au niveau de la demande. Notification « Demande à régler » : n'écarte que le créateur et ceux qui sont
  bénéficiaires de TOUS les articles validés (`beneficiairesBloquesReglement`).
- **État intermédiaire sûr — règlements non rattachés** : une demande à articles qui a un règlement non annulé sans article (deux articles validés ou plus
  avant le lot D : on ne devine pas lequel il a payé) est signalée sur l'écran Finance (`data-reglements-non-rattaches`) et **plus aucun règlement n'y est créé,
  modifié ni confirmé** (`MESSAGE_REGLEMENTS_NON_RATTACHES`, côté serveur ET boutons grisés) ; l'annulation reste possible. Les retours de caisse et les
  dépenses restent attachés à leur règlement (`calculerMontantARetournerNet` est par règlement) : rien n'est attribué à un article au hasard, et le
  parcours n'affiche que les règlements rattachés. Le retour exceptionnel post-clôture (niveau demande) rend la régularisation d'un article **indéterminée**
  dès que deux articles ont un règlement Caisse : « Régularisé » n'est alors jamais affiché (note explicative).
- **Reprise** : `backend/prisma/comptage-reglements-articles.sql` (lecture seule, à lancer en production AVANT le déploiement : nombre de demandes rattachées
  par la migration / AMBIGUËS, et liste de ces dernières) ; `backend/prisma/recalculer-reglements-articles.ts` (logique pure `repriseReglements.ts`, simulation
  par défaut) — liste les cas `[AMBIGU]` avec leurs règlements et articles validés, `--affecter ID_REGLEMENT:ID_ARTICLE --appliquer` rattache un règlement
  (refus si l'article n'est pas validé, étranger à la demande, ou si le total réglé de l'article dépasserait son validé), `--automatique --appliquer` rattache
  les cas à un seul article validé qui auraient échappé à la migration. Idempotent ; une entrée d'historique `rattachement_reglement_article` par demande ;
  jamais une écriture de caisse.
- **Parcours de l'article** (`backend/src/parcoursArticle.ts` pur, 12 tests ; chargé par `getParcoursArticles(demandeId)` ; composant
  `components/tresorerie/ParcoursArticle.tsx`, branché dans `detailsArticleDe(vue, ligneId, parcours)` donc sur les cartes d'articles du demandeur, du
  responsable de service, de la Finance/Assistant et du DG) : badge d'état (En attente, Rejeté, Validé, Partiellement réglé, Réglé, Retour en attente,
  Régularisé), montants clés (validé, réglé, reste, retour attendu / reçu) et SEULES les étapes atteintes — Validé (par qui, quand, montant ; « confirmé par la
  Finance » si le DG avait validé) → Réglé (date, montant, mode, bénéficiaire) → Retour de caisse (attendu / reçu, règlements Caisse rattachés) → Régularisé
  (tous les règlements Caisse de l'article à solde nul, article soldé). Banque : jamais de retour ni de régularisation.
- **Documents** (reçu de règlement, bon de caisse, reçu de retour) : bloc « Article concerné » (libellé, bénéficiaire, montant de l'article ; le reçu y ajoute le
  réglé à ce jour et le reste de l'ARTICLE) et rappel de la demande (numéro, demandeur, service) (`lib/pdf/articleReglement.ts`, `ArticleSection`,
  `RappelDemande`). Le libellé est celui de la Finance ; le demandeur sans droit Finance reçoit sa propre version (`libelleDemandeur ?? libelleOriginal`).
  **Décision à confirmer** : le bon de caisse, jusque-là « volontairement minimaliste », affiche désormais le montant de l'ARTICLE (demandé par le lot) mais
  toujours ni total réglé ni reste de la demande. Les écrans « Retours en attente » et le détail d'un retour nomment l'article ; la section « Retours de caisse »
  du demandeur et sa liste de règlements aussi.
- **Écran Finance** (`ReglementsSection`) : montants de la demande, puis un bloc PAR ARTICLE VALIDÉ (libellé, bénéficiaire, validé / réglé / reste, ses règlements,
  son formulaire — champ caché `ligneDemandeId`). Boutons visibles mais grisés, avec la phrase, pour le conflit d'intérêts de CET article. `modifierReglementAction`
  perd son 4ᵉ paramètre (répartition).
- **Vérifié** : vitest (52 nouveaux tests dont `reglementArticle`, `parcoursArticle`, `repriseReglements` ; garde 8 par article), `tsc`, `eslint`, `next build` ;
  migration depuis zéro, `migrate diff` vide, rattachement SQL testé (un article validé → rattaché ; deux → intact ; rejeu sans effet) ;
  e2e `reglement-par-article.mjs` 55/55 sur base jetable (valider 2 articles sur 3, régler l'un en deux fois puis l'autre, C reste en attente, budget consommé
  article par article, plafond de l'article refusé par le serveur, garde 8 par article contournée par un envoi direct, demande ambiguë bloquée puis débloquée par
  le script, retour déclaré puis reçu dans le parcours, PDF lus avec `pdftotext`) ; `articles-beneficiaire-pieces.mjs` 34/34 (section règlement réécrite),
  `soumission-dg-article.mjs` 37/37, `articles-decision-finance.mjs` 65/65.

#### Lot E — retour de caisse et régularisation par article (2026-10-17)

Applique les décisions 5 et 6 de la section « Autonomie des articles » : un article réglé (`Reglement.ligneDemandeId`, lot D) a SON retour de
caisse, SES dépenses et SON solde à régulariser ; les autres articles restent en attente ou suivent leur cours. Aucune écriture de caisse
existante n'est jamais modifiée ; un retour nul reste de l'historique seulement. Reporting, export et dashboard par article : lot F (non fait).

- **`getEcartLigne`** (`backend/src/regularisationArticle.ts`, PUR, centimes exacts, jamais plafonné à 0) = fonds remis − dépenses (justifiées +
  sans pièce formelle + reste non détaillé) − retours reçus. **Une seule formule** : `getEcart(demandeId)` (= `getEcartDemande`), l'écart de
  `getMesDemandesDetail`, celui de chaque article et le total affiché la reprennent. Classement d'une dépense (`categorieDepense`) : justifiée ;
  « sans pièce formelle » (sans pièce + motif Finance ou autre libellé) ; « reste non détaillé » (libellé « Dépenses non détaillées » sans motif).
  Retours reçus = retours réceptionnés + retours exceptionnels validés − remboursements validés.
- **`agregerRegularisation`** (pur) répartit règlements, retours, dépenses, remboursements et retours exceptionnels entre les articles et une part
  **« non rattachée »** (règlements sans article, leurs retours/dépenses, retours exceptionnels sans article). **Invariant testé** : Σ articles + non
  rattaché = solde de la demande (`getEcart`). `getRegularisationParArticle` (`regularisationArticleDb.ts`) charge le tout : par article libellé,
  libellé du demandeur, bénéficiaire, montant validé, agrégats, solde, état (`etatRegularisationArticle` : non validé / en attente de règlement /
  à régulariser / régularisé / anomalie), date de régularisation (`dateRegularisation` : la plus récente des dates qui ont fait évoluer l'article,
  solde nul seulement), retours en attente. `getResumeArticle` + `ArticleTag` nomment un article (« Article : X · Bénéficiaire : Y · Montant validé : Z »).
- **Retour exceptionnel post-clôture par article** : migration `20261017090000_retour_exceptionnel_par_article` (`RetourExceptionnel.ligneDemandeId`,
  FK RESTRICT, index ; rattrape les retours des demandes à UN SEUL article validé, rejouée sans effet ; deux articles validés ou plus : laissé sans
  article, jamais deviné). Saisie : article validé obligatoire sur une demande à articles, plafond = fonds remis de l'article − ses retours reçus,
  un retour en attente par article, garde 8 de CET article (`refusConflitInteret` accepte `{ demandeId, ligneDemandeId }` et lit l'article d'un
  `retourExceptionnelId`) ; **refusée tant qu'un règlement non annulé n'est rattaché à aucun article** (`MESSAGE_REGLEMENTS_NON_RATTACHES`).
  Validation : la part qui couvre le solde de l'article ne réduit aucune dépense, l'excédent réduit d'abord ses dépenses sans pièce formelle puis
  son « non détaillé », jamais ses justifiées, et jamais les dépenses d'un autre article. `getSoldesARegulariserParReglements` et
  `getCouvertureRetoursPostCloture` n'imputent un retour exceptionnel rattaché que sur les règlements/retours de son article ; un ancien retour sans
  article garde l'imputation par ancienneté sur la demande.
- **État « indéterminé » du lot D** : ne subsiste que pour un retour exceptionnel SANS article sur une demande dont deux articles ou plus sont réglés
  en Caisse (message mis à jour) ; les données rattachées sont précises. Le parcours de l'article affiche « Régularisé le <date> » avec le détail
  (fonds remis − dépenses − retours reçus, dont sans pièce formelle / reste non détaillé) et le **solde final**.
- **Écrans** : `RegularisationSummary` (Finance, Assistant, demandeur — prop `audience`) = un bloc PAR ARTICLE validé (en-tête « Article : … »,
  bénéficiaire, montant validé, badge d'état/date, six chiffres, puis le détail de SES retours/dépenses avec leurs actions « Détailler »,
  « Modifier », « Justifier »), un article validé sans règlement « en attente de règlement », une mention des articles rejetés/non décidés, un bloc
  « Non rattaché à un article » (avertissement, jamais attribué), puis « Total de la demande » (« x article(s) régularisé(s) sur n ») ; une demande
  sans article (dépense directe) garde un seul bloc. `DetailDepensesRetour` nomme l'article en tête et sur chaque carte de dépense ; détail du retour
  Finance, « Retours en attente », « À régulariser » (solde de chaque article), « Fonds remis à régulariser », « Dépenses sans pièce formelle à
  suivre », « Retours à déclarer », section de retours du demandeur (libellé d'origine) et notifications de retour (`lib/nomArticle.ts`) nomment l'article.
- **Clôture (⚠️ remplacé par le lot C : voir plus bas — tous les articles doivent être terminés ou la clôture forcée)** : la clôture reste au niveau de la demande et exigeait tous les articles décidés + au moins un validé +
  approbation du DG (`peutEtreCloturee`) ; elle n'exige PAS que chaque article validé soit réglé ni à solde nul (le message « x article(s)
  régularisé(s) sur n » est informatif, `articleTermine`). Décision ouverte : faut-il exiger le règlement/la régularisation de chaque article ?
- **Reprise** : aucun script pour rattacher un ancien retour exceptionnel sans article (cas ambigu, signalé à l'écran) — à ajouter si le cas se présente.
- **Vérifié** : vitest (16 tests `regularisationArticle`, 715 au total, seul échec connu `feedback.test.ts`), tsc, eslint, `next build` ; migration depuis
  zéro, `migrate diff` vide, rattrapage contrôlé (1 article validé rattaché, 2 laissés sans article, rejeu sans effet) ; e2e `regularisation-par-article.mjs`
  38/38 (A régularisé + retour + dépenses, B réglé avec dépenses sans retour, C en attente, Z avec reste non détaillé ; soldes indépendants ; clôture
  seulement une fois tous les articles décidés ; retour exceptionnel d'un article avec refus sans article / au-delà du plafond, dépenses d'un autre
  article intactes ; ancien retour sans article non rattaché ; règlements non rattachés bloquants ; invariant avec un calcul SQL indépendant) ;
  régression `reglement-par-article` 55/55, `articles-decision-finance` 65/65, `soumission-dg-article` 37/37, `articles-beneficiaire-pieces` 34/34.

#### Lot G — date de livraison par article, règlements Caisse + Banque partout, retour d'un fonds bancaire, reçus détaillés, récapitulatif, reporting des retours (2026-10-14)

Ajustements après tests, au-dessus du lot E. Principe comptable inchangé : **on ne modifie jamais une écriture de caisse existante**.
Migrations `20261018090000_date_livraison_article` et `20261018100000_retour_versement_bancaire` (additives, idempotentes, rejouées sans effet).

**1. Date de livraison par article.** `LigneDemande.dateLivraison` (`DATE`, nullable). **La « date commune » du formulaire était DÉJÀ une date de
livraison** (`Demande.dateLivraisonSouhaitee`, « Date de livraison souhaitée ») : aucun second champ « date commune » n'a été créé, elle reste la date
commune de la demande (relibellée « Date de livraison commune », déplacée dans « Détails communs »). À l'enregistrement, un article sans date propre reçoit
une **copie** de la date commune (`dateLivraisonAEnregistrer`, jamais un héritage dynamique) ; un ancien article reste vide, affiché « — », sans reprise.
La date de création de la demande reste unique (`createdAt`). Module pur `backend/src/dateLivraisonArticle.ts` (refus d'une date passée, la date du jour
admise ; à la correction, seule une date saisie ou modifiée est réexaminée). Formulaire de création **et** de correction : champ par article + bouton
« Appliquer la date à tous les articles » (`corrigerEtResoumettre` : `LigneCorrigee.dateLivraison`, absent = inchangé, vide = effacée). Affichée « Livraison : … »
sur chaque carte d'article (demandeur, Service, Finance/Assistant, DG : `detailsArticles` → `DetailsArticle`), dans les PDF (bloc « Article concerné ») et dans
la colonne « Lignes d'articles » du reporting.

**2. Règlements Caisse ET Banque dans tous les calculs.** Audit puis correction. Un règlement Banque **n'impacte jamais `JournalCaisse`** (inchangé) mais compte
comme fonds remis pour l'article partout. Endroits qui ne lisaient que la Caisse, corrigés : parcours de l'article (`parcoursArticle(Db)` : soldes, retours et
« Régularisé » sur tous les règlements confirmés), « Fonds remis à régulariser » (`getFondsRemisARegulariser`, page et libellé « Montant réglé (Caisse/Banque) »),
reporting « Fonds remis » (`getFondsRemisParDemande`, allocations `total`), `estFicheRegularisation`, `estRetourNul`, bouton « Détailler » et déclaration de
l'Assistant sur un règlement Banque, notification « Retour de caisse à déclarer » (aussi pour la Banque), reporting « Retours » (nul). Déjà corrects (vérifiés,
mode ignoré) : montant réglé, reste à régler, plafond de l'article, badges Partiellement réglé/Réglé, budget consommé (allocations), `getEcartLigne`,
`getSoldesARegulariserParReglements`. Un même article peut avoir plusieurs règlements mixtes (60 000 Caisse + 40 000 Banque = 100 000).
- **⚠️ Le retour en espèces via déclaration/réception décrit ci-dessous est REMPLACÉ par le lot G bis** (retour externe rattaché) ; la justification par dépenses détaillées reste.
- **Décision (réponses de l'utilisateur)** : un fonds versé par banque se justifie par les mêmes dépenses détaillées (même circuit que la Caisse, sans retour obligatoire) ;
  **son retour est rendu en espèces à la caisse** : `receptionnerRetourAction` écrit une `ENTREE` `JournalCaisse` (comme un retour Caisse). Le formulaire du
  collaborateur est identique (date + montant, plus de bordereau ni de `JournalBanque` `RETOUR`) ; `declarerRetourAssistantAction(reglementId, motifReouverture?)` perd ses
  paramètres `bordereauUrl`/`montantRetourneBanque`.
- **Anciens retours Banque conservés** : `RetourCaisse.versementBancaire` (posé par la migration pour les retours qui ont une ligne `JournalBanque` `RETOUR`). Pour eux :
  non modifiables, réception **sans** écriture de caisse, jamais « nuls », ni fiche de régularisation, ni complément/remboursement. Tout nouveau retour : `false`.
- **Conséquence assumée** : tout règlement Banque confirmé affiche désormais un solde à régulariser tant que ses dépenses ne sont pas détaillées (la production a été purgée le
  26/09 : peu de données).

**3. Reçus détaillés.** `lib/pdf/historiqueDocument.ts` (`chargerHistoriqueDocument`, mêmes agrégats que l'écran) + `HistoriqueSection` : reçu de règlement **et** reçu de
retour listent chaque règlement de l'article (référence, date, mode, auteur, « ce reçu »), le total réglé, chaque retour de caisse (état, qui), chaque dépense déclarée (justifiée /
sans pièce formelle / non détaillée), puis le solde final (fonds remis − dépenses − retours reçus). Sans article : toute la demande. Article nommé (version Finance pour la
Finance, d'origine pour le demandeur), demande rappelée, date de livraison. **Le bon de caisse reste volontairement minimal** (document remis en main propre : pas d'historique), il gagne
seulement la date de livraison. Aucun motif Finance ni catégorie n'est imprimé.

**4. Récapitulatif du collaborateur.** `getRecapRetourCaisse` (`recapRetourCaisseDb.ts`) + `RecapRetourCaisse.tsx`, sur la page de détail de SA demande : un bloc par article
(libellé d'origine) puis le total de la demande — fonds reçus (dont Caisse / Banque), retours de caisse (déclarés, reçus, en attente), dépenses justifiées, sans pièce formelle,
reste non détaillé, solde, état. Aucune information de gestion interne. **Vue d'ensemble de toutes ses demandes** : déjà couverte par « Mon tableau de bord » (état de régularisation
par demande) — non dupliquée.

**5. Reporting des retours de caisse.** `getReportingRetoursCaisse` + `reportingRetourCaisse.ts` (pur) : une ligne par retour — article d'origine (libellé Finance **et** libellé du
demandeur, bénéficiaire, montant validé, date de livraison), règlements de l'article (Caisse/Banque, dont Caisse, dont Banque), demande (numéro, demandeur, service), retour (état, déclaré,
réception, nature, montants). Tableau sur `/treso/finance/reporting` (`ReportingRetoursTable`) et feuille Excel « Retours de caisse » (mêmes colonnes `COLONNES_REPORTING_RETOUR`). Le reste du
reporting par article reste le lot F.

**Vérifié** : vitest (16 nouveaux tests ; 731 au total, seul échec connu `feedback.test.ts`), tsc, eslint (backend + frontend), `next build` ; migrations depuis zéro, `migrate diff` vide, rejeu
sans effet, rattrapage `versementBancaire` testé (retour avec `JournalBanque` RETOUR → `true`, autre → `false`) ; e2e `lot-g.mjs` 65/65 (formulaire de création et de correction, dates, « — » pour un ancien
article, article de 100 000 réglé 60 000 Caisse + 40 000 Banque : solde de caisse inchangé par la Banque, budget 100 000, régularisation, retour d'un fonds bancaire rendu en espèces puis écrit en
caisse, ancien retour bancaire inchangé, 3 PDF, récapitulatif, reporting et export) ; régressions `regularisation-par-article` 38/38, `reglement-par-article` 55/55, `articles-decision-finance` 65/65,
`soumission-dg-article` 37/37, `articles-beneficiaire-pieces` 34/34.

#### Lot G bis — le retour d'un fonds versé par banque passe par le retour externe rattaché (2026-10-19)

Décision de l'utilisateur, qui remplace le circuit du lot G pour la Banque : « les retours de banque sont gérés par le retour externe, que seule la Finance peut faire,
qui peut se rattacher en indiquant les références de la demande et de l'article ; c'est alors que ce retour entre dans le solde de la caisse ». Réponses aux trois questions
posées : le retour rattaché **compte comme retour reçu** (il réduit le solde à régulariser) ; le circuit collaborateur/Assistant est **supprimé pour la Banque** ;
le rattachement est **facultatif** (un retour externe sans demande reste possible, cas du chèque).

- **Modèle** : `RetourExterne.demandeId` / `ligneDemandeId` (facultatifs, clés `RESTRICT`, index) — migration additive idempotente `20261019090000_retour_externe_rattache`,
  rejouée sans effet. Les retours externes existants restent non rattachés. Rattaché → ET `ENTREE` `JournalCaisse` (`retour_externe`, inchangée), ET retour reçu de l'article.
- **Règles pures** (`backend/src/retourExterneRattache.ts`, 6 tests) : article **obligatoire** pour une demande à articles, **interdit** pour une dépense directe, article de la
  demande ; au moins un règlement **Banque** confirmé non annulé sur le périmètre ; **plafond** = min(fonds Banque du périmètre − retours externes déjà rattachés,
  solde à régulariser du périmètre), jamais négatif. Chargement : `retourExterneRattacheDb.ts` (`chargerContexteRattachement`, `chercherDemandeRattachable`).
- **Action** `creerRetourExterneAction(..., demandeId?, ligneDemandeId?)` : même garde (`treso.creer_retour_externe`, Responsable Finance seul), plus **garde de conflit d'intérêts**
  (`refusConflitInteret` sur `{ demandeId, ligneDemandeId }` : jamais le demandeur/bénéficiaire de l'article), verrou `pg_advisory_xact_lock` par (demande, article) pour que deux
  retours simultanés ne dépassent pas le plafond. Historique `retour_externe_rattache` sur la demande (visible du collaborateur) ; **notification du demandeur** (référence de la
  demande + libellé de l'article). `chercherDemandeRattachableAction(reference)` retrouve la demande (insensible à la casse) et liste les articles ayant des fonds Banque.
- **Écran** `/treso/finance/retours-externes` : case « Rattacher à une demande », référence → « Rechercher » → choix de l'article (fonds banque, déjà retourné, solde à régulariser
  rappelés) ; la liste indique « Rattaché à la demande DEM-… · article … ». Excel « Retours externes » : colonnes « Demande rattachée » et « Article rattaché ».
- **Compte comme retour reçu** (jamais pour un retour non rattaché) : `getRetoursRecus`, `getAgregatsRegularisation` (donc `getEcartLigne` de l'article, `RegularisationSummary`,
  parcours, `getRecapRetourCaisse`), `getSoldesARegulariserParReglements` (imputé comme un retour exceptionnel : sur les règlements de l'article, du plus ancien au plus récent,
  après la soustraction des dépenses et retours de chaque règlement), « Mon tableau de bord », reporting « Fonds remis » et « une ligne par demande » (colonne Retours),
  `calculerMontantARetournerNet` (un fonds Banque n'a plus à expliquer ce qui est déjà revenu). Parcours : étape « Retour enregistré par la Finance » ; récapitulatif du collaborateur :
  « dont X enregistrés par la Finance » ; reçus PDF : section « Retours enregistrés par la Finance (fonds versé par banque) ».
- **Circuit supprimé pour la Banque** (serveur ET écran) : `creerRetourCaisseAction`, `declarerRetourAssistantAction` et `receptionnerRetourAction` refusent un règlement `BANQUE`
  (`MESSAGE_RETOUR_BANQUE_PAR_RETOUR_EXTERNE`) ; `getReglementsCaisseADeclarer` et la notification « Retour de caisse à déclarer » redeviennent **Caisse seulement** ;
  `RETOUR_EN_ATTENTE_WHERE` exclut les retours Banque non anciens. Le collaborateur voit « c'est la Finance qui enregistre le retour » ; la Finance voit un renvoi vers « Retour externe ».
  **L'Assistant détaille toujours les dépenses d'un fonds bancaire** (`detaillerDepensesReglementAction`) : la fiche créée n'est qu'un support (badge « Détail des dépenses », jamais « en attente
  de réception », absente de « Retours en attente », du parcours et du récapitulatif) ; son « montant à rendre » n'est plus que calculé, jamais réceptionné. **Anciens retours Banque**
  (`versementBancaire = true`) : traitement d'origine inchangé (réception sans écriture de caisse).
- **Limites / décisions ouvertes** : (1) article avec plusieurs règlements Banque : le plafond et `calculerMontantARetournerNet` raisonnent au niveau de l'article (retour externe imputé
  sur les règlements dans l'ordre d'ancienneté) ; (2) pas de garde `CLOTUREE` sur le rattachement (Finance, effet immédiat, comme le retour externe) ; (3) « Mon tableau de bord » du
  collaborateur ne compte toujours pas les retours exceptionnels validés (écart préexistant, non corrigé) mais compte les retours externes rattachés ; (4) un retour externe rattaché ne se
  corrige pas (comme tout retour externe : écriture définitive).
- **Vérifié** : vitest (7 nouveaux tests, 737 pass + échec connu `feedback.test.ts`), tsc, eslint, `next build` ; migration depuis zéro, `migrate diff` vide, rejeu sans effet ; e2e
  `lot-g-bis.mjs` 35/35 (article 100 000 = 60 000 Caisse + 40 000 Banque ; plus de déclaration pour la Banque ; rattachement par référence, refus hors plafond, caisse +15 000, solde 0,
  second retour refusé, retour non rattaché autonome) ; `lot-g.mjs` adapté 60/60 ; régressions `regularisation-par-article` 38/38, `reglement-par-article` 55/55,
  `articles-decision-finance` 65/65, `soumission-dg-article` 37/37, `articles-beneficiaire-pieces` 34/34.

#### Lot G ter — reste non détaillé et bouton « Détailler » du fonds banque dans le bloc de l'article (2026-10-20)

Correctif d'affichage et de calcul, **aucune migration, aucune écriture de caisse touchée**. Cas de référence : article de 571 000 = 471 000 Caisse + 100 000 Banque,
100 000 retournés, dépenses 300 000 justifiées + 71 000 sans pièce → solde 100 000. Avant : « Reste non détaillé » = 0, bande « REMIS 471 000 » (Caisse seule), aucun
« Détailler » pour le fonds banque dans le bloc de l'article (le bouton n'existait que dans la section « Retours de caisse »).

- **Une seule source du reste non détaillé** (`regularisationArticle.ts`, pur) : `resteNonDetailleTotal(a) = resteNonDetaille (lignes de reste stockées) +
  max(0, solde − retoursEnAttente)` — les fonds remis (Caisse ET Banque) ni retournés, ni détaillés, ni annoncés en retour. Le **solde** (`getEcartLigne`) est inchangé.
  Nouveau champ d'agrégat `retoursEnAttente` : retours déclarés non réceptionnés « attendus » (hors fiches de détail et hors fiche d'un fonds bancaire non ancien,
  `EntreeRetour.attendu`, posé par `getAgregatsRegularisation`). Utilisée par `RegularisationSummary` (article et total), `RecapRetourCaisse`, le parcours de l'article
  (`parcoursArticle`) et les reçus PDF (ligne « Dont reste non détaillé », seulement si > 0).
- **Bloc de l'article = un sous-bloc par règlement confirmé** (`DetailReglements`, `data-regularisation-reglement`) : titre « Règlement Caisse/Banque — X FCFA » et
  bande Remis / Détaillé / Reste non détaillé / Sans pièce formelle / Retourné **propre à ce règlement** (la Caisse et la Banque ne sont plus mélangées). Un règlement sans
  retour ni fiche affiche `DetailReglementSansRetour` (reste = `calculerMontantARetournerNet`, retours externes rattachés déduits) et **« Détailler les dépenses »** pour
  l'Assistant Finance (garde 8 par article, demande non clôturée) ; la fiche d'un fonds bancaire (`DetailDepensesRetour`) dit « Reste non détaillé » (et non « Reste à rendre »),
  calculé sur ce qui reste à expliquer sur le règlement. Le doublon avec le bouton de la section « Retours de caisse » est accepté.
- **Décisions ouvertes** : (1) un retour déclaré mais pas encore réceptionné n'est pas du « non détaillé » (il est annoncé) — nuance par rapport à « remis − retours − détaillé » ;
  (2) pour un article à plusieurs règlements banque, les retours externes sont imputés au niveau de l'article ; (3) le Responsable Finance (sans `receptionner_retour`) voit les chiffres de
  l'article mais pas les sous-blocs ni le bouton, comme avant.
- **Vérifié** : vitest (5 tests du cas exact dans `regularisationArticle.test.ts`, 742 pass + échec connu `feedback.test.ts`), tsc, eslint, `next build` ; e2e `lot-g-ter.mjs` 22/22
  (571 000 → reste 100 000, sous-blocs Caisse/Banque, bouton visible, détail par l'écran → reste 0, solde 0, « Régularisé », caisse inchangée, reçu PDF et récapitulatif collaborateur) ;
  régressions `lot-g-bis` 35, `lot-g` 60, `regularisation-par-article` 38, `reglement-par-article` 55, `articles-decision-finance` 65, `soumission-dg-article` 37, `articles-beneficiaire-pieces` 34.

#### Lot G quater — bande « Total de l'article » au-dessus des sous-blocs par règlement (2026-10-21)

Affichage seulement : **aucune migration, aucune écriture de caisse créée ni modifiée**. Constat : dans le bloc « Régularisation » d'un article à plusieurs règlements, la bande
Remis / Détaillé / Reste non détaillé / Sans pièce formelle / Retourné du sous-bloc Caisse ne reflétait que la caisse (« Remis 471 000 » pour un article de 571 000).
- **`totauxBandeArticle(agregats)`** (`regularisationArticle.ts`, pur) : Remis = fonds remis (Caisse + Banque), Détaillé = justifiées + sans pièce formelle, Sans pièce = sans pièce formelle,
  Retourné = retours reçus, **Reste = `resteNonDetailleTotal`** (aucun second calcul). Composant `BandeTotauxArticle` (`data-bande-total-article`), placé par `DetailReglements`
  (`RegularisationSummary`) **au-dessus** des sous-blocs, **seulement si l'article a plus d'un règlement confirmé** (un seul règlement : pas de bande, la bande du règlement fait foi).
  Même bande « Total de la demande » pour une demande sans article à plusieurs règlements, « Total non rattaché » pour la part non rattachée.
- Sous-blocs rebaptisés **« Détail du règlement Caisse/Banque — X FCFA »**, avec leur bande propre inchangée.
- Récapitulatif du collaborateur et reçus PDF : **aucune modification** — ils affichent déjà des totaux d'article (fonds reçus Caisse + Banque, reste non détaillé via `resteNonDetailleTotal`, solde),
  jamais de bande par règlement.
- **Vérifié** : vitest (3 tests `totauxBandeArticle`, dont 471 000 + 100 000 / 400 000 + 71 000 / 100 000 retournés → 571 000, 471 000, 0, 71 000, 100 000), tsc, eslint, `next build` ;
  e2e `lot-g-ter.mjs` 31/31 (bande avant/après détail, position au-dessus des sous-blocs, cas 400 000 + 71 000, article à un seul règlement sans bande, caisse inchangée) ;
  régressions `lot-g-bis` 35, `lot-g` 60, `regularisation-par-article` 38, `reglement-par-article` 55, `articles-decision-finance` 65, `soumission-dg-article` 37, `articles-beneficiaire-pieces` 34.

#### Lot H — libellés de dates et du menu (2026-10-22)

Affichage seulement : **aucune migration, aucune nouvelle colonne, aucun calcul modifié, aucune route ni URL changée**.

**1. Trois dates distinctes, libellées partout.**
- **« Demande créée le … »** (`Demande.createdAt`, une seule date pour toute la demande) : en-têtes « Créée le » de toutes les listes (Mes demandes, Accueil du collaborateur, Toutes les demandes, Demandes à catégoriser,
  Mon service, Étape DG), descriptions des pages de détail (collaborateur, Finance, Service, DG : « Demande créée le … par … »), rappel en tête de chaque article (`EnteteDemandeArticle`), les trois PDF (reçu de règlement, bon de caisse, reçu de retour :
  `RappelDemande`/« Détails de la demande »), colonne du reporting par demande et de l'export Excel.
- **« Livraison prévue le … »** (`LigneDemande.dateLivraison`, lot G, « — » si absente) : carte d'article (remplace « Livraison : »), bloc « Article concerné » des PDF (remplace « Date de livraison »), « lignes d'articles » du reporting (« livraison prévue le … »),
  colonne « Livraison prévue le » du reporting des retours de caisse.
- **« Géré le … »** — **déduit des événements du parcours, sans colonne** : `parcoursArticle(...).gere` (module pur `parcoursArticle.ts`, `derniereGestion`) = date du **dernier événement daté** de l'article parmi : décision (Validé / Rejeté : `decideAt`), règlement confirmé non annulé (`Reglement.confirmeAt`),
  retour de caisse (réception `receptionneAt`, sinon déclaration `createdAt`), retour externe rattaché (`creeAt`), régularisation (`regulariseAt`, étape « Régularisé » seulement quand l'article l'est). À date égale, l'étape la plus avancée du parcours l'emporte. Affiché « Géré le 05/10/2026 (réglé) » (`libelleGestionArticle`),
  « Géré le — » tant que l'article n'a pas été traité. Cartes d'articles (via `ParcoursArticleView`, `data-gere-le`) et reçus PDF de règlement et de retour (« Géré le » du bloc « Article concerné », `ArticleDocument.gereLe`).
  **Le bon de caisse reste minimal** (il gagne « Demande créée le » et « Livraison prévue le », pas « Géré le »).
- **Au niveau de la demande** (`backend/src/dateGestionDemande.ts`, `getDatesGestionDemandes(ids)`, 5 requêtes groupées pour toute une liste) : même règle sur tous les événements de la demande + **clôture** (`HistoriqueEntry` `cloture_totale`/`cloture_partielle`) ; le nom « Régularisé » n'y est pas produit (il demanderait le solde de chaque règlement ; la date, elle, est identique).
  Colonne « Géré le » : Mes demandes, Accueil du collaborateur, Toutes les demandes, reporting écran et Excel (feuille « Demandes », colonne `gereLe`), description des pages de détail collaborateur et Finance. Pas de colonne « Géré le » dans les files de tâches en cours (Service, DG, à catégoriser) : rien n'y est encore géré.
- Autres libellés précisés : date d'une dépense (« Dépense du … »), saisie d'un règlement (« règlement saisi le … »), décision d'un article (« Par X le … »), feuilles annexes de l'export (« Date du mouvement » pour les mouvements banque, « Date du retour externe », « Date de l'écriture » pour le journal de caisse).
  Les horodatages du journal d'historique restent « auteur — date » (événement de l'historique).

**2. Menu.** Seuls les libellés changent (routes inchangées), mêmes tests de visibilité :
| Rôle (seed) | Avant | Après |
|---|---|---|
| Collaborateur, Responsable de service | Tableau de bord · Mon tableau de bord | Tableau de bord · **Accueil** |
| Finance (Responsable) | Tableau de bord · Tableau de bord Finance · Mon tableau de bord | Tableau de bord · **Accueil Finance** · **Accueil** |
| Assistant Finance | Tableau de bord · Mon tableau de bord | Tableau de bord · **Accueil** (pas de tableau Finance : `treso.voir_dashboard_finance` absente) |
| DG | Tableau de bord · Tableau de bord Finance · Mon tableau de bord | Tableau de bord · **Accueil Finance** · **Accueil** |
| RH, Admin, Encaissements | Tableau de bord | Tableau de bord (inchangé) |
Titres de page (h1) alignés : `/treso/finance` « Accueil Finance », `/treso/tableau-de-bord` « Accueil », `/` « Tableau de bord ». Il n'existe pas de fil d'Ariane dans le portail. **Infobulle** : chaque entrée du menu porte `title` = libellé complet (avant : seulement en mode réduit), y compris l'intitulé des branches ; la largeur du menu (256 px) ne change pas.
**À arbitrer (non tranché)** : (a) l'Assistant Finance n'a pas d'« Accueil Finance » (décision de permission, pas de libellé) ; (b) Finance et DG ont deux entrées voisines « Accueil Finance » et « Accueil » (l'accueil personnel sur leurs propres demandes) ; (c) le collaborateur voit « Tableau de bord » (page des modules) à côté de « Accueil » — libellé alternatif possible pour la page « / » : « Portail ».

**3. Formulaire « Nouvelle demande d'achat » (précision du lot H).** Dans la carte « En-tête de la demande », à côté de « Devise » : **« Demande créée le <date du jour> »**, automatique et non modifiable (`data-demande-creee-le`, texte seul, la vraie date est posée par le serveur dans `Demande.createdAt`) — la seule date de la demande ; les dates de livraison restent par article et dans « Détails communs ».
Dans « Détails communs », **un seul bouton « Appliquer à tous les articles »** (`data-appliquer-a-tous`) remplace les deux anciens : il applique le bénéficiaire commun, la pièce commune (portée par la demande et héritée par chaque article, les pièces propres sont gardées : rien à copier) et la date de livraison commune. Une date vide n'efface jamais les dates des articles ; la confirmation « Remplacer » s'affiche si un article a un bénéficiaire OU une date de livraison personnalisés (message adapté). Le bouton « Appliquer la date à tous les articles » reste dans le formulaire de **correction** (`CorrectionDemande`), non concerné.

**Vérifié** : vitest (`parcoursArticle` : « Géré le » rejeté/validé/réglé/retour/régularisé/retour externe ; `reportingDemandeLigne` : colonnes et valeurs), tsc, eslint, `next build` ; e2e `lot-h.mjs` (menu par rôle, infobulles, h1, dates sur écrans, listes, PDF, Excel) ; régressions `lot-g-ter`, `lot-g-bis`, `lot-g`, `regularisation-par-article`, `reglement-par-article`, `articles-decision-finance`, `soumission-dg-article`, `articles-beneficiaire-pieces` (tests mis à jour pour « Livraison prévue le » et « Accueil »).

#### Lot C — décision du DG par article, notifications, rappels et clôture (2026-10-20)

Applique les décisions 3, 4, 5, 6 et 11 de la section « Autonomie des articles ». Migration additive idempotente `20261020090000_cloture_forcee`
(`Demande.clotureForcee`, `clotureForceeAt`, `clotureForceeParId` — clé `SET NULL` —, `clotureForceeArticles` JSON), drift Prisma vide.

**Déjà fait avant ce lot (vérifié, rien refait)** : soumission au DG article par article (lot 2/B bis), décision du DG par article indépendante
des autres, « DG définitif » (la Finance confirme un article validé par le DG et ne peut pas le rejeter), resoumission d'un article refusé par le DG
(`soumettreLignesAuDG`), rejet définitif, tous rejetés → « À corriger », garde 8 par article, règle des deux personnes (niveau demande), chronomètre
unique par demande (`etapeCircuitDepuis`) remis à zéro par une décision/soumission, rappels à 48 h puis 24 h (`dernierRappelAt`). Le lot ajoute :

**1. Clôture « tous les articles terminés »** (`backend/src/clotureDemande.ts`, pur, 18 tests ; chargement `clotureDemandeDb.ts` =
`chargerEvaluationCloture`, sur `getRegularisationParArticle`, aucune formule propre). Un article est **terminé** s'il est rejeté, ou validé ET réglé en
entier (fonds remis ≥ montant validé) ET à solde nul (`getEcartLigne`, centimes exacts). `evaluerCloture` : la demande est « décidée » quand aucun article n'est à
décider et qu'au moins un est validé ; `bloquants` = articles validés non terminés (+ la part non rattachée si son solde ≠ 0) avec ce qui leur manque
(`manqueArticle` : reste à régler, retours à réceptionner, dépenses à détailler, solde à régulariser/anomalie négative). `cloturerDemandeAction` refuse la
clôture totale ET partielle tant qu'il y a un bloquant, avec `messageBlocageCloture` (liste des articles et de ce qui manque) ; l'écran (`ClotureActions`,
`data-cloture-bloquee` / `data-article-bloquant`) affiche la même liste et grise « Clôturer totalement/partiellement ». L'approbation du DG
(`treso.approuver_validation_complete`, non délégable) reste exigée comme avant. Le compteur « x article(s) régularisé(s) sur n » reste informatif.
La dépense directe (sans article) garde la règle d'origine (`peutEtreCloturee`).

**2. Clôture forcée** — `cloturerDemandeAction(demandeId, "FORCEE", motif)` : possible seulement quand la demande est décidée et qu'au moins un article bloque
(sinon « rien à forcer »). **Permission : `treso.cloturer_demande` réutilisée** (Finance), aucune permission nouvelle, `PERMISSIONS_DECISION_NON_DELEGABLES`
inchangée. Exige l'approbation du DG comme toute clôture, un **motif d'au moins 10 caractères** (`MOTIF_CLOTURE_FORCEE_MIN`, revérifié côté serveur) et la
**garde 8** (`refusClotureForcee` → `refusExecutionPropreDemande` : ni le demandeur ni un bénéficiaire de la demande/d'un article). Effets : statut `CLOTUREE`,
`motifCloture` = le motif, `clotureForcee`/`At`/`ParId`, instantané des articles non régularisés (`instantaneClotureForcee` : libellé, bénéficiaire, montant validé,
reste à régler, solde restant, manques) ; historique `cloture_forcee` (qui, quand, motif, articles avec soldes) ; notifications au demandeur (« Demande
clôturée sans régularisation ») et au DG (`treso.decider_dg`, « Demande clôturée de force »), jamais à l'auteur ; **aucune écriture de caisse créée ni modifiée**.
Affichage : bandeau `ClotureForceeBandeau` (écrans Finance et demandeur), badge **« Clôturé sans régularisation — solde restant X FCFA »** sur l'article du parcours
(`libelleArticleClotureForcee`, seulement tant que l'article n'est pas terminé : un retour exceptionnel post-clôture peut le régulariser ensuite), colonne
« Clôture forcée (sans régularisation) » du reporting par demande et de l'export Excel, date de gestion (`cloture_forcee`). `supprimerUtilisateurAction` compte la
nouvelle relation vers `User`.

**3. Notifications par article** (`circuitNotifications.ts`, `frontend/src/lib/notificationsCircuit.ts`) : chaque message nomme l'article (`nommerArticle` :
« libellé » (bénéficiaire X, montant) ) et rappelle la demande (`rappelDemande` : numéro, demandeur, service). Soumission/resoumission au DG : une notification qui
liste les articles (dont « n resoumis après rejet ») ; examen du DG terminé : une notification à la Finance (articles à confirmer, articles rejetés avec motif) —
le refus de la dernière ligne en attente n'envoie que celle-ci ; décision de la Finance : une notification au demandeur détaillant les articles décidés, une par
Assistant avec les articles à régler ; **pas de doublon** quand plusieurs articles sont traités ensemble (les identifiants d'articles de l'événement sont transmis :
`DetailEvenementCircuit`). Demande terminée : `notificationsAttenteArticles` (articles à régler, retours/dépenses à traiter, garde 8 par article, « prête à être clôturée »).

**4. Rappels** : toujours **un seul chronomètre par demande** (`etapeCircuitDepuis`), désormais remis à zéro à chaque événement d'un article — décision, soumission, décision
du DG (déjà), plus règlement (confirmation/annulation), retour déclaré/réceptionné/détaillé/ajusté, complément, remboursement, justification après réception, retour externe
rattaché, retour exceptionnel (`remettreChronoDemande`, `backend/src/chronoDemande.ts`, appelée par chaque action). Le rappel nomme les articles qui attendent encore une action
(`rappelDu` avec `suiviArticles`, branche `TERMINEE` de `notificationsRappel` ; une demande `CLOTUREE`/`REJETEE`/`ABANDONNEE` n'est plus relancée, `STATUTS_DEMANDE_CLOS`).

**Anciennes demandes** : jamais rouvertes. `backend/prisma/simuler-cloture-articles.ts` (LANCÉ À LA MAIN) liste les demandes déjà `CLOTUREE` dont un article validé n'est pas
terminé ; simulation par défaut, `--appliquer` les marque « clôturée sans régularisation » (instantané, historique `reprise_cloture_articles`, statut et caisse intacts) ; idempotent.
`npx tsx prisma/simuler-cloture-articles.ts` puis `... --appliquer`.

**Décisions ouvertes** : (1) la clôture « partielle » existante reste, mais exige désormais elle aussi que tous les articles soient terminés ; le motif d'une clôture
partielle ne remplace pas la clôture forcée ; (2) la clôture forcée garde l'approbation du DG comme condition ; (3) la règle des deux personnes reste au niveau de la demande ; (4) la garde 7
(clôturer sa propre demande) n'est codée que pour la clôture forcée.

**Vérifié** : vitest (`clotureDemande` 18, `notificationsArticles` 14, `circuitNotifications` 22 ; 829 réussis + échec connu `feedback.test.ts`), tsc, eslint, `next build`, migration depuis zéro, `migrate diff` vide ;
e2e `lot-c.mjs` 55/55 (A validé par le DG et confirmé, B rejeté puis resoumis puis validé, C rejeté ; clôture bloquée avec message, A régularisé disparaît, B bloque ; garde 8 ; motif de 9 caractères rejeté ; clôture forcée,
historique, notifications demandeur et DG, caisse intacte, bandeau, reporting, export ; clôture ordinaire ; rappel unique nommant les articles, remis à zéro) ; script de reprise testé (simulation, application, rejeu sans effet).

#### Lot F — reporting et export : un seul tableau, de la demande jusqu'au détail de chaque article (2026-10-21)

Aucune migration, aucune permission, **lecture seule** : aucune écriture de caisse créée ni modifiée, aucun nouveau calcul comptable. Les chiffres d'un article et de la demande sont ceux des écrans
(`agregerRegularisation`, `getEcartLigne`, `depensesDeclareesLigne`, `resteNonDetailleTotal` : le test de cohérence compare le tableau à l'écran « Total de la demande »).

- **Module pur** `backend/src/reportingArbre.ts` (21 tests) : `construireArbreDemande` → lignes sur 3 niveaux dans UN jeu de colonnes (`COLONNES_ARBRE`, partagé page/export) :
  niveau 0 **DEMANDE** (panier global : statut dérivé « En cours (x/n traités) » tant qu'un article attend, étape, validation Service, nb articles, demandé, validé, réglé = fonds remis, dont Caisse / Banque,
  dépensé, retourné, solde, mention de clôture forcée) ; niveau 1 **ARTICLE** (libellé, bénéficiaire, « Livraison prévue le », « Géré le », décision Finance, décision DG, statut — « Validé — à régulariser »,
  « Chez le DG », « Rejeté »… —, mêmes montants, « Clôturé sans régularisation — solde restant / reste à régler X FCFA ») ; niveau 2 **événements** de l'article : règlement / fonds remis (référence
  `<demande>-R<rang>`), mouvement banque (chacun sous son règlement), retour de caisse (chacun suivi de ses dépenses et remboursements), retour externe rattaché, retour exceptionnel. Une ligne
  « Dépense directe » (demande sans article) ou « Non rattaché à un article » (anciens règlements ambigus) porte ce qui n'a pas d'article, jamais attribué au hasard.
- **Référence demande, article, demandeur, service et devise sont répétés sur CHAQUE ligne** (la ligne DEMANDE a l'article « (Demande entière) ») : filtres, tris, tableaux croisés dynamiques.
- **Pas de double comptage** : seule la ligne DEMANDE a « Compte dans les totaux = Oui » ; les articles détaillent la demande, les événements l'article (Σ articles = demande, testé). Le total général est la
  somme des seules lignes « Oui » (`totauxGeneraux`). Le **retour nul** reste de l'historique (statut « Retour nul constaté », montant 0). Un règlement Banque compte comme fonds remis (« Dont Banque »),
  jamais en « Dont Caisse » ni dans le journal de caisse. Annulé / brouillon : lignes visibles, hors du réglé. Devise : colonne sur chaque ligne (une devise par demande).
- **Chargement** `getReportingArbre(filters, libelleStatut)` (`reporting.ts`) : mêmes filtres que le reste du reporting (`getDemandesFiltrees` : période, demandeur, service, catégorie/objet, mode, statut, type,
  bénéficiaire), puis quelques requêtes groupées (jamais une par demande). Un **retour externe sans demande** (chèque…) est une ligne de niveau 0 « Hors demande », **hors totaux**, affichée seulement quand aucun
  filtre ne vise des demandes (la période s'applique).
- **Export** (`reportingArbreExcel.ts`, route inchangée, `treso.voir_reporting`) : feuille « Reporting » avec **regroupement Excel** (ARTICLE = sous-lignes de DEMANDE, événements = sous-lignes de l'ARTICLE, repliables,
  bouton de repli sur la ligne de synthèse), style par niveau (demande en gras sur fond bleu, article sur fond léger, événements en retrait), filtre automatique, volets figés (en-tête + 2 premières colonnes), montants
  **numériques** au format `#,##0.##`, vraies dates `jj/mm/aaaa`, aucun retour à la ligne sauf la colonne « Motif / justification / détail », total général en **formule `SUMIF`** (résultat pré-calculé) après une
  ligne vide. Autres feuilles : « Journal de caisse » (audit, inchangé), « Synthèse par catégorie », « Suivi budgétaire », « Dashboard ».
- **Page** `/treso/finance/reporting` (`ReportingArbreTable`, Client Component) : demande dépliable en ses articles, chaque article en ses événements, « Tout déplier / Tout replier », mêmes colonnes, total général ; les
  filtres sont ceux du formulaire existant et s'appliquent à l'export (même chaîne de requête). Synthèse par catégorie et `#suivi-budgetaire` conservés.
- **Supprimés** : `reportingDemandeLigne.ts`/`.test.ts`, `reportingRetourCaisse.ts`/`.test.ts`, `ReportingDemandesTable`, `ReportingRetoursTable`, `getReportingParDemande`, `getReportingRetoursCaisse`, `getReportingFondsRemis`,
  `getFondsRemisParDemande`, `getReportingJournalBanqueDetail`, `getReportingRetoursExternesDetail`.
- **Correctifs inclus** : les scripts `prisma/simuler-cloture-articles.ts`, `recalculer-statuts-articles.ts`, `recalculer-reglements-articles.ts` chargent `.env` AVANT tout import (`prisma/chargerEnv.ts`, premier import : esbuild remonte
  les `import` au-dessus de `dotenv.config`, d'où l'erreur « Database `Arist` does not exist ») — vérifié sans `DATABASE_URL` dans l'environnement. Affichage : un article **jamais réglé** d'une clôture forcée dit
  « reste à régler X FCFA » (script de simulation, historique, bandeau, notification, badge), plus « solde restant 0 FCFA » (`detailClotureForcee`, `libelleArticleClotureForcee`).
- **⚠️ Précisé par le lot F bis (plus bas)** : le total général est désormais UN TOTAL PAR DEVISE (formule `SUMIFS`, plus `SUMIF`), et le libellé d'origine du demandeur ainsi que les liens vers les justificatifs des retours externes sont revenus (points (3) et (4) ci-dessous résolus).
- **Décisions / points ouverts** : (1) UNE colonne « Réglé = fonds remis (Caisse + Banque) » (les colonnes « Réglé » et « Fonds remis » étaient identiques) + « Dont Caisse / Dont Banque » ; (2) types d'événements ajoutés au-delà
  de la demande : remboursement de retour, retour exceptionnel post-clôture ; (3) le libellé d'origine du demandeur et les justificatifs téléchargeables (liens vers les pièces jointes des retours externes) ne sont plus dans
  l'export — à rétablir si besoin ; (4) le total général additionne les montants nominaux de toutes les devises (une devise par demande) ; (5) le reporting « par Catégorie × Objet » (synthèse) reste distinct du tableau
  unique et ne détaille pas les articles.
- **Vérifié** : vitest (21 tests `reportingArbre` : niveaux, ordre, sous-totaux, Σ articles = demande, pas de double comptage, Banque vs Caisse, annulé/brouillon, retour nul, clôture forcée, article jamais réglé, devise, dépense
  directe, non rattaché, retour externe hors demande, retour exceptionnel, remboursement ; 20 tests `clotureDemande` dont 2 pour l'article jamais réglé), tsc, eslint, `next build` ; e2e `lot-f.mjs` (demande à 3 articles : A réglé en caisse + retour,
  B réglé par banque + retour externe rattaché, C rejeté ; DEM EUR, clôture forcée, « En cours », retour externe hors demande ; classeur relu avec exceljs : une feuille de données + Journal, niveaux, volets, filtre, formats,
  total SUMIF, filtres communs page/export, cohérence avec l'écran de la demande) ; régressions des lots précédents (tests `lot-c`, `lot-g`, `lot-g-bis`, `lot-h` adaptés au tableau unique).

#### Lot F bis — totaux par devise, justificatifs des retours externes, libellé d'origine (2026-10-21)

Aucune migration, aucune permission nouvelle, lecture seule. Deux corrections du tableau unique du lot F.

- **Totaux PAR DEVISE** (`totauxParDevise`, `backend/src/reportingArbre.ts`, remplace `totauxGeneraux`) : on n'additionne **jamais** des devises différentes. Une ligne de total par devise présente
  (triées), formée des seules lignes DEMANDE de cette devise (centimes exacts) ; une seule devise = une seule ligne « Total général » ; plusieurs = « Total EUR », « Total XOF »… Un retour externe hors demande
  (pas de devise) n'entre dans aucun total. **Excel** : formule `SUMIFS(colonne, « Compte dans les totaux », "Oui", Devise, "<devise>")` avec résultat pré-calculé, la devise reportée dans la colonne Devise de la
  ligne de total. **Page** : `tfoot` avec une ligne par devise (`data-total-devise`), mêmes chiffres. (Détail technique : ExcelJS ne relit pas un résultat en cache égal à 0 — le XML contient bien `<v>0</v>`.)
- **Libellé d'origine du demandeur** : colonne « Libellé d'origine (demandeur) » (`libelleOrigine` = `libelleDemandeur ?? libelleOriginal ?? libelle`), renseignée sur les seules lignes ARTICLE (la colonne « Article »
  garde le libellé Finance).
- **Justificatifs des retours externes** : colonnes « Justificatif du retour » et « Justificatif du chèque initial » (genre `lien`), sur les lignes RETOUR EXTERNE (rattachées et hors demande) — Excel : lien
  hypertexte « Télécharger » absolu (origine de la requête) ; page : lien relatif. Le lien pointe vers la route **existante** `GET /api/treso/pieces-jointes/[id]`, qui applique elle-même ses droits.
  **Aucune permission élargie** : la règle de cette route (`isAdmin` ou `treso.creer_retour_externe`) est extraite dans `peutTelechargerJustificatifsRetourExterne` (`frontend/src/lib/droitsPiecesJointes.ts`),
  utilisée par la route ET par le reporting, qui **ne produit le lien que pour qui peut l'ouvrir** (option `justificatifsRetoursExternes` de `getReportingArbre` ; sinon les identifiants de pièces ne sont même
  pas chargés dans les lignes). Un DG (`voir_reporting` sans `creer_retour_externe`) voit donc la ligne du retour externe mais aucun lien, et la route le refuse toujours (403).
- **Vérifié** : vitest (30 tests `reportingArbre`, dont totaux par devise : une devise, deux devises, pas de contamination, hors demande ; liens avec/sans droit ; libellé d'origine), tsc, eslint, `next build` ;
  e2e `lot-f.mjs` 60/60 (totaux EUR et XOF séparés avec leurs formules SUMIFS, une seule ligne « Total général » sur un export filtré à une devise, libellé d'origine, liens vérifiés par Finance et ouvrables,
  DG sans lien et refusé par la route, page identique) ; régressions des lots précédents.

#### Lot I — changements demandés par le DG : « Montant retourné », motif du règlement, catégorisation à partir d'une date (2026-10-19)

Aucune écriture de caisse créée ni modifiée, `PERMISSIONS_DECISION_NON_DELEGABLES` intacte, devise unique, retour nul = historique seulement. Deux migrations manuelles, additives et idempotentes
(`20261022090000_reglement_motif`, `20261022100000_parametre_categorisation`), horodatées après `20261020090000` ; `migrate diff` vide, rejouées sans effet.

**1. « Montant retourné » (libellé seulement, aucun calcul).** ⚠️ **Corrigé par le lot I bis (consigne initiale erronée : « Montant rendu »)** : le libellé voulu par le DG est « Montant retourné ». Le libellé
« Retourné à la compta », qui désignait ce même montant (retour réceptionné) sur l'écran du retour Finance et sur l'écran du collaborateur, devient « Montant retourné » (`retourAffichage.ts`, source unique
`etatRetourAffiche` ; les deux autres états, « Retourné » — couvert par un retour post-clôture — et « À retourner », restent). Le **reçu PDF du retour** (`RetourReceiptDocument`, qui disait « Montant rendu »
avant le lot I) affiche aussi « Montant retourné », et « Total dépensé + retourné » (ex-« + rendu »). **Laissés tels quels (lot I bis)** : « Montant rendu (FCFA) » du formulaire de retour exceptionnel
post-clôture (autre écran, autre notion) et « Retour nul — rien à rendre » du reçu. **Laissés tels quels, volontairement** : le récapitulatif du collaborateur et la bande de
régularisation (« Retours de caisse … reçus », « Retourné » = total cumulé des retours reçus d'un article/d'une demande, pas le reçu d'un retour), la colonne « Retourné » du reporting et de
l'export (total agrégé), la ligne « Retours de caisse » du reçu de règlement (« Réceptionné » + montant), « Montant à retourner définitif », et les messages d'erreur/historique « montant retourné ».

**2. Motif / nature du règlement** (`backend/src/motifReglement.ts`, pur, testé). `Reglement.motif` (nullable en base). **Obligatoire à la création** (`creerReglementAction`, zod : 5 caractères
minimum, espaces de bord retirés, 300 maximum) côté serveur ET à l'écran (`ReglementForm` : champ « Motif / nature du règlement », bouton « Créer le règlement » grisé tant que le motif est trop court),
Caisse comme Banque. **Modification d'un brouillon** (`modifierReglementAction(…, motif)`, `motifPourModification`) : un brouillon qui a un motif en garde un valide ; un brouillon ANTÉRIEUR sans motif
n'est jamais bloqué (motif vide accepté, motif fourni validé). **Confirmation** (`confirmerReglementAction`) : aucune exigence de motif (un ancien brouillon se confirme). Affiché : sous chaque règlement
de l'écran Finance (`data-motif-reglement`), dans le **parcours de l'article** (étape Réglé : « … — motif : X »), sur le **reçu PDF** (ligne « Motif / nature du règlement » dans les détails de la demande
+ une ligne « Motif : X » sous chaque règlement de l'historique imprimé), dans l'**historique** de la demande (« Règlement confirmé … — motif : X »), et dans le **reporting** : colonne dédiée « Motif / nature du
règlement » du tableau unique du lot F (page et Excel, `motifReglement`, renseignée sur les seules lignes RÈGLEMENT). **Règlements anciens** (aucun motif) : jamais bloqués ni réécrits, affichés « Non renseigné »
partout (`libelleMotifReglement`). Le **bon de caisse** reste minimal (pas de motif). Les e2e qui créent un règlement par l'écran remplissent désormais le champ (`articles-beneficiaire-pieces`, `lot-g`, `reglement-par-article`).

**3. Catégorisation obligatoire à partir d'une date** (remplace la règle permanente du 2026-10-08, qui reste décrite plus haut). Paramètre `ParametreTresorerie` (clé `categorisation.obligatoire_a_partir_du`,
`valeurDate` `DATE` nullable) : **nul = jamais obligatoire** ; sinon obligatoire à partir de ce jour (inclus, comparaison au jour). **La migration le pose à NUL** : rien n'est bloqué au déploiement. Règle unique :
`categorisationObligatoireAu(date, maintenant)` dans `categorisationObligatoire.ts` ; `refusLignesValideesSansCategorie(decisions, lignes, obligatoire)` et `refusDemandeSansCategorie(demande, obligatoire)` PRENNENT
désormais `obligatoire` (paramètre requis : aucun appelant ne peut l'oublier). Chargement : `categorisationEstObligatoire()` / `chargerRegleCategorisation()` (`parametresTresorerie.ts`). Branché sur : `validerLignesAction`,
`validerTotalementAction`/`validerPartiellementAction`/`validerComplementaireAction` (dépense directe), les boutons « Valider » des écrans Finance et DG (`LignesValidationTable`, `ValidationActions`,
`ValidationComplementaireActions`) et **la soumission au DG** (`versLigneCircuit`/`versDemandeCircuit(…, categorisationObligatoire)` : `categorisee` vaut « exigence satisfaite » quand la catégorie n'est pas exigée ;
`circuitDemandeDb` charge la règle à chaque transition) — sinon un article destiné au DG aurait gardé un blocage que la validation n'a plus. Une ligne rejetée n'a jamais eu besoin de catégorie. **Écran** : carte
« Catégorisation obligatoire pour valider » en tête de `/treso/finance/categories` (⚠️ depuis le lot J ter : onglet « Catégories » de `/treso/finance/budgets`, l'ancienne adresse redirige ; garde de la page : `isAdmin` ou `treso.gerer_categories` — la Finance ; **aucune permission nouvelle**), champ date, « Enregistrer »,
« Ne jamais exiger », règle en vigueur en clair et 5 derniers changements ; `definirDateCategorisationAction` revérifie la garde. **Historisé** : `HistoriqueEntry` (entité `ParametreTresorerie`, action
`parametre_categorisation_obligatoire`, « ancienne → nouvelle », auteur) + `majAt`/`majParId`. Changer la date ne touche aucune demande, aucun article validé sans catégorie (ils restent validés) ni aucune écriture.

**Points ouverts** : (a) un article validé sans catégorie n'alimente aucune allocation de budget (comportement existant pour les anciens articles) : le suivi budgétaire de la catégorie ne le voit pas tant qu'il n'est pas
catégorisé — or `categoriserLigneAction` refuse une ligne déjà décidée, donc il ne pourra plus l'être ; (b) la date est comparée au jour UTC du serveur (= Abidjan, sans heure d'été) ; (c) le bon de caisse n'affiche pas le
motif ; (d) la colonne « Retourné » des écrans/exports (total cumulé) garde son libellé.

**Vérifié** : vitest (881+ tests : `motifReglement`, `categorisationObligatoire` avant/jour même/après/nul/invalide, `categorisationSoumission`, parcours et reporting avec motif), tsc, eslint, `next build` ; migrations depuis zéro
sur base jetable, `migrate diff` vide, rejouées sans effet ; e2e `lot-i.mjs` (date nulle / demain / aujourd'hui / remise à nul, refus serveur par appel direct de `validerLignesAction`, motif de 4 caractères et d'espaces refusés,
Caisse et Banque, modification, anciens règlements « Non renseigné » jamais modifiés, reçu PDF, parcours, historique, reporting page et Excel, « Montant retourné » écran Finance / collaborateur / PDF, grand livre de caisse identique).

#### Lot I bis — libellé du reçu du retour : « Montant retourné », pas « Montant rendu » (2026-10-23)

Correction d'une erreur de consigne du lot I. Libellé seulement : aucun calcul, aucune écriture de caisse, aucune migration. `etatRetourAffiche` (source unique : écran Finance du retour, page du collaborateur)
et le reçu PDF du retour affichent « Montant retourné » ; « Retourné à la compta » ne s'affiche plus nulle part. Tests : `e2e/lot-i.mjs` (écran Finance, collaborateur, PDF : « Montant retourné », ni « Montant rendu » ni
« Retourné à la compta »). Points laissés : voir la section « Lot I » ci-dessus.

#### Lot J — budgets : paramétrage soumis au DG, seuils d'alerte, restes affichés à chaque validation (2026-10-19)

> **⚠️ Partiellement REMPLACÉ par le lot J ter (2026-10-20, juste en dessous)** : le **budget global n'est plus un montant saisi**, c'est le **solde de caisse réel** ; la
> Finance n'en règle que les seuils (en montant). La soumission et la décision se font seul **ou en lot**, et la page « Catégories » est fusionnée dans « Budgets ». Tout ce
> qui suit sur les budgets de **catégorie** reste exact ; ce qui concerne un budget global « montant saisi, consommé au règlement, seuil en pourcentage » ne l'est plus.

Aucune écriture de caisse créée ni modifiée ; le budget reste **consommé au règlement** ; les règlements Banque comptent comme fonds remis ;
devise unique ; garde 8 et `PERMISSIONS_DECISION_NON_DELEGABLES` intactes. Migration additive idempotente `20261023090000_budgets_parametrage`
(rejouée sans effet, `migrate diff` vide). Règles **pures** dans `backend/src/budgets.ts` (53 tests), lecture/écriture dans `backend/src/budgetsDb.ts`.

**Audit de l'existant (avant le lot).** Il n'y avait **pas de budget global**. Un budget de catégorie était une seule colonne `Categorie.budgetAlloue`
(nul = illimité), modifiable sans validation par l'Admin ou la Finance (`modifierBudgetCategorieAction`), sans date d'effet ni seuil. Consommé =
somme des `ReglementCategorieAllocation` des règlements confirmés et non annulés (`getMontantConsommeCategorie`, l'unique source), contrôle
**bloquant seulement à la confirmation d'un règlement** (`confirmerReglementAction` : allocation > reste de la catégorie → refus de l'ensemble). Le
budget est **partagé** par toutes les demandes de la catégorie (jamais par demandeur ni service). Lecteurs : aperçu de catégorisation
(`BudgetCategorieApercu`), barres du dashboard (`getTopCategoriesBudget`), « Suivi budgétaire » du reporting, refus de suppression d'une catégorie.

**Modèle.** `BudgetParametrage` (portée GLOBAL ou CATEGORIE, montant, `dateDebut`, `dateFin` facultative, `modeSeuil` POURCENTAGE | MONTANT, `seuilOrange`,
`seuilRouge`, statut EN_ATTENTE | VALIDE | REFUSE, `repris`, soumis par/le, décidé par/le, motif de refus ; CHECK en base : montant > 0, portée/catégorie,
fin ≥ début, seuil complet ou absent avec rouge < orange) ; `BudgetDepassement` (demande de confirmation d'un dépassement rouge : DEMANDE → CONFIRME →
UTILISE, à usage unique) ; `LigneDemande.budgetApresValidation` (photo JSON du reste après la validation de l'article). `Categorie.budgetAlloue` est
**l'ancienne valeur : conservée, plus jamais lue ni écrite** (retour arrière).

**Règles (une seule définition, `budgets.ts`).**
- **Paramétrage** : la Finance (`treso.modifier_budget_categorie`) saisit montant, date d'effet (jamais dans le passé), fin facultative et seuil facultatif ;
  `validerSaisieParametrage` refuse : rouge ≥ orange, pourcentage hors 0–100, seuil en montant > budget, fin avant début, montant ≤ 0. **Soumis** au DG
  (`treso.valider_budget`) qui valide ou rejette (motif ≥ 3 caractères) ; jamais le compte qui a soumis. **Rien n'est pris en compte avant la validation**, et un
  paramétrage n'est **jamais modifié** : `budgetEnVigueur(parametrages, portée, catégorie, jour)` retient, parmi les VALIDÉS dont la période contient le
  jour, celui de début le plus récent (le nouveau remplace l'ancien à sa date d'effet, l'historique reste). Un seul paramétrage en attente par budget.
- **Seuils** : pourcentage restant OU montant restant ; `niveauAlerte` inclusif (reste ≤ seuil) en centimes exacts ; ORANGE puis ROUGE (plus bas). **Sans seuil,
  aucune alerte**, même en dépassement.
- **Réservé = max(consommé au règlement, engagé par les validations)**, depuis la date d'effet du budget en vigueur (la consommation d'avant ne compte pas).
  Engagé = articles validés (ou validés par le DG en attente de confirmation) + montant validé des dépenses directes (date de création, faute de date de
  validation). Sans ce « engagé », le reste ne bougerait qu'au règlement et le prévisionnel serait vide. Global : tous les règlements/articles ; catégorie :
  ceux de la catégorie.
- **Prévisionnel à CHAQUE validation** (`previsionBudget`, aucune écriture) : reste du budget global ET de chaque catégorie touchée après la validation, jamais
  plafonné à 0 (« dépassé de X »). Affiché par `BudgetPrevision` : tableau des articles de la Finance (calcul en direct côté client à partir du contexte chargé
  par `chargerBudgetValidation`), décision du DG sur un article soumis, dépense directe (validation totale, partielle, complémentaire). Les articles déjà validés
  par le DG ne sont pas recomptés à la confirmation de la Finance.
- **ORANGE** : alerte visible, validation permise, entrée `alerte_budget` dans l'historique, notification (`notifierAlerteBudget`) à la Finance
  (`decider_finance`) et au DG (`decider_dg`), sauf l'auteur. **ROUGE** : validation **bloquée côté serveur** (`controlerBudgetValidation`, sous verrou
  `pg_advisory_xact_lock` : deux validations simultanées voient le même reste) tant que le DG n'a pas confirmé. **Seul le DG confirme** (`treso.decider_dg`,
  jamais délégable) : s'il valide lui-même, il confirme **dans le même geste** (motif ≥ 10 caractères, `BudgetDepassement` créé UTILISE, historique
  `confirmation_depassement_budget`) ; pour une validation de la Finance, la Finance **demande** (`demanderConfirmationDepassementAction` → DEMANDE, DG notifié),
  le DG confirme sur `/treso/finance/budgets` (motif obligatoire, `confirmerDepassementBudgetAction`), la Finance est notifiée et valide : la confirmation est
  consommée (UTILISE, usage unique). Un motif saisi par la Finance ne débloque rien (revérifié par appel direct).
- Chemins branchés : `validerLignesAction`/`deciderArticles` (Finance, et DG cas b), `deciderLigneDG` (DG, article soumis), `validerTotalementAction`/
  `validerPartiellementAction`/`validerComplementaireAction` (dépense directe). Non concernés (aucun montant décidé) : étape Service, validation du DG d'une
  demande soumise entière, approbation de clôture.
- **Photo du budget** (`snapshotBudgetLigne`) posée **une seule fois** sur l'article à sa première validation (DG ou Finance), jamais recalculée. Montrée dans le
  **parcours de l'article** (`getParcoursArticles(demandeId, { avecBudget: true })`, **écrans Finance et DG seulement** — ni demandeur, ni responsable de service,
  ni PDF), dans le **reporting** (colonne « Budget après validation (reste) » du tableau unique et de l'Excel, lignes ARTICLE) et le **suivi budgétaire**
  (global en tête, période, réservé, reste après validations, seuils, niveau ; page et feuille Excel). Les 4 actions d'historique budget sont de la gestion
  interne (`ACTIONS_GESTION_INTERNE`) : jamais montrées au demandeur.
- **Écran `/treso/finance/budgets`** (entrée de menu « Budgets ») : budgets en vigueur (montant, réservé, reste, période, seuils, niveau), dépassements à
  confirmer (DG), paramétrages en attente (boutons Valider / Rejeter avec motif pour le DG), formulaire de paramétrage (Finance), historique complet. Garde :
  `modifier_budget_categorie` | `valider_budget` | `decider_dg` | `voir_dashboard_finance` (consultation). `/admin/categories` et `/treso/finance/categories`
  n'affichent plus qu'un budget **en lecture seule** (+ lien) : `modifierBudgetCategorieAction` et son champ éditable sont **supprimés**. Une catégorie qui a
  un paramétrage (tout statut) ne se supprime plus (désactiver).
- **Règlement** (`confirmerReglementAction`), dashboard (`getTopCategoriesBudget`), aperçu de catégorisation et reporting lisent désormais le budget **en
  vigueur** (`getBudgetsCategoriesEnVigueur`, consommé depuis sa date d'effet). Règle inchangée : refus de l'ensemble si une allocation dépasse le reste.
- **Migration des budgets existants** : chaque `Categorie.budgetAlloue` non nul devient un paramétrage **VALIDÉ** (`repris`, sans auteur ni décideur), début
  **2000-01-01** (toute la consommation passée reste comptée, comportement inchangé), **sans date de fin**, seuil **par défaut = pourcentage restant, orange 20,
  rouge 0** (`SEUIL_BUDGET_PAR_DEFAUT`) : ROUGE seulement à l'épuisement, donc rien n'est bloqué au déploiement tant qu'un budget n'est pas épuisé. Aucun budget
  global n'existait : aucun créé. Idempotente (`ON CONFLICT DO NOTHING`).
- **Permissions** : **une seule nouvelle**, `treso.valider_budget` (le DG valide/rejette les paramétrages), créée **dans le seed ET par la migration** de
  rattrapage (donnée aux rôles qui portent `treso.decider_dg` : le DG seul, jamais un nom de rôle). Paramétrer réutilise `treso.modifier_budget_categorie`
  (Finance, déjà en production) ; confirmer un dépassement réutilise `treso.decider_dg`. **À attribuer via `/admin/roles`** : cocher `treso.modifier_budget_categorie`
  sur les rôles qui paramètrent (Finance) et `treso.valider_budget` sur celui qui valide (DG), puis rien d'autre. `supprimerUtilisateurAction` compte les 4 nouvelles relations vers `User`.

**Décisions / points ouverts.** (1) Le contrôle bloquant du **règlement** reste « allocation > reste » : un dépassement du budget **confirmé par le DG à la
validation** sera quand même refusé au règlement tant que le budget n'est pas relevé (nouveau paramétrage) — non assoupli, car « consommé au règlement (inchangé) ».
(2) Le budget global n'a **pas** de blocage au règlement (seulement l'alerte à la validation). (3) Réservé = max(consommé, engagé) ; la date de validation d'une
dépense directe est approchée par sa date de création. (4) Un nouveau paramétrage repart de **zéro de consommation à sa date d'effet** (budget par période) : pour
relever un budget sans remettre le compteur à zéro, saisir un début « depuis toujours » est impossible (début ≥ aujourd'hui) — à arbitrer si besoin. (5) L'**Admin** ne
paramètre plus les budgets (sauf s'il porte `modifier_budget_categorie`). (6) Pas de rejet par le DG d'une demande de confirmation de dépassement (il ne confirme
simplement pas) ni de retrait par la Finance. (7) Un article sans catégorie ne touche que le budget global.

**Vérifié** : vitest (53 tests `budgets`, 937 au total), tsc, eslint, `next build` ; migration depuis une base portant des budgets existants, rejouée sans effet, `migrate diff`
vide ; e2e `lot-j.mjs` 86/86 (migration et permissions, saisie incohérente rejetée, soumission/validation/rejet du DG avec motif, budget futur non en vigueur, restes global et
catégorie à chaque validation, ORANGE puis ROUGE, blocage serveur par appel direct, demande de confirmation, seul le DG confirme, usage unique, le DG qui valide confirme dans le
même geste, parcours, rien montré au demandeur, reporting page et Excel, budget sans seuil, budget global rouge, aucune écriture de caisse) ; régressions des lots précédents
(`lot-g` et `reglement-par-article` adaptés : le budget y est un paramétrage validé).

#### Lot J ter — budget global = solde de caisse, soumission en lot, page Catégories fusionnée dans Budgets (2026-10-20)

> **⚠️ Présentation REMPLACÉE par le lot J quater (juste en dessous)** : la page Budgets sépare « Budget de caisse » et « Budgets par catégorie » (sections, formulaires, actions, notifications et historiques propres) ; les actions mixtes `soumettreParametragesBudgetAction` / `deciderParametragesBudgetAction` et le formulaire unique en lot n'existent plus. Les règles (solde de caisse réel, seuils en FCFA, lot tout ou rien, décision seul ou en lot) tiennent.

Aucune écriture de caisse créée ni modifiée ; le budget d'une catégorie reste **consommé au règlement** ; les règlements Banque restent des fonds remis mais n'entrent **jamais**
dans le solde de caisse ; devise unique ; garde 8 et `PERMISSIONS_DECISION_NON_DELEGABLES` intactes ; **aucune permission nouvelle**. Migration idempotente
`20261024090000_budget_global_solde_caisse` (rejouée sans effet, `migrate diff` vide). Règles pures dans `backend/src/budgets.ts`, couche base dans `backend/src/budgetsDb.ts`.

**1. Budget global = solde de caisse réel (décision du DG).** Le global n'a plus de montant : `BudgetParametrage.montant` devient facultatif (nul pour le global, obligatoire > 0 pour une
catégorie, imposé par la contrainte `BudgetParametrage_coherence_v2_check`). Le « budget » du périmètre global est `getSoldeCaisse()` (journal de caisse, jamais modifié) ; sa « réserve » est
ce qui est déjà validé et pas encore sorti de la caisse. Le **reste global** affiché à chaque validation (Finance, DG, dépense directe, parcours, reporting) =
**solde de caisse actuel − engagé non sorti − cette validation** (jamais plafonné à 0 : négatif = « solde prévisionnel négatif »).
- **Ce qui compte dans l'engagé** (`chargerDetailCaisse`, `perimetreCaisse`) :
  - `engageCaisseConnu` : règlements en mode **CAISSE** créés mais **non confirmés** (brouillons) — le mode est connu ;
  - `engageModeInconnu` : par demande ouverte (ni rejetée, ni clôturée, ni abandonnée), les montants **validés** (articles validés, articles validés par le DG en attente de la Finance,
    montant validé d'une dépense directe) **moins tous les règlements non annulés** de la demande (toute nature, tout mode) — il ne reste que l'argent validé **sans aucun règlement**.
  - Un règlement **Banque** (brouillon ou confirmé) ne compte **jamais** ; un règlement **Caisse confirmé** est déjà dans le solde (SORTIE du journal) et ne compte plus dans l'engagé.
  Conséquence vérifiée : confirmer un règlement Caisse baisse le solde ET l'engagé du même montant (le reste ne bouge pas) ; un règlement Banque fait disparaître l'engagé sans toucher au solde.
- **Ce qu'on ne peut PAS savoir à la validation** : le **mode de règlement** (Caisse ou Banque) n'est choisi qu'au règlement. Pour tout montant validé sans règlement, le prévisionnel **suppose
  la Caisse** (hypothèse prudente : le reste affiché est une **borne basse** — si le règlement se fait finalement par banque, le solde réel sera plus élevé). L'écran le dit en clair
  (« mode non encore connu, supposé en caisse ») et détaille la composition : solde actuel − règlements Caisse à confirmer − validé sans règlement − cette validation. Rien n'est deviné de plus.
- **Seuils du global : montant (FCFA) uniquement**, orange puis rouge strictement plus bas (rouge ≥ 0), avec date d'effet (début ≥ aujourd'hui, fin facultative) ; **obligatoires** pour un
  nouveau paramétrage global (`validerSaisieParametrage`) ; un pourcentage est refusé (pas de total de référence) ; un montant envoyé par un client est **ignoré** (nul en base). Soumis au DG
  (`treso.valider_budget`), utilisable seulement une fois validé, jamais modifié en place (comme les autres).
- **Alertes** (règle du lot J inchangée) : **orange** = alerte visible + notification Finance et DG (sauf l'auteur), validation permise ; **rouge**, ou **prévisionnel négatif**, = validation bloquée
  jusqu'à la confirmation du DG avec motif (≥ 10 caractères) — demandée par la Finance, ou donnée par le DG dans le même geste. Un reste négatif est toujours ≤ rouge (rouge ≥ 0) : dès qu'un seuil
  global est en vigueur, un prévisionnel négatif est donc rouge.
- **Sans seuil global validé : aucune alerte globale** (le solde de caisse prévisionnel s'affiche quand même). Une base qui n'a jamais validé de seuil global ne bloque donc **rien** au déploiement.
- **Migration** : chaque paramétrage global du lot J est converti sur place (statut, période et trace conservés) : montant **ignoré** (nul) ; seuil en montant **conservé** ; seuil en pourcentage →
  `SEUIL_CAISSE_PAR_DEFAUT` (**orange 100 000 FCFA, rouge 0 FCFA** : rouge seulement quand la caisse est à sec) ; sans seuil → sans seuil. Rejouée sans effet (condition `montant IS NOT NULL`).
  Testé sur une base portant les 4 cas (miroir pur `convertirParametrageGlobalLotJ`).
- **Affichage** : bloc « Solde de caisse (budget global) » (`BudgetPrevision`, partout où le lot J montrait le reste global) ; photo de l'article (`budgetApresValidation.global`) et parcours disent
  « Solde de caisse prévisionnel » ; reporting « Suivi budgétaire » : ligne « Budget global (solde de caisse) » (solde actuel, consommation « — », reste après validations, seuils, niveau) et colonne
  Excel « Détail (budget global = solde de caisse) ». Le demandeur ne voit rien (gestion interne, inchangé).

**2. Budgets de catégorie (inchangés sur le fond).** Montant saisi, seuil au choix en pourcentage restant OU en montant restant, orange puis rouge, date d'effet, soumission au DG avant usage.
**Alertes vérifiées chez la Finance ET chez le DG** : `notifierAlerteBudget` notifie les porteurs de `treso.decider_finance` **et** de `treso.decider_dg` (hors l'auteur de la validation), pour un
périmètre global comme pour une catégorie (e2e `lot-j.mjs` 3b pour une catégorie, `lot-j-ter.mjs` 5b pour le solde de caisse ; le DG qui valide, la Finance est prévenue).

**3. Soumission seul ou en lot.** Un seul formulaire (`ParametrageBudgetForm`) : tableau « Budget global = solde de caisse » + une ligne par catégorie active, cases à cocher, **dates d'effet
communes à la sélection**, bouton « Soumettre la sélection au DG » (grisé sans case cochée) ; une ligne dont un paramétrage attend déjà le DG est désactivée. `soumettreParametragesBudget` :
**tout ou rien** (toute la sélection est contrôlée AVANT la moindre écriture : saisie incohérente, catégorie introuvable, budget déjà en attente, même budget deux fois → rien n'est créé), verrou
`pg_advisory_xact_lock`, **un paramétrage et une trace d'historique (`budget_soumis`) par élément**, **une seule notification** pour le DG (« n budgets à valider »). Les erreurs reviennent par ligne.
**Décision du DG seul ou en lot** (`ParametragesEnAttente`, `deciderParametragesBudget`) : cases à cocher + « Valider la sélection » / « Rejeter la sélection » (motif commun), ou les boutons de
chaque budget (motif propre) ; l'action accepte aussi un motif **par élément** (à défaut le motif commun) ; rejet sans motif pour un élément → **rien n'est décidé**. Chaque élément garde son statut
et sa trace (`budget_valide` / `budget_refuse`). **Le DG ne décide jamais ce qu'il a lui-même soumis** (case désactivée ; dans un lot l'élément est **ignoré avec sa raison**, les autres sont décidés ;
un élément déjà décidé est ignoré de même). **Une seule notification par soumetteur et par lot** (« 2 budgets validés par le DG » / « 2 budgets rejetés par le DG », motifs inclus).

**4. Page « Catégories » fusionnée dans « Budgets ».** L'entrée de menu « Catégories » de la Finance est retirée ; « Budgets » apparaît pour qui paramètre/valide/consulte les budgets **ou**
gère les catégories (`canVoirBudgets || canGererCategories`). `/treso/finance/budgets` a deux onglets (`?onglet=categories`) ; `/treso/finance/categories` **redirige** vers l'onglet « Catégories ».
**Fonctions de l'ancienne page, toutes conservées** (aucune supprimée) : règle « catégorisation obligatoire à partir d'une date » (lot I, `CategorisationObligatoireDate`, `parametreActions.ts`,
historique des 5 derniers changements), création de catégorie, liste des catégories avec création d'objet, suppression de catégorie et d'objet, **activation / désactivation réservée à l'Admin**
(inchangé : masquée pour la Finance), budget en vigueur en lecture seule. Il n'existait pas de « modification » (renommage) de catégorie, et il n'en a pas été ajouté. Accès **inchangé** par permission :
Admin ou `treso.gerer_categories` pour l'onglet Catégories (le DG, qui ne l'a pas, ne le voit pas ; l'Assistant Finance n'a aucun des deux), permissions budgets pour l'onglet Budgets ; chaque Server
Action revérifie sa permission. `/admin/categories` (console Admin) est inchangée.

**Points ouverts / limites** : (1) la **borne basse** du solde prévisionnel suppose la Caisse pour tout ce qui n'a pas encore de règlement — un décideur peut donc voir « rouge » alors que les
règlements futurs se feraient par banque ; (2) **sans seuil global validé, un solde prévisionnel négatif ne bloque pas** (« rien ne doit être bloqué au déploiement ») : à arbitrer si le DG veut
bloquer systématiquement le négatif ; (3) le seuil par défaut de la migration (orange 100 000 / rouge 0 FCFA) est un choix documenté, pas une donnée du client ; (4) les **dates d'effet sont
communes** à une sélection (pour des dates différentes, soumettre en plusieurs fois) ; (5) le contrôle bloquant au **règlement** d'une catégorie (allocation > reste) est inchangé : un dépassement
confirmé à la validation sera refusé au règlement tant que le budget n'est pas relevé ; il n'existe **aucun blocage du solde par le budget global au règlement** (le contrôle de solde de caisse
insuffisant de `confirmerReglementAction` est l'existant, inchangé) ; (6) l'engagé d'une dépense directe se lit sur `Demande.montantValide` (comme au lot J) ; (7) l'Admin n'atteint pas l'onglet
Catégories de Budgets sans permission Trésorerie (le layout Finance ne l'admet pas seul — comme avant pour l'ancienne page) : il garde `/admin/categories`.

**Vérifié** : vitest (`budgetsCaisse.test.ts` 41 tests : périmètre caisse, prévisionnel, seuils en montant, orange, rouge, négatif, sans seuil, saisie globale, lot tout ou rien, migration ; 978 au total),
tsc, eslint, `next build` ; migration sur une base portant 4 paramétrages globaux (montant, pourcentage, en attente, sans seuil) puis rejouée, `migrate diff` vide, contraintes testées ; e2e
`lot-j-ter.mjs` 96/96 (migration, page fusionnée avec création/suppression de catégorie et d'objet, ancienne URL, menu, accès par rôle, global sans montant, lot tout ou rien, notifications uniques,
décision en lot, motif propre/commun, soumission du DG ignorée, solde de caisse recoupé avec un calcul SQL indépendant, règlements Caisse/Banque, orange, rouge, négatif, DG dans le même geste,
parcours, reporting page et Excel, journal de caisse intact) ; `lot-j.mjs` adapté (85/85) ; régressions des lots I, C, F, G, H et précédents.

#### Lot J quater — page Budgets : deux sections séparées, « Budget de caisse » et « Budgets par catégorie » (2026-10-21)

Décision de l'utilisateur : pour plus de clarté, la page « Budgets » (onglet Budgets) sépare le budget de caisse et les budgets de catégorie, **chacun dans sa propre section, sans mélange**.
**Aucune migration, aucun changement de calcul ni de règle** (budget consommé au règlement, alertes orange/rouge, confirmation du DG du rouge, budget de caisse = solde de caisse réel, seuils
en FCFA), aucune écriture de caisse créée ni modifiée, aucune permission nouvelle ni modifiée, `PERMISSIONS_DECISION_NON_DELEGABLES` intacte. Les onglets « Catégories » (création, objets, date de
catégorisation obligatoire) et la redirection de `/treso/finance/categories` sont inchangés. Le moteur (`backend/src/budgets.ts`, `budgetsDb.ts`) n'a pas été touché.

**Avant (audit)** : l'onglet Budgets empilait des blocs mixtes — « Budgets en vigueur » (la ligne du solde de caisse puis le tableau des catégories), « Paramétrages en attente du DG » (liste
mélangée), « Nouveau paramétrage » (UN formulaire en lot avec la ligne « solde de caisse » au milieu des catégories, dates communes) et « Historique des paramètres » (un seul tableau). Une seule
action de soumission et une seule action de décision servaient aux deux, avec des notifications génériques (« n budgets à valider »).

**Maintenant** — `/treso/finance/budgets` (onglet Budgets), de haut en bas :
- **« Dépassements à confirmer »** (DG seul, `treso.decider_dg`) — bloc commun conservé en tête : un dépassement rouge concerne indifféremment la caisse ou une catégorie.
- **Section « Budget de caisse »** (`data-section-caisse`) : le **solde de caisse réel** (jamais un montant saisi : solde actuel, déjà validé pas encore sorti, solde prévisionnel), les **seuils orange
  et rouge en FCFA** avec leur période (date d'effet), le **statut du dernier paramétrage** (en attente du DG / validé / rejeté) et le niveau d'alerte ; les **seuils en attente du DG** (liste propre,
  décision seul ou en lot) ; le **formulaire de paramétrage des seuils** (`ParametrageCaisseForm` : date de début jamais dans le passé, fin facultative, deux champs FCFA — aucun champ montant, aucun
  pourcentage) ; **son propre historique** (`data-historique-caisse`, sans colonne catégorie).
- **Section « Budgets par catégorie »** (`data-section-categories`) : **un tableau avec UNE ligne par catégorie** (toutes les catégories actives, même sans budget, plus celles désactivées qui ont encore un
  budget en vigueur) — budget en vigueur, consommé, réservé, reste, période, seuils, **statut** du dernier paramétrage (`data-statut-categorie`), alerte — ; les budgets en attente du DG ; le
  **formulaire de paramétrage** (`ParametrageCategoriesForm` : cases à cocher, dates communes à la sélection, soumission individuelle ou en lot, tout ou rien) ; **son propre historique**
  (`data-historique-categories`, avec colonnes catégorie et montant).

**Actions et notifications PAR section** (`budgets/actions.ts`, `lib/notificationsBudget.ts`) — remplacent `soumettreParametragesBudgetAction` / `deciderParametragesBudgetAction` :
| Section | Soumettre (Finance, `treso.modifier_budget_categorie`) | Valider / rejeter (DG, `treso.valider_budget`) |
|---|---|---|
| Caisse | `soumettreSeuilsCaisseAction(saisie)` | `deciderSeuilsCaisseAction(elements, valider, motifCommun?)` |
| Catégories | `soumettreBudgetsCategoriesAction(saisies)` | `deciderBudgetsCategoriesAction(elements, valider, motifCommun?)` |
- **La portée est imposée par l'action, jamais lue de l'entrée** : l'action de caisse force `GLOBAL` (montant et catégorie envoyés par un client sont ignorés — testé), celle des catégories force `CATEGORIE` et
  refuse une ligne sans catégorie. Un pourcentage envoyé pour la caisse reste refusé par la validation (rien n'est converti en silence).
- **Les actions de décision revérifient la portée de chaque identifiant en base** : décider un paramétrage de l'autre section est refusé (testé dans les deux sens), sans rien écrire.
- Notifications propres : « Seuils de caisse à valider » / « Seuils de caisse validés (rejetés) par le DG » ; « Budget de catégorie à valider » / « n budgets de catégorie à valider » /
  « n budgets de catégorie validés (rejetés) par le DG ». Toujours UNE notification par lot et par soumetteur (motifs inclus au rejet). Les notifications d'alerte orange/rouge et de confirmation de
  dépassement sont inchangées.
- Inchangés : le DG ne décide jamais ce qu'il a soumis (case et boutons désactivés, ignoré côté serveur), motif obligatoire au rejet (par élément ou commun), une trace d'historique par élément, un seul
  paramétrage en attente par budget, un nouveau paramétrage ne modifie jamais l'ancien et n'est utilisable qu'une fois validé, à sa date d'effet.

**Blocs retirés de l'écran** (devenus doublons ou inutiles après la séparation) : le bloc mixte « Budgets en vigueur » (remplacé par l'encadré du solde de caisse et le tableau des catégories) ; la liste
unique « Paramétrages en attente du DG » (une liste par section) ; le formulaire unique `ParametrageBudgetForm` (supprimé, remplacé par `ParametrageCaisseForm` et `ParametrageCategoriesForm`) avec sa ligne
« Budget global = solde de caisse » mêlée aux catégories ; l'historique unique des paramétrages (un par section) ; les deux actions mixtes et leurs notifications génériques.

**Points ouverts** : (1) **la décision en lot du DG existe dans chaque section, mais celle de caisse ne s'affiche jamais** : la règle du lot J (un seul paramétrage en attente par budget) limite la caisse à
UN paramétrage en attente à la fois ; la barre de lot n'apparaît que s'il y en a au moins deux (le même composant sert les deux sections). Lever cette limite serait un changement de règle, non fait.
(2) Le bloc « Dépassements à confirmer » reste commun aux deux sections (un dépassement peut viser la caisse ou une catégorie dans la même validation). (3) Les dates d'effet restent communes à la sélection
d'un lot de catégories. (4) Le tableau des catégories lit « Consommé » et « Réservé » du contexte budgétaire existant (consommé au règlement depuis la date d'effet ; réservé = le plus grand du consommé et de
l'engagé) : aucun nouveau calcul. (5) Le statut d'une catégorie est celui de son **dernier paramétrage soumis** (en attente, validé ou rejeté) : une catégorie dont le dernier paramétrage a été rejeté affiche
« Rejeté » alors que son budget en vigueur peut venir d'un paramétrage validé plus ancien. **(⚠️ résolu par le lot J bis : « Dernier paramétrage rejeté » + budget conservé affichés.)**

**Vérifié** : vitest (978 réussis), tsc, eslint, `next build` ; e2e `lot-j-ter.mjs` 117/117 (deux sections et leur contenu, formulaire de caisse sans montant ni pourcentage, portée imposée par chaque action, refus
croisés, notifications propres, historiques séparés, tableau des catégories, décision seul et en lot par section, lot tout ou rien, soumission du DG ignorée, parcours, reporting, journal de caisse intact) ;
`lot-j.mjs` adapté 85/85 ; `lot-i.mjs` 56/56 ; régressions des lots C, F, G, G bis, G ter, H et précédents.

#### Lot J bis — confirmation de dépassement et règlement, « dernier paramétrage rejeté », catégories désactivables par la Finance (2026-10-20)

Aucune écriture de caisse créée ni modifiée ; budget toujours **consommé au règlement** ; `PERMISSIONS_DECISION_NON_DELEGABLES` intacte ; **aucune permission nouvelle** ; devise unique.
Une migration additive, rejouable, **justifiée** : `20261025090000_budget_depassement_couverture` ajoute `BudgetDepassement.couverture` (JSONB, nullable) — sans elle, le règlement ne saurait pas ce que le DG
a autorisé (le `resume` d'un dépassement est un texte, pas une donnée exploitable). `migrate diff` vide.

**1. La confirmation du DG couvre le règlement de l'article.** *Incohérence corrigée* : un dépassement du seuil rouge confirmé par le DG à la validation était ensuite refusé à la confirmation du règlement
(`confirmerReglementAction` : « allocation > reste du budget de la catégorie »).
- **Ce qui est enregistré** (`couvertureDepuisAjouts`, `backend/src/budgets.ts`, pur) : à l'UTILISATION de la confirmation (validation effective), `couverture` = `[{ ligneId, categorieId, montant }]` — le montant de CHAQUE
  article validé (ou, pour une dépense directe, `ligneId` nul) dans les seules catégories qui atteignent le seuil rouge. Elle est calculée sur la validation RÉELLE, pas sur la demande de confirmation : si la Finance
  valide moins d'articles que prévu, seuls ceux-là sont couverts. Écrite dans les deux chemins (le DG confirme dans le même geste ; confirmation demandée par la Finance puis utilisée). `AjoutBudget` gagne `ligneId`
  (renseigné par `ajoutsPourArticles`).
- **La règle** (`partieCouverteReglement`, pur, centimes) : pour l'allocation d'un règlement (article, catégorie), `couvert = min(montant du règlement, couverture totale de l'article dans la catégorie − déjà réglé
  (règlements confirmés non annulés du même article/catégorie, hors ce règlement))` ; **`aControler = montant − couvert`**. `confirmerReglementAction` n'applique la couverture que si l'allocation dépasse le reste du
  budget **et** que `aControler` tient dans ce reste ; sinon le refus d'origine (« Ce règlement dépasse le budget disponible… ») est inchangé. Donc : règlement dans la limite confirmée = accepté ; règlement au-delà
  du montant confirmé = l'excédent doit tenir dans le budget, sinon refusé ; **un autre article de la même catégorie n'est jamais couvert** ; un article sans confirmation garde la règle d'origine. Le plafond du
  règlement par article (montant validé) et le contrôle du solde de caisse sont inchangés.
- **Chargement** : `chargerCouvertureReglement` (`budgetsDb.ts`, lecture seule) lit les confirmations `UTILISE` de la demande (seules les validations effectives comptent, jamais une confirmation seulement `CONFIRME`).
- **Trace** : `HistoriqueEntry` (demande) `reglement_couvert_depassement`, posée dans la MÊME transaction que la confirmation du règlement, **seulement quand la couverture a réellement joué** : « Règlement de X FCFA
  confirmé au-delà du reste du budget de « Cat » : dépassement confirmé par <DG> (motif : …) — montant couvert par cette confirmation : A FCFA sur B FCFA confirmés[, C FCFA contrôlés sur le reste du budget] ».
  La validation elle-même ajoute « cette confirmation couvre aussi le règlement jusqu'à X FCFA » aux entrées `confirmation_depassement_budget` / `depassement_budget_utilise`. Libellé `Règlement couvert par la
  confirmation du DG (dépassement de budget)`, **gestion interne** (jamais montrée au demandeur, comme les autres actions budget).
- **Affichage** (Finance et DG seulement) : parcours de l'article — « Dépassement de budget confirmé par le DG — <qui> (motif : …) : couvre le règlement de cet article jusqu'à X FCFA » (`phrasesCouvertureParArticle`,
  `data-couverture-reglement`) ; reporting (page et Excel) : même phrase dans la colonne « Budget après validation (reste) » de la ligne ARTICLE. Rien chez le demandeur ni dans les PDF.
- **Anciennes confirmations** (utilisées avant ce lot, `couverture` nul) : **ne couvrent aucun règlement** (rien n'est deviné). À traiter à la main si le cas existe : redemander une confirmation ou relever le budget.

**2. Page « Budgets », section catégories.** Quand le dernier paramétrage d'une catégorie a été rejeté, la ligne affiche « **Dernier paramétrage rejeté** » et, dessous, « Budget en vigueur conservé : X FCFA (période) »
(`data-dernier-parametrage-refuse`, `data-budget-conserve`) — ou « Aucun budget en vigueur » si elle n'en a jamais eu. Les colonnes budget / consommé / reste montraient déjà le budget en vigueur : la mention le dit
désormais explicitement. Un dernier paramétrage en attente ou validé garde son badge habituel.

**3. e2e/lot-g : 60 → 59 contrôles — explication.** Le contrôle disparu est `"5. export : colonnes d'article d'origine et de règlements"` (colonnes « Article (libellé Finance) » / « Article (libellé d'origine du demandeur) » de
la feuille **« Retours de caisse »**). Il n'a pas disparu au lot J mais au **lot F** (commit `a46f643`), qui a remplacé cette feuille par le tableau unique : le contrôle visait une feuille qui n'existe plus, et le
remplacement du lot F ne portait que sur la présence de la feuille « Reporting » ; le compte passait de 60 à 59 sans que rien n'ait été ajouté. **Rétabli au lot J bis**, adapté à la feuille unique :
`"5. export : colonnes d'article d'origine (Finance + demandeur) et de règlements Caisse / Banque dans la feuille unique"` (colonnes « Article », « Libellé d'origine (demandeur) », « Dont Caisse », « Dont Banque »). Le
script revient à 60 contrôles.

**4. Désactiver / Réactiver par la Finance.** `toggleCategorieActiveAction` / `toggleObjetActiveAction` passent de `isAdmin` à `peutGererCategories` (Admin **ou** `treso.gerer_categories` — la même garde que la création et
la suppression ; aucune permission nouvelle). `CategoriesList` gagne la prop `canToggleActive` (défaut = `isAdmin`, donc `/admin/categories` ne change pas ; l'onglet « Catégories » de `/treso/finance/budgets` la passe
à `admin || gerer_categories`). Boutons « Désactiver » / « Réactiver » sur **chaque catégorie et chaque objet**. Le message de refus de suppression (« Désactivez-la plutôt ») mène donc désormais à un bouton.
- **Trace** (qui, quand) : `HistoriqueEntry` `ACTIVATE` / `DEACTIVATE` (entité `Categorie` ou `Objet`, auteur, date) — déjà écrite par les actions — et, à l'écran, « Désactivée le 20/10/2026 09:14 par X »
  (`chargerDesactivations`, dernière entrée de l'historique ; disparaît à la réactivation).
- **Effets** : une catégorie / un objet désactivé n'est plus proposé pour catégoriser un NOUVEL article (filtre `isActive` des choix de catégorisation, inchangé) mais reste affiché sur les demandes existantes, dans
  l'historique et le reporting ; **le filtre du reporting** liste désormais aussi les désactivés, signalés « (désactivée) » (avant : absents du filtre alors que leurs demandes étaient dans les résultats) ; **son budget en
  vigueur reste visible** (page Catégories, tableau des budgets avec « (désactivée) », et barres du dashboard Finance : `getTopCategoriesBudget` ne filtre plus sur `isActive`). Aucune demande n'est modifiée.
- Admin : `/admin/categories` inchangée (mêmes droits, mêmes boutons, libellé « Activer » devenu « Réactiver »). Sans `treso.gerer_categories` (DG, Assistant Finance, Collaborateur) : refus serveur « Action non autorisée. ».

**Points ouverts / décisions** : (1) la couverture est celle du **montant de l'article** (ou de la validation de la dépense directe) : elle ne couvre que les catégories au seuil rouge au moment de la validation ; un
article validé SANS atteindre le rouge n'a rien de couvert, et si le budget se dégrade ensuite (autres règlements) son règlement reste soumis au contrôle ordinaire ; (2) le **budget de caisse** (global) n'est
toujours pas lié au règlement : la confirmation couvre les catégories, le contrôle de solde de caisse suffisant de `confirmerReglementAction` est inchangé ; (3) la couverture se consomme par les règlements **confirmés** de
l'article ; l'annulation d'un règlement la restitue (le « déjà réglé » est recalculé à chaque confirmation) ; (4) plusieurs confirmations utilisées sur la même demande s'additionnent par article / catégorie ; (5) les
anciennes confirmations (avant la migration) ne couvrent rien — voir plus haut ; (6) deux confirmations de règlements simultanées d'un même article peuvent chacune voir la même couverture disponible (le contrôle de
budget existant n'est pas non plus verrouillé) ; (7) le cas « confirmation qui ne couvre qu'une partie du règlement » (dépense directe validée en plusieurs étapes) est couvert par vitest et un scénario SQL de l'e2e, non
par le parcours complet à l'écran.

**Vérifié** : vitest (988 réussis, dont 10 nouveaux dans `budgetsCouverture.test.ts` : couverture par article / catégorie, seuil rouge seul, cumul, relecture JSON, règlement dans la limite, partiel puis solde,
au-delà du confirmé, au centime), tsc, eslint, `next build` ; migration appliquée, `migrate diff` vide ; e2e `lot-j-bis.mjs` 61/61 (validation avec confirmation du DG par l'écran réel, règlement de 120 000 confirmé malgré
un budget de 100 000, trace avec le DG / le motif / le montant couvert, autre article refusé, dépense directe couverte à 70 000 puis règlement suivant refusé, article sans confirmation refusé, parcours, historique,
reporting page et Excel, rien chez le demandeur, caisse intacte ; mention « Dernier paramétrage rejeté » chez la Finance et le DG ; désactivation / réactivation de catégorie et d'objet par la Finance, tracées,
absentes des choix, visibles dans l'historique, le reporting et le tableau des budgets, refus sans permission, Admin inchangé) ; `lot-g.mjs` rétabli à 60 contrôles ; régressions : `lot-j` 85/85, `lot-j-ter` 117/117 (trois attentes mises à jour : désactivation désormais offerte à la Finance, libellé « Dernier paramétrage refusé »),
`lot-i` 56/56, `lot-c` (aucun KO), `lot-f` 60/60, `lot-g-bis` 35/35, `lot-g-ter` 31/31, `lot-h` 46/46, `regularisation-par-article` 38/38, `reglement-par-article` 55/55, `articles-decision-finance` 65/65,
`soumission-dg-article` 37/37, `articles-beneficiaire-pieces` 34/34. **Piège d'environnement** : au-delà de ~6 scripts sur le même serveur, la limite de connexions fait expirer l'ouverture de session
du script suivant — redémarrer le serveur entre les scripts.

#### Lot K — réorientation de l'étape Service et reprise (retour à l'étape précédente) (2026-10-26)

Aucune écriture de caisse créée ni modifiée (une réorientation ou une reprise n'en génère jamais) ; `PERMISSIONS_DECISION_NON_DELEGABLES` intacte ; garde 8 jamais contournée ; « DG définitif » et mécanisme de dépassement
(lot J bis) non élargis. Migration `20261026090000_circuit_reorientation_reprise` (écrite à la main, idempotente, rejouée sans effet, `migrate diff` vide) : `Demande.responsableEtapeServiceId` (facultatif, clé `SET NULL`, indexé)
et la permission `treso.reorienter_demande` (donnée aux rôles qui portent `treso.decider_finance`, seed compris : Finance). Moteur pur : `circuitReorientation.ts` et `circuitReprise.ts` (branchés dans `transition` par les
actions `REORIENTER` / `REPRENDRE` : les boutons grisés lisent donc la même phrase que le serveur). Couche base : `circuitReorientationDb.ts`, `circuitRepriseDb.ts`, `circuitEvenementsDb.ts` (lecture de l'historique pour le parcours et
le reporting). Actions : `reorienterDemandeAction`, `reprendreEtapeAction` (`treso/circuit/actions.ts`).

**Constat préalable (la spec du lot supposait du code existant)** : `repriseArticles.ts` / `repriseReglements.ts` sont des scripts de rattrapage de DONNÉES (lots B et D, lancés à la main) et `cheminRetour.ts` valide la redirection après
connexion — aucun ne fait revenir une demande à l'étape précédente. Il n'existait AUCUNE fonction de retour en arrière dans le circuit (« aucune dévalidation », voir plus haut) : `circuitReprise.ts` est le premier et le seul mécanisme de
reprise, ajouté au moteur existant (`transition`) plutôt qu'à côté.

**Partie 1 — réorientation vers un autre responsable disponible**
- **Qui** : le demandeur (sans permission) ou la Finance (`treso.reorienter_demande`, permission dédiée, délégable comme les autres permissions ordinaires). **Quand** : seulement tant que la demande attend le responsable de service (étape
  Service) ; jamais après sa décision. **Motif obligatoire**, 10 caractères (« Pourquoi réorienter ? »), revérifié côté serveur.
- **Décideur effectif de l'étape** (`responsableServiceEffectif`, une seule définition) = `Demande.responsableEtapeServiceId` s'il existe, sinon le responsable ACTUEL du service du demandeur (règle d'origine, inchangée pour toute demande non
  réorientée). Lu par : la file `demandesServiceAValiderWhere`, `chargerActeur` (avec `demandeId`) et `appliquerTransitionCircuit` (revérifié sous le verrou de la demande), la garde de `/treso/service/[id]` (**404 pour l'ancien responsable**),
  la route des pièces jointes (403 pour l'ancien), les notifications et les rappels (`chargerContexte`). Le **service du demandeur ne change jamais**. La surcharge est remise à `NULL` à la resoumission après correction (nouveau tour).
  `changerResponsableService` (Admin) ne touche plus les demandes réorientées (pas de ligne d'historique « suit le nouveau responsable » pour elles).
- **Cibles éligibles** (`responsablesEligibles` / `refusCibleReorientation`, revérifiées par le serveur, jamais la liste affichée seule) : comptes responsables d'au moins un service, **actifs**, différents du décideur actuel, **pas en
  absence autorisée aujourd'hui**, et **garde 8** (ni le demandeur ni le bénéficiaire de la demande ou de l'un de ses articles). **Absence** : la seule connaissance d'absence du portail est `PlageAbsenceAutorisee` (congé ou permission couvrant
  toute la journée, règle `utilisateursCouvertsParAbsence` du Pointage) ; un responsable absent SANS plage déclarée n'est pas exclu (point ouvert).
- **Effets** (une seule transaction) : décideur remplacé ; chronomètre de la demande remis à zéro (`etapeCircuitDepuis`) et `dernierRappelAt` effacé (le rappel de 48 h repart du NOUVEAU responsable) ; historique `reorientation_service`
  (qui, de qui vers qui, « à la demande du demandeur » / « par la Finance », motif, **délai écoulé chez l'ancien décideur**), visible du demandeur ; plusieurs réorientations possibles, chacune tracée (l'ancien décideur redevient proposable).
  Notifications : nouveau responsable (à valider, motif), ancien (demande retirée), demandeur quand ce n'est pas lui qui réoriente — jamais l'auteur.
- **Écrans** : `ReorienterDemande` (liste « Nom — Service » + « Pourquoi réorienter ? ») sur la page du demandeur et sur celle de la Finance, **seulement à l'étape Service** ; aucun reste de budget n'y figure (règle du lot J).
- **Traces** : parcours de l'article (`ParcoursArticle.circuit`, bloc « Réorientations et reprises ») et reporting (colonne « Réorientations et reprises » du tableau unique, page et Excel, lignes DEMANDE et ARTICLE) — relus de
  l'historique, aucune nouvelle table.

**Partie 2 — reprise (retour à l'étape précédente), motif obligatoire (10 caractères)**
Enchaînement réel vérifié dans le code : Service (demande entière) → Finance (article par article) → DG (articles soumis par la Finance), puis exécution. Trois reprises, rien d'autre (`evaluerReprise`) :
| Reprise | Cible | Conditions | Qui |
|---|---|---|---|
| Finance → Service | la demande entière | étape Finance, parcours avec étape Service, **aucun article décidé, soumis au DG ni rejeté** | `treso.decider_finance` (étape en cours) ou `treso.decider_dg` (étape suivante, moteur seulement) |
| DG → Finance | un article soumis au DG, sans décision du DG | demande qui n'est pas à décision DG d'office (cas b) | le DG qui renvoie, ou la Finance qui le retire |
| Validation → à décider | un article validé par la Finance **seule** | `decisionDG` nulle, jamais soumis au DG, **aucun règlement non annulé (brouillon et règlement partiel compris)**, demande ni clôturée ni rejetée ni abandonnée | Finance ou DG |
**Interdits** (phrase du serveur, bouton grisé avec elle) : article rejeté (définitif), article validé par le DG (définitif, y compris cas b), article avec un règlement (même brouillon), demande `CLOTUREE` / `REJETEE` / `ABANDONNEE` ou en
correction, dépense directe (aucune étape précédente), propre demande ou **propre article** (garde 8), compte sans permission de décision (Assistant Finance, Collaborateur). Le nombre de règlements inconnu refuse la reprise (jamais de devinette).
- **Effets** (`reprendreEtape`, transaction annulée en entier sur refus, verrou de la demande) : l'article repasse « à décider » (validation reprise : décision, décideur Finance et **photo du budget** effacés — l'historique garde tout ; retrait de
  l'étape DG : soumission annulée) ; montant validé recalculé, étape déduite des articles, statut par `calculerStatutDemande` (seul point d'écriture) ; chronomètre remis à zéro et rappel recalibré ; historique `reprise_etape` (qui, étape
  avant → après, motif ; rattaché à l'article pour une reprise d'article, à la demande sinon) ; notifications avec le motif : responsable du service (Finance → Service), Finance (DG → Finance, validation reprise), DG quand la Finance retire un
  article de son étape, et le demandeur (information). Un règlement créé entre-temps annule la reprise (contrôle après écriture, dans la transaction).
- **Budgets** : l'engagé se recalcule des articles validés → **aucun engagement fantôme** après une reprise. **Dépassement confirmé par le DG (lot J bis) puis article repris — décision : la confirmation devient CADUQUE pour cet article.** Sa part est
  retirée de `BudgetDepassement.couverture` (`rendreCaduqueCouvertureArticle`, historique `confirmation_depassement_caduque`, interne) ; la confirmation reste « utilisée » (usage unique) mais ne couvre plus rien pour lui ; les autres articles de la même
  confirmation gardent la leur ; **revalider l'article exige une NOUVELLE confirmation du DG** si le dépassement subsiste (vérifié : alerte ROUGE de nouveau, appel direct refusé). Raison : la confirmation portait sur UNE validation précise ; la garder
  vivante laisserait contourner le seuil rouge à la revalidation, éventuellement avec un autre montant.
- **Écrans** : `RepriseEtapeSection` sur la page Finance (demande entière, articles soumis au DG, articles validés — bouton grisé avec la phrase du serveur quand c'est interdit) et sur la page du DG (« Renvoyer à la Finance »).
- Les décideurs reçoivent la reprise sans nouvelle permission : `treso.decider_finance` / `treso.decider_dg` (non délégables) suffisent.

**Points ouverts / décisions à confirmer** : (1) un responsable absent sans `PlageAbsenceAutorisee` reste proposable ; (2) la reprise « Finance → Service » par le DG n'est accessible que par le moteur (le DG n'a pas de page pour un dossier à l'étape
Finance) ; (3) une reprise ne remet pas en cause `validationCompleteParDG` / `dgApprobateurId` éventuellement acquis par une approbation séparée de clôture (elle reste valable : la clôture exige de toute façon que tous les articles soient traités) ;
(4) un article validé par la Finance mais encore « à confirmer » par le DG n'existe pas (le DG valide d'abord) ; (5) le compte « deux personnes » (`decideurFinanceId` de la demande) n'est pas effacé par la reprise d'un article (l'historique le garde) ;
(6) l'ancien responsable qui suivait une demande réorientée tombe sur « introuvable » (404) plutôt que sur une page en lecture seule ; (7) les pièces jointes d'une demande réorientée ne sont plus lisibles par l'ancien responsable.

**Vérifié** : vitest (1034 réussis : `circuitReorientation.test.ts` 16, `circuitReprise.test.ts` 30 — éligibilité des cibles, garde 8, interdits de reprise, motif obligatoire, caducité de la
couverture ; `circuitDemande.test.ts` adapté : le demandeur peut réorienter à l'étape Service ; `reportingArbre.test.ts` adapté : nouvelle colonne longue), tsc (backend et frontend), eslint, `next build` ; migration depuis une base vide (deploy + seed),
`migrate diff` vide, rejeu sans effet, et sur une base « déjà seedée » (permission rattrapée pour la Finance) ; e2e `lot-k.mjs` 101/101 (réorientation par le demandeur et par la Finance, liste filtrée — actuel, inactif, absent —, motif court refusé
au serveur, garde 8 sur le nouveau responsable, ancien responsable : lien 404, file vide, valider/rejeter refusés, pièce jointe 403, notifications, délai tracé, rappel recalibré sur le nouveau, réorientations multiples, refus après l'étape Service ;
reprise Finance → Service puis re-validation du responsable, DG → Finance dans les deux sens, refus sur article validé par le DG / rejeté / réglé en brouillon puis confirmé / demande clôturée / bénéficiaire / Assistant, reprise d'un article validé avec
dépassement confirmé, confirmation caduque, revalidation refusée sans nouvelle confirmation, parcours, reporting page et Excel, journal de caisse strictement identique).

#### Lot L — signature manuscrite (dessinée à la souris ou au doigt) sur les actions sensibles (2026-10-27)

Décision du DG : les actions sensibles portent la signature de leur auteur. **Traçabilité interne, PAS une signature électronique qualifiée** — l'interface le dit (profil, fenêtre de création, reçus imprimés : « sans valeur de signature électronique qualifiée ») et ne doit jamais prétendre le contraire.
Aucune écriture de caisse créée ni modifiée, `PERMISSIONS_DECISION_NON_DELEGABLES` et garde 8 intactes, **aucune permission nouvelle**. Migration additive à la main `20261027090000_signatures_manuscrites`
(2 tables + le repère de mise en service ; `migrate diff` vide ; les tables ne se rejouent pas, comme toute migration de création, le repère `ON CONFLICT DO NOTHING` si).

**Ce que prouve la signature (décision structurante)** : on la dessine **une seule fois** dans le profil. Chaque action sensible n'est ensuite qu'un clic : le serveur applique la signature enregistrée du compte connecté. Elle prouve donc que
l'action vient du **compte connecté** (mot de passe / session), avec la signature qu'il a enrôlée à une date connue, depuis telle adresse IP — **pas** que la personne a redessiné sa signature à ce moment-là. Pas de fenêtre de dessin par action.

**Modèle** (`SignatureUtilisateur`, `ActionSignee`, relations vers `User` ; stockage en base, `Bytes`, jamais d'URL publique) :
- `SignatureUtilisateur` : une ligne par **version** (`@@unique([userId, version])`), PNG reconstruit, largeur, hauteur, empreinte SHA-256. Une nouvelle signature ajoute une version ; **une version n'est jamais modifiée ni supprimée** (la version courante = la plus élevée).
- `ActionSignee` (ajout seul) : signataire (= le compte connecté), **version utilisée**, `auNomDeId` (titulaire si délégation), code d'action, demande / article / entité visés, adresse IP (`getTrustedClientIp`), date. Aucune clé vers la demande (comme `HistoriqueEntry`).
- Repère `MarqueurUnique` `signatures.mise_en_service` (posé par la migration) : tout ce qui le précède est « **Antérieur à la signature** » (jamais signalé comme anormal, jamais modifié).

**Image validée côté serveur, jamais crue du navigateur** (`backend/src/signature.ts`, pur, 16 tests ; constantes client-safe dans `signatureConstantes.ts`) : data URL `image/png` seulement, taille contrôlée **avant** décodage (100 Ko), PNG réellement décodé
(CRC, IHDR, 8 bits gris / gris+alpha / RVB / RVBA, sans entrelacement, dimensions 200×60 à 1200×600, flux zlib borné, défiltrage), **tracé vide ou quasi vide refusé** (150 pixels encrés, étendue 40×10), puis **PNG reconstruit** (IHDR + IDAT + IEND : métadonnées retirées).

**Enrôlement** : section « Ma signature » de `/profil` (`SignatureProfil`, `SignaturePad`) : cadre 600×200, **Pointer Events + `touch-action: none`** (le doigt dessine sans faire défiler la page), « Effacer » / « Enregistrer », aperçu de la signature actuelle, redessin = nouvelle version, anciennes versions listées.
`enregistrerSignatureAction` (`profil/signatureActions.ts`, historique `enregistrement_signature`). Même cadre dans une **fenêtre de création** (`FournisseurSignature` dans `(dashboard)/layout.tsx`, contexte `contexteBase.ts`) et un **bandeau « Créer ma signature »** pour les comptes qui signent
(`PERMISSIONS_SIGNATAIRES` ou responsable de service) tant qu'ils n'en ont pas.
**Service des images** : `GET /api/signatures/[id]` — session obligatoire ; propriétaire, **ou** lecteur Finance / DG / reporting (seulement pour une signature réellement utilisée), **ou** demandeur / bénéficiaire / responsable de service d'une demande dont une action a été signée avec elle ; sinon 403 (401 sans session). Cache privé, `nosniff`.

**Garde serveur — `avecSignature`** (`frontend/src/lib/signature.ts`, enveloppe de chaque action signée) : (1) le compte connecté **doit** avoir une signature enrôlée, sinon l'action est **refusée** (message `MESSAGE_SIGNATURE_REQUISE`) **même si l'appel contourne l'interface** (testé par appel direct) ;
(2) l'action s'exécute avec ses propres contrôles inchangés (permission, statut, garde 8…) ; (3) en cas de **succès seulement**, `ActionSignee` est enregistrée (version courante, IP, date, cible résolue par `resoudreCible`). Chaque action `xxxAction` devient une enveloppe de `xxxInterne` (même corps, rien d'autre ne change).
Un échec de l'enregistrement après une action réussie est journalisé (`console.error`) sans annuler l'action (**limite assumée**, voir plus bas). Le contrôle de signature passe AVANT la permission : un compte non autorisé ET sans signature reçoit le message de signature (sans conséquence).

**Actions signées** (code → ce qui est signé ; liste source : `ACTIONS_SIGNEES`) :
| Domaine | Actions |
|---|---|
| Étape Service | `validerEtapeServiceAction`, `rejeterEtapeServiceAction` |
| Finance | `validerLignesAction` (décision sur les articles), `validerTotalement / Partiellement / ComplementaireAction` et `rejeterReliquatAction` / `rejeterDemandeAction` (dépense directe, anciennes demandes) |
| DG | `deciderLigneDGAction`, `validerEtapeDGAction`, `rejeterEtapeDGAction`, `rejeterDemandeEtapeDGAction`, `approuver / rejeter / annulerValidationCompleteAction` |
| Circuit | `soumettreAuDGAction`, `soumettreLignesAuDGAction`, `resoumettreAuDGAction`, `resoumettreValidationCompleteDGAction`, `reorienterDemandeAction`, `reprendreEtapeAction` (lot K) |
| Budgets | `confirmerDepassementBudgetAction` (DG), soumission et décision des seuils de caisse et des budgets de catégorie (`soumettreSeuilsCaisseAction`, `soumettreBudgetsCategoriesAction`, `deciderSeuilsCaisseAction`, `deciderBudgetsCategoriesAction`) |
| Argent | `confirmerReglementAction`, `annulerReglementAction` (Caisse comme Banque), `receptionnerRetourAction`, `declarerRetourAssistantAction`, `validerRemboursementRetourAction` / `rejeter…`, `validerRetourExceptionnelAction` / `rejeter…`, `creerRetourExterneAction`, `alimenterCaisseAction`, `definirSoldeOuvertureAction` / `corrigerSoldeOuvertureAction` |
| Clôture | `cloturerDemandeAction` (totale, partielle ET **forcée**) |
| Dépense directe | `creerDepenseDirecteAction` |
**Non signées, volontairement** : consultations, notifications, tâches automatiques (cron, planificateur), catégorisation, libellés / descriptions / motifs, création et correction d'une demande par le demandeur, abandon, **déclaration d'un retour de caisse par le collaborateur**
(`creerRetourCaisseAction` : sans effet sur la caisse, « déclarer ≠ réceptionner » — c'est la réception qui est signée), brouillons de règlement, saisie d'un retour exceptionnel. Une action qui en appelle une autre (`rejeterEtapeServiceAction` → `rejeterDemandeAction`) laisse DEUX enregistrements de signature pour un seul clic (inoffensif).

**Délégation** : un délégué signe avec **sa propre signature** ; `titulaireDelegation` repère le titulaire quand la permission de l'action ne lui vient **que** d'une délégation active (donneur actif le plus ancien) : « signé par [délégué], au nom de [titulaire] » partout.
Les permissions de décision restent non délégables (inchangé).

**Affichages** (une seule vue de la mention : `MentionSignature` = miniature agrandie au survol / image entière au clic + libellé ; `libelleSignature`) :
- **Historique de la demande** (`DemandeHistorique`) : chaque entrée d'une action signée (`ACTIONS_HISTORIQUE_SIGNEES`) montre sa signature, rapprochée par (compte, fenêtre de 60 s) — `rapprocherSignatures` ; « Antérieur à la signature » avant le repère. Même version que celle utilisée à ce moment-là, même après un nouvel enrôlement.
- **Parcours de l'article** : bloc « Signatures » (ce qui a été signé, quand, par qui) et « Signature de la décision : Antérieur à la signature ».
- **Reporting** (page et Excel, **sans nouvelle table**) : colonnes « Signé par », « Signé le », « Au nom de », « Signature » du tableau unique, sur les lignes dont l'action est signée (décision de l'article, règlement, retour réceptionné, remboursement, retour externe, retour exceptionnel, clôture ; la demande à défaut la validation de service),
  `appliquerSignature` (même compte que la colonne « Auteur », dans la minute). Page : miniature + survol ; Excel : image par version **intégrée une seule fois** puis réutilisée. **Limite : `SIGNATURES_IMAGES_MAX_LIGNES = 2000` lignes signées** (`frontend/src/lib/reportingArbreExcel.ts`) —
  au-delà, plus d'image (fichier trop lourd), les colonnes de texte restent complètes et une note le dit sous le tableau. Droit de lecture = celui du reporting (`treso.voir_reporting`), l'export est refusé aux autres.
- **Reçu de règlement et reçu de retour** (PDF) : bloc « Validations et signatures » (`SignaturesSection`, `chargerSignaturesDocument`) : une ligne par étape validée **dans l'ordre du circuit** (Service, Finance, DG, puis le régleur / la personne qui a réceptionné CE règlement / CE retour) avec nom, **fonction (nom du rôle)**, date et signature ; avant le repère : « Antérieur à la signature ».
  Il n'existe pas de « PDF de la demande » ; le **bon de caisse reste minimal** (document remis en main propre, inchangé).
- `supprimerUtilisateurAction` compte les signatures, les actions signées et celles faites « au nom de » le compte.

**Bouton « signe »** (`Button`, désormais un Client Component) : les boutons des actions signées portent la prop `signe` — plume, infobulle « Signer et valider : cette action sera signée avec votre signature enregistrée… » (`RAPPEL_SIGNATURE_PAR_DEFAUT`, `signeRappel` pour la préciser), `data-signe="true"`.
Sans signature enrôlée, le clic **n'exécute pas** l'action : il ouvre la fenêtre de création, puis l'action reprend toute seule (clic rejoué). **Écart assumé par rapport à la demande** : le libellé du bouton garde son verbe (« Valider », « Confirmer… ») — le renommer en « Signer et valider » aurait cassé les sélecteurs des 936 contrôles e2e existants de la Trésorerie sans rien apporter de plus ;
la plume, l'infobulle et l'attribut disent la même chose.

**Tests** : vitest `signature.test.ts` (16 : image valide dans les 4 types de pixels, métadonnées retirées, vide / point / trait court / non-PNG / dimensions / poids / entrelacé / 16 bits / CRC refusés, data URL, refus sans signature, version conservée, « Antérieur à la signature », « au nom de ») et 6 tests de `reportingArbre.test.ts` (signature d'une ligne,
délégation, antérieur, aucune, autre compte / hors fenêtre, colonnes). **e2e** : `e2e/signatures-auto.mjs` enrôle une signature de test pour tous les comptes de la base jetable et crée un déclencheur PostgreSQL qui le fait pour les comptes créés ensuite — **importé et appelé par les 16 scripts Trésorerie** (sinon toutes leurs actions signées seraient refusées) ;
`soumission-dg-article.mjs` supprime aussi ces lignes avant de supprimer son compte. **`e2e/lot-l.mjs`** (76 contrôles) : enrôlement (souris, tactile sans défilement, Effacer / Enregistrer, versions), revalidation serveur (vide, JPEG, faux PNG, > 100 Ko, dimensions, non-image), refus sans signature par appel direct (décision, règlement), création à l'écran puis reprise de l'action,
trace (signataire, version, IP, date), version conservée après un nouvel enrôlement, délégation (« au nom de »), droits de lecture de l'image, reçu PDF (ordre du circuit, « Antérieur… »), reporting page + Excel (images dédupliquées), aucune écriture de caisse.
Le plafond de 2000 images a été vérifié à part (classeur de 10, 2000 et 2001 lignes signées : images dédupliquées jusqu'à 2000, aucune et note au-delà, colonnes de texte conservées).

**Points ouverts / limites** : (1) et (2) ⚠️ **RÉSOLUS par le lot L bis (ci-dessous)** : la signature s'écrit dans la même transaction que l'action et se lie à ses événements par identifiant ; (3) les lignes du reporting hors liste (dépense, mouvement banque) et le bon de caisse n'ont pas de signature ; (4) un compte sans signature ne peut ni valider, ni régler, ni clôturer : le déploiement doit être précédé de l'enrôlement des signataires (bandeau) ;
(5) la fenêtre flottante « Alertes en temps réel » peut recouvrir le cadre de signature du profil (elle se ferme) ; (6) aucune expiration ni révocation d'une signature (une nouvelle version suffit) ; (7) l'image est stockée en base (pas dans `uploads/`) : sauvegardée avec elle.

#### Lot L bis — signature liée à l'action par identifiant, dans la même transaction (2026-10-28)

Corrige les deux faiblesses du lot L. **Traçabilité interne, PAS une signature électronique qualifiée** (inchangé). Aucune écriture de caisse créée ni modifiée, `PERMISSIONS_DECISION_NON_DELEGABLES` et garde 8 intactes, **aucune permission nouvelle**.
Migration à la main `20261028090000_signature_lien_identifiant` (colonne facultative + index + FK, puis reprise des données du lot L ; `migrate diff` vide ; rejouée sans effet).

**1. Action et signature dans UNE transaction PostgreSQL (tout ou rien).** Le contrôle « signature enrôlée » reste fait AVANT d'ouvrir la transaction et reste refusé côté serveur si absent (`avecSignature`, `frontend/src/lib/signature.ts`).
Les 41 actions signées n'ont pas été réécrites : la **transaction est dite « ambiante »** (`backend/src/signatureTransaction.ts`) — un `AsyncLocalStorage` porte la transaction de l'action signée et le client `prisma` exporté par `backend/src/prisma.ts` est un
`Proxy` qui, tant que ce contexte est actif, redirige TOUTES ses requêtes (modèles, `$executeRaw`…) vers cette transaction. Hors action signée, c'est exactement le client Prisma d'avant.
- Ordre (`executerEnTransactionSignee`) : cible lue → **ligne `ActionSignee` écrite en premier** (si elle échoue, l'action n'a pas lieu) → l'action → un résultat qui n'est pas un succès **annule tout** (aucune écriture partielle, résultat rendu tel quel : mêmes messages d'erreur) →
  complément de la ligne (cible connue seulement après, entité créée) → validation. Si l'action échoue ou lève après l'écriture de la signature, la signature est annulée avec elle (pas de signature orpheline). Délai de la transaction : 120 s.
- **`prisma.$transaction(fn)` dans une action signée devient un point de reprise (`SAVEPOINT`/`RELEASE`/`ROLLBACK TO`)** : un échec rattrapé par l'action (ex. la boucle de réessai sur doublon de `creerDepenseDirecteAction`) n'abîme pas le reste de la transaction PostgreSQL. La forme tableau est exécutée dans l'ordre. **Les sections à point de reprise sont SÉRIALISÉES** (file par transaction, réentrante pour l'emboîtement) : plusieurs `notify` lancés en parallèle ouvraient des points entrelacés sur la même connexion et un `ROLLBACK TO` détruisait le point voisin (« savepoint does not exist », transaction empoisonnée) — bug trouvé par la régression `lot-j` / `lot-j-ter` / `lot-j-bis` / `lot-k` (blocage ROUGE non appliqué), corrigé et couvert par un test unitaire. Limite : une requête ordinaire lancée en parallèle PENDANT une section partage son sort si la section est annulée.
- **Une action signée qui en appelle une autre** (ex. `rejeterEtapeServiceAction` → `rejeterDemandeAction`) : un clic = UNE signature (l'appel imbriqué exécute simplement l'action). Les anciens doubles enregistrements du lot L n'existent donc plus pour les nouvelles données.
- **Effets vers l'extérieur différés APRÈS la validation** (`differerApresCommit`) : notifications push/e-mail/temps réel (`notify`, `publishDataChanged`). Une action annulée n'envoie rien ; la création en base de la notification, elle, est dans la transaction (isolée par un point de reprise : un échec d'insertion ne fait pas échouer l'action).
- **Limites assumées** : `revalidatePath` s'exécute avant la validation (sans conséquence : il invalide seulement un cache) ; les actions qui laissaient des écritures partielles sur erreur les annulent désormais entièrement ; une action très longue est bornée par le délai de 120 s.

**2. Lien par identifiant (plus aucune fenêtre de temps).** `HistoriqueEntry.actionSigneeId` (FK `SET NULL`, indexée) : le client de transaction enveloppé ajoute l'identifiant de l'action signée à TOUTE ligne d'historique créée pendant l'action. Pour les événements qui sont une entité créée par l'action
(retour déclaré par l'Assistant, retour externe), `ActionSignee.entiteId` reçoit l'identifiant de l'entité CRÉÉE (`creation` dans `avecSignature`, modèles suivis `MODELES_SUIVIS`).
La fenêtre de 60 s (`rapprocherSignatures`, `FENETRE_RAPPROCHEMENT_MS`) est **supprimée** ; `lierSignatures` (`signature.ts`) donne, pour une ligne d'historique : signée (lien), « Antérieur à la signature » (avant la mise en service) ou **« Signature non rattachée »**
(`LIBELLE_NON_RATTACHEE_SIGNATURE`, ligne signable postérieure à la mise en service sans lien — jamais devinée). Lecteurs : historique de la demande, parcours de l'article, reporting (page et Excel : par lien d'historique ou par `entiteId` selon l'événement, `LienHistoriqueArbreSource`,
`lireLiensHistoriqueSignes`), reçus PDF (déjà par identifiant d'entité). Deux actions du même compte à moins d'une minute avec deux versions de signature gardent chacune la leur (testé unitairement et en e2e).

**3. Reprise des données du lot L (UNE DERNIÈRE FOIS).** La migration rattache chaque ligne d'historique d'une action signable, postérieure à la mise en service et sans lien, à l'action signée du MÊME compte dans la minute (même demande quand les deux la connaissent) :
aucune candidate → reste sans lien ; candidates équivalentes (même version de signature, même titulaire : anciens doubles enregistrements) → la plus proche ; candidates DIFFÉRENTES → **ambiguë, jamais devinée** (« Signature non rattachée »). Elle rattache aussi les anciennes actions `declaration_retour_assistant`
(entité visée : le règlement → le retour créé par l'Assistant, s'il est unique) et `retour_externe` (le retour externe créé par le même compte, s'il est unique). Les lignes antérieures à la mise en service restent « Antérieur à la signature ». Aucun journal de caisse n'est touché.
**Script `backend/prisma/rattacher-signatures.ts`** (même règle en TypeScript pur, `backend/src/signatureReprise.ts` ; `.env` chargé avant les autres imports ; LANCÉ À LA MAIN, jamais par une migration) : simulation par défaut (par action : rattachables / ambiguës / sans candidate, déjà liées, antérieures), `--appliquer` écrit
`actionSigneeId` des seules lignes rattachables (`updateMany … WHERE actionSigneeId IS NULL`), idempotent. `npx tsx prisma/rattacher-signatures.ts` puis `... --appliquer`. **Les règles SQL et TypeScript sont dupliquées** : toute modification doit toucher les deux (un test de recoupement a été fait, voir plus bas).

**Tests** : vitest `signatureTransaction.test.ts` (13 : atomicité avec un client transactionnel simulé — l'échec de l'enregistrement de la signature empêche l'action, l'échec de la complétion annule tout, un résultat sans succès n'écrit rien, une exception annule, deux actions deux versions, appel imbriqué, points de reprise, entité créée, effets différés
après validation et jamais en cas d'annulation), `signature.test.ts` (`lierSignatures`, dont deux actions du même compte à moins de 60 s avec deux versions), `signatureReprise.test.ts` (11 : rattachable, ambiguë avec deux versions, titulaire différent, candidates équivalentes, autre compte, 60 s, autre demande, antérieure, déjà liée),
`reportingArbre.test.ts` (signature par identifiant). e2e `lot-l.mjs` : parties 7 (échec simulé par déclencheur PostgreSQL : de la signature → pas d'action ; de l'action → pas de signature orpheline ; l'incident levé, la même décision réussit avec son lien) et 8 (deux versions à moins d'une minute, chaque ligne liée à SA signature, historique, reporting, « Signature non rattachée »).

**Vérifié** : vitest 1085 réussis ; tsc backend et frontend, eslint, `next build`, `migrate diff` vide ; migration testée sur une base portant des signatures et actions du lot L (6 cas : rattachable, ambiguë à deux versions, candidates équivalentes, sans candidate, antérieure, retour de l'Assistant ; SQL et script TypeScript donnent le même résultat, rejeu sans effet) ; e2e `lot-l` 91 contrôles (dont parties 7 et 8) et non-régression complète sur 17 scripts, 0 KO : `soumission-dg-article` 37, `articles-decision-finance` 65, `articles-beneficiaire-pieces` 34, `reglement-par-article` 55, `regularisation-par-article` 38, `lot-c` 55, `lot-f` 60, `lot-g-bis` 35, `lot-g-ter` 31, `lot-g` 60, `lot-h` 46, `lot-i` 56, `lot-j` 85, `lot-j-ter` 117, `lot-j-bis` 61, `lot-k` 101.

**Points ouverts** : (1) les règles de reprise SQL et TypeScript sont dupliquées ; (2) les lignes d'historique du lot L jugées ambiguës restent « Signature non rattachée » définitivement (à traiter à la main si le DG l'exige) ; (3) `revalidatePath` avant validation ; (4) l'action `reouverture_exceptionnelle_retour` n'est pas dans la liste des actions d'historique signables (inchangé) ;
(5) toute NOUVELLE action d'historique produite par une action signée doit être ajoutée à `ACTIONS_HISTORIQUE_SIGNEES` pour que l'écran la compare à sa signature.

#### Lot M — motif obligatoire Finance ↔ DG, vocabulaire « Rejeter », saisie souple des montants (2026-10-29)

Aucune écriture de caisse créée ni modifiée, `PERMISSIONS_DECISION_NON_DELEGABLES` et garde 8 intactes, **aucune permission nouvelle**, signatures (lots L et L bis) et transaction unique conservées (le motif est écrit dans la MÊME transaction que l'action). Une migration
manuelle, additive et idempotente : `20261029090000_motifs_echanges_finance_dg` (7 colonnes facultatives, `migrate diff` vide, rejouée sans effet).

**1. Motif de 10 à 300 caractères dans les DEUX sens** (`backend/src/motifEchange.ts`, pur, réexporté par `backend/client` ; règle unique `refusMotifEchange`, jamais un second contrôle ; liste des échanges `ECHANGES_FINANCE_DG`). Vérifié **côté serveur** (un appel direct sans motif, vide,
de 9 ou de 301 caractères est refusé, même `undefined` : le moteur du circuit ne lève plus d'exception sur un motif absent), conservé avec l'action, affiché partout où l'action apparaît. Le champ est toujours visible à côté des boutons (`ChampMotifEchange`, compteur « 10 à 300 caractères (n saisis) ») ; les boutons restent grisés tant qu'il n'est pas valable.

| Échange | Avant | Maintenant (où le motif est conservé) |
|---|---|---|
| Finance → DG : soumettre un article / le resoumettre après rejet (`soumettreLignesAuDGAction`) | aucun motif | obligatoire, **un motif par article** (`LigneDemande.motifSoumissionDG`, `Demande.motifSoumissionDG`) |
| Finance → DG : soumettre / resoumettre la demande entière (`soumettreAuDGAction`, `resoumettreAuDGAction`) | aucun motif | obligatoire (`Demande.motifSoumissionDG`) |
| Finance → DG : resoumettre la validation complète | 10 caractères | 10 à 300 |
| Finance → DG : demande émise directement au DG (demande de la Finance, dépense directe pour soi) | aucun motif | `motifEnvoiDG` obligatoire à la création (seulement dans ce cas ; `Demande.motifSoumissionDG`, historique `circuit_initialise`) |
| Finance → DG : seuils de caisse / budgets de catégorie (seul ou en lot) | aucun motif | motif commun obligatoire (`BudgetParametrage.motifSoumission`) |
| Finance → DG : demande de confirmation d'un dépassement rouge | aucun motif | obligatoire (`BudgetDepassement.motifDemande`) |
| DG → Finance : valider / rejeter un article soumis (`deciderLigneDGAction`) | valider sans motif, rejeter ≥ 3 | **les deux** 10 à 300 (`LigneDemande.motifDecisionDG`, `motifRefusDG` au rejet, `Demande.motifDecisionDG`) |
| DG → Finance : valider / rejeter la demande soumise entière (`validerEtapeDGAction`, `rejeterEtapeDGAction`) | valider sans motif, rejeter ≥ 3 | 10 à 300 (`Demande.motifDecisionDG`) |
| DG → Finance : décider les articles d'une demande de la Finance (cas b), rejeter la demande entière, dépense directe décidée par le DG | rejet ≥ 3 | **un motif commun** pour la décision (`motifDG`) + un motif de 10 à 300 par article rejeté |
| DG → Finance : approuver / rejeter / annuler la validation complète | approuver sans motif, rejeter et annuler ≥ 3 | 10 à 300 (`Demande.motifDecisionDG`, historique) |
| DG → Finance : confirmer un dépassement de budget | 10 caractères | 10 à 300 |
| DG → Finance : valider / rejeter des seuils de caisse ou des budgets de catégorie (seul ou en lot) | valider sans motif, rejeter ≥ 3 | **les deux** 10 à 300 (`BudgetParametrage.motifDecision` ; `motifRefus` au rejet) |
| DG → Finance : renvoyer à la Finance (reprise) | 10 caractères | 10 à 300 |

- **Affichage** : historique de la demande (le détail porte le motif ; un échange antérieur au lot M affiche « motif : Non renseigné » à la lecture, `detailHistoriqueEchange` + `ACTIONS_HISTORIQUE_ECHANGE_DG`, rien n'est réécrit en base) ; carte de l'article (« Motif de la Finance : … » / « Motif du DG : … ») ; parcours de l'article
  (`echangeDG` : lignes dans les étapes Validé / Rejet) ; page Budgets (en attente, historiques de caisse et de catégories, dépassements) ; notifications (le DG reçoit « Motif de la Finance : … », la Finance « Motif du DG : … ») ; **reporting unique** : colonne « Décision DG » de la page et de l'Excel (« Validé par X le … — motif de la Finance : … — motif du DG : … »,
  pas de nouvelle colonne ni table) ; **PDF** (reçus de règlement et de retour) : l'étape « Validation du DG » imprime « Motif du DG : … », l'étape Finance « Motif de l'envoi au DG : … » (`SignatureDocument.motif`).
- **Signatures** : aucune nouvelle ligne d'historique n'est créée (le motif est ajouté au détail des lignes existantes) : `ACTIONS_HISTORIQUE_SIGNEES` et `ACTIONS_SIGNEES` inchangées.
- **Anciens échanges** : « Non renseigné », jamais marqués anormaux.

**2. Vocabulaire uniforme « Rejeter »** : une seule famille (« Rejeter », « Rejeté(e) », « Rejet ») pour une décision métier qui écarte une demande, un article, un budget, une justification, un retour… Libellés remplacés à l'écran : boutons « Refuser » (budgets, justification de pointage, article refusé par le DG → « Rejeter définitivement »), états « Refusée par le DG » → « Rejetée par le DG »
(`LIBELLE_ETAT_LIGNE_DG`, `etatArticles`), « Refusé par le DG » (`libelleStatutParametrage`, reporting), « Dernier paramétrage refusé » → « rejeté », justification de pointage (« Justification rejetée », « Motif du rejet »), titres et textes de notifications, e-mails, historique (`ACTION_LABELS`), « Ligne rejetée par le DG », messages d'erreur (« confirmation impossible » au lieu de « confirmation refusée »), « écarté(s) » (confirmation des encaissements).
**Valeurs internes inchangées** (aucune migration risquée) : `StatutParametrageBudget.REFUSE`, `DecisionLigneDG.REFUSEE`, `StatutJustificationPointage.REFUSEE`, `motifRefus`, `motifRefusDG`, codes d'historique (`refus_ligne_dg`, `budget_refuse`), noms de fonctions et attributs `data-…` : seuls les libellés affichés changent. À la lecture, les anciens textes d'historique enregistrés
(« Refusé par le DG », « ligne … refusée », « après refus ») sont affichés dans le nouveau vocabulaire (`vocabulaireRejet`) ; les notifications déjà envoyées gardent leur texte d'origine.
**Pas remplacé** (autre sens que le rejet métier) : « Accès refusé », permission refusée, droits (« Action non autorisée »), pointage hors périmètre / GPS refusé, réponse technique du service de notifications push, dimensions d'image refusées. **Garde-fou** : `backend/src/vocabulaireRejeter.test.ts` parcourt les textes visibles (chaînes, gabarits, texte JSX) du code source avec l'analyseur TypeScript
et échoue sur tout reste de « refus/refuser/refusé » hors liste blanche (raison notée pour chaque entrée) ; toute nouvelle exception doit y être ajoutée avec sa raison.

**3. Saisie souple des montants** (`backend/src/montant.ts`, pur, 67 tests ; `InputMontant`, `schemaMontant`, `lireMontant`). Acceptés : `1500000`, `1 500 000`, `1.500.000`, `1.500.000,50`, `1 500 000,50`, `1500000,5`. Règles : le **dernier séparateur est décimal** s'il est une virgule/un point suivi de 1 ou 2 chiffres ET que la devise admet des décimales ;
sinon ce sont des milliers (groupes de 3 chiffres exactement, le premier de 1 à 3). **FCFA/XOF/XAF/CFA** : aucune décimale, tout point ou espace est un séparateur de milliers, une virgule suivie de chiffres est refusée (« Les décimales ne sont pas admises pour cette devise (FCFA)… »). **Cas ambigus tranchés** : `1.500` = 1 500 (milliers) pour **toutes** les devises (un point suivi de
exactement 3 chiffres est toujours un groupe de milliers, `1.50` = 1,50 en devise décimale) ; `1,500` est **refusé** (virgule + 3 chiffres : ambigu) ; `1,500.50`, `1.500.50`, `1,500,50` refusés (séparateurs mélangés) ; `0.500` refusé (zéro suivi d'un groupe de milliers) ; lettres, signe négatif, exposant, séparateurs mal placés refusés ; 12 chiffres entiers au plus ; espaces insécables
et fines normalisés. **Écran** : mise en forme française pendant la frappe (espaces pour les milliers, virgule décimale), curseur conservé (rang de chiffre), collage depuis Excel accepté, `inputMode="decimal"`, écho « = 1 500 000 FCFA », message d'erreur sous le champ, envoi du formulaire bloqué tant que la saisie est invalide, saisie invalide jamais corrigée en silence.
Bug trouvé par le test de bout en bout : « 1 500 » + « 0 » donnait « 1 5000 » (groupes invalides laissés tels quels) : la frappe regroupe désormais les chiffres séparés par des espaces. **Le serveur ne fait jamais confiance au navigateur** : les champs postent le texte affiché, chaque action le réanalyse avec la devise de la demande (`lireMontant` accepte aussi un nombre, vérifié : fini, positif,
deux décimales au plus, entier en FCFA). Les écrans Finance sont en FCFA seulement ; le formulaire de demande et sa correction tiennent compte de la devise choisie. Montants stockés **inchangés** (`Decimal`). Intégrés : demande (prix unitaire), règlements, retours de caisse (montant retourné, montant proposé, dépenses, ajustement, remboursement), retours exceptionnel et externe,
validation partielle/complémentaire, solde d'ouverture et alimentation de caisse, dépense directe, budgets (montants et seuils en FCFA ; les pourcentages restent des nombres), versements des Encaissements (décimales admises). **Hors périmètre** : les imports de fichiers de production et de relevés (Encaissements) gardent leur lecture dédiée, inchangée.

**Tests** : vitest `motifEchange.test.ts` (règle 10–300, historique « Non renseigné », et pour chaque échange Finance → DG et DG → Finance : accepté avec un motif valable, refusé s'il est absent, vide, d'espaces, de 9 ou de 301 caractères — 9 échanges × 6 cas), `montant.test.ts` (67 : tous les exemples, ambiguïtés, refus, FCFA contre devise décimale, frappe, curseur),
`vocabulaireRejeter.test.ts` ; e2e `e2e/lot-m.mjs` (motifs écran + appel direct dans les deux sens, notifications, historique, reporting Excel, anciens échanges, validation complète, budgets, vocabulaire sur les pages, montants à l'écran et par le serveur) ; les scripts Trésorerie existants sont adaptés (motif à saisir, « Rejeter », `e2e/motifs.mjs`).


**Vérifié** : vitest 1215 réussis (69 fichiers), tsc backend et frontend, eslint, `next build`, `migrate diff` vide, migration rejouée sans effet ; e2e `lot-m.mjs` 89/89 et non-régression complète sur 18 scripts, 0 KO (`lot-l` 91, `lot-i` 56, `lot-h` 46, `lot-f` 60, `lot-g` 60, `lot-g-bis` 35, `lot-g-ter` 31, `reglement-par-article` 55, `regularisation-par-article` 38, `articles-decision-finance` 65, `articles-beneficiaire-pieces` 34, `soumission-dg-article` 38, `lot-c` 55, `lot-j` 87, `lot-j-ter` 118, `lot-j-bis` 61, `lot-k` 101).

**Points ouverts** : (1) en devise décimale, taper `1.5` au clavier donne `1,5` (un point suivi de 1 ou 2 chiffres est décimal) — pour des milliers avec des points, coller le nombre ou utiliser des espaces ; (2) les notifications et e-mails déjà envoyés gardent leur ancien texte ; (3) `statut = REFUSE` / `REFUSEE` restent les valeurs internes (rapports SQL externes) ;
(4) le rappel de réorientation (lot K) garde son motif de 10 caractères (non concerné) ; (5) les motifs d'un lot de décisions de budgets sont communs, avec un motif propre possible par élément par appel direct seulement ; (6) le bon de caisse (document minimal) n'imprime aucun motif.

#### Lot N + O — préparation de la mise en production : réinitialisation complète, vérification avant mise en service, rattrapage chaîné (2026-10-30)

Procédure pas à pas : **[docs/mise-en-production.md](docs/mise-en-production.md)** (10 étapes, sauvegarde, rattrapage, rôles, purge, solde d'ouverture, tâches, vérification, retour arrière, levée du verrou).
**Aucune migration** (la dernière reste `20261029090000_motifs_echanges_finance_dg`), aucune permission nouvelle, `PERMISSIONS_DECISION_NON_DELEGABLES` et garde 8 intactes, aucune écriture de caisse existante modifiée
hors la remise à zéro voulue par la purge. Tous les outils sont en **simulation par défaut** ; `.env` chargé AVANT les autres imports (`import "./chargerEnv"`).

**1. Audit de la réinitialisation d'avant le lot N.** `reinitialisation.ts` purgeait Trésorerie (remboursements, banque, retours externes, pièces jointes, signalements, dépenses, retours, allocations, journal de caisse, retours
exceptionnels, règlements, lignes, demandes), Pointage/Feedback et leurs historiques/notifications. **Oubliés depuis les lots récents** : `BudgetDepassement` (lot J), `ActionSignee` et ses liens (lots L, L bis),
`ExecutionTache`/`JournalTechnique`, et **tout Encaissements** (`EncImport/Contrat/ContratMot/Encaissement/Signalement/Sequence/Audit/PieceJointe`). `ReinitialisationPointage` ne purgeait que le Pointage.
Le verrou ne se levait pas. Aucun classement table par table, aucune ligne de commande.

**2. Purge élargie** (`backend/src/reinitialisation.ts`, une seule transaction sérialisable, enfants avant parents, empreinte SHA-256 de la sauvegarde relue dans la transaction). Ajouts : `budgetDepassement`,
`actionSignee` (seulement celles qu'**aucune ligne d'historique conservée** ne référence : celles du budget restent, pour que son historique ne passe pas en « Signature non rattachée »), `executionTache`/`journalTechnique`
(hors empreinte, réécrites en continu), Encaissements **seulement tant que le module n'est pas en service** (`EncMiseEnService` absente ; `contrePasseId` détaché avant la suppression de masse ; les triggers d'immuabilité interdiraient le reste).
**Les réorientations et reprises** (lot K) vivent dans l'historique des demandes : supprimées avec lui. Les BigInt (`EncAudit.id`) sont sérialisés en texte (bug trouvé par le test d'intégration : `JSON.stringify` plantait).
**Classement de CHAQUE modèle Prisma** (58) : `backend/src/reinitialisationClassification.ts` (purgée / partielle / conservée + note), repris en annexe A du runbook ; le test `reinitialisationClassification.test.ts` lit `schema.prisma` et
**échoue** si un modèle n'est pas classé ou si une entité d'historique écrite par le code ne l'est pas. Conservés : comptes, rôles, permissions, **délégations**, services et responsables, catégories/objets, **budgets et seuils validés avec leur
historique**, paramètres (dont la date de catégorisation), **signatures enrôlées (toutes versions)**, verrou, `MarqueurUnique`, audit permanent, `Enc*` de configuration. Historique : supprimées les entités `Demande, LigneDemande, JournalCaisse,
RetourExterne, Pointage, PointageQR, PointageGeo, JustificationPointage` ; notifications `TRESORERIE/RH/POINTAGE` supprimées, `ADMIN/SYSTEME` conservées.

**3. La caisse.** `JournalCaisse` est vidé en entier (SEULE exception au « jamais modifié ») : **solde de caisse = 0**, solde d'ouverture compris, à **ressaisir par l'écran normal** « Solde d'ouverture de caisse » (aucune écriture forcée ; testé : une
écriture `ENTREE` de 750 000 créée par l'écran). Tant qu'il n'est pas ressaisi, les seuils de caisse (rouge à 0) peuvent bloquer une validation. Aucune autre écriture du journal ne devrait être purgée à la main.

**4. Ligne de commande** `backend/prisma/reinitialiser-production.ts` (+ logique pure `reinitialisationCli.ts`, `reinitialisationFichiers.ts`) : **simulation par défaut** (décompte par table, fichiers, verrou, tables conservées) ;
`--appliquer --utilisateur <email du DG> [--dossier-sauvegarde] [--uploads] [--confirmation REINITIALISER]`. Garde-fous : compte portant `systeme.reinitialiser` **par son rôle** (jamais une délégation), phrase exacte, **sauvegarde JSON écrite, `fsync`,
relue et comparée par empreinte AVANT la purge — si elle échoue, rien n'est supprimé** (testé avec un dossier inutilisable), empreinte recomparée dans la transaction, verrou unique (`ReinitialisationSysteme.verrou = 'REINITIALISATION'`). Fichiers de `uploads/`
supprimés après le commit (garde anti path traversal ; un fichier déjà absent n'est pas un échec). Le chemin web (`/systeme/reinitialisation`) utilise la même logique (texte de portée mis à jour, plus de rappel `SYSTEM_START_DATE` : la tâche
des absences (`absences.ts`) part du lendemain de la dernière purge, Pointage OU globale).
**Levée du verrou** (réinitialisation ultérieure voulue) : `UPDATE "ReinitialisationSysteme" SET verrou = 'LEVE-' || id WHERE verrou = 'REINITIALISATION'` — garde la ligne d'audit (jamais de `DELETE`). **La production a déjà un verrou actif (purge du 26/09/2026) :
il faut le lever avant de purger de nouveau.**

**5. `notifyByPermission` et les délégués (1.7).** Constat : il ne lisait que le rôle — un délégué ACTIF n'était jamais notifié. Règle unique extraite dans `backend/src/delegations.ts` (`delegationCompte`, utilisée aussi par `getSession()`) :
la délégation compte si la permission n'est pas non délégable, le donneur est actif et possède encore la permission par son rôle ; `utilisateursAvecPermission` = titulaires du rôle + délégués actifs (bénéficiaire et donneur actifs). `notifyByPermission` l'utilise.
**Exception voulue** : les notifications de **décision** d'une justification de pointage (`inclureDelegues: false`) — la décision se lit sur le RÔLE, un délégué de `pointage.corriger_pointage` ne la décide pas, il ne doit pas être notifié d'une file qu'il ne voit pas.

**6. Vérification avant mise en service** `backend/prisma/verifier-mise-en-production.ts` (logique pure `miseEnProduction.ts`, 28 tests) — **lecture seule** (transaction `SET TRANSACTION READ ONLY`, aucune écriture possible), rapport `OK / À CORRIGER / AVERTISSEMENT / À CONTRÔLER`,
code de sortie 1 s'il y a un « À CORRIGER » (`--final` : un compte `*@simassurances.test` actif en est un). Contrôle : migrations (dossiers vs `_prisma_migrations`) ; Finance (sans `approuver_validation_complete`, avec `soumettre_dg`, `decider_finance`, `cloturer_demande`,
`modifier_budget_categorie`, `reorienter_demande`) ; DG (`approuver_validation_complete`, `systeme.reinitialiser`, `valider_budget`, et `valider_budget` DG seul) ; ≥ 2 Assistants Finance actifs ; ≥ 2 comptes RH avec `pointage.corriger_pointage` ; service de chaque compte actif ;
responsable actif de chacun des 8 services ; signature enrôlée de chaque compte qui doit signer (`PERMISSIONS_SIGNATAIRES` ou responsable de service) ; **seuils de caisse en vigueur ET validés par le DG** (un seuil « repris par migration », sans décideur, est « À CORRIGER ») ;
budgets de catégorie en vigueur validés (idem) ; date de catégorisation (avertissement si absente ou pas future) ; variables `AUTH_URL` (https, adresse publique — pas localhost/privée), `AUTH_SECRET` (≥ 32), `CRON_SECRET` (≥ 16), `DATABASE_URL` (valeurs jamais affichées) ;
comptes de test ; délégations actives de `pointage.corriger_pointage` (liste). Testé sur une base seedée : 7 OK / 7 À CORRIGER (comptes, signatures, seuils, variables absentes) / 3 avertissements, code de sortie 1.

**7. Rattrapage chaîné** `backend/prisma/rattrapage-production.ts` (+ `rattrapageProduction.ts` pur, 8 tests). La logique des 4 scripts de reprise a été **extraite** dans `backend/src/rattrapageEtapes.ts` (une seule définition : `etapeStatutsArticles`,
`etapeReglementsArticles`, `etapeClotureArticles`, `etapeSignatures`, `etapeComptageReglements`) ; `recalculer-statuts-articles.ts`, `recalculer-reglements-articles.ts` (`--automatique`, `--affecter`), `simuler-cloture-articles.ts` et `rattacher-signatures.ts`
n'en sont plus que des enveloppes (mêmes options, mêmes sorties, simulation par défaut — vérifié). Ordre : **comptage (lecture seule, SQL de comptage) → statuts (B) → règlements (D) → clôture (C, après D car elle lit les règlements rattachés) → signatures (L bis)**. Simulation
par défaut ; `--appliquer` exige la phrase `RATTRAPER` ; pour chaque étape : état avant, écriture, **nouvelle simulation de contrôle**, bilan « à traiter / écrites / restant / ambigus » ; **arrêt à la première erreur** ; les écritures sont signalées « non défaisables par le script »
(retour arrière = sauvegarde). Les cas ambigus ne sont jamais devinés (règlement sans article avec ≥ 2 articles validés ; historique à plusieurs signatures candidates).

**8. Dockerfile — constat et correction.** L'image de production ne contenait que `backend/prisma` et `backend/src/generated/prisma` : **tous les scripts qui importent `../src/...` (reprises des lots B à L bis, et les nouveaux outils) échouaient dans le conteneur** (« Cannot find module »).
Le `Dockerfile` copie maintenant `backend/src` en entier. Non vérifié par un `docker build` ici (pas de démon Docker) ; vérifié par simulation de la disposition de l'image (`backend/prisma` + `backend/src` + `node_modules`, sans `.env` ni `frontend/`) : les trois scripts s'exécutent.

**9. Performance** (`next build` + `next start`, base `perf` : 150 comptes en plus, 4 000 demandes à 3 articles, 2 400 règlements, 30 000 pointages ; `e2e/perf-donnees.ts`, `e2e/perf-navigation.mjs`, 3 passages, médiane en ms jusqu'à l'évènement load) :
accueil 294 · Mon accueil Trésorerie 308 · Mes demandes 228 · Mon historique de pointage 379 · Accueil Finance 966 · Demandes en attente de validation 1 477 · À décaisser 326 · Fonds à régulariser 1 331 · Budgets 237 · Retours en attente 755 · Étape DG 766 · Mon service 227 · Mon équipe 233 ·
Présence du jour 278 · Reporting pointage 290 · Corrections 365 · Console admin 218. **Lentes** : « Pointages (RH) » **44 636 ms → 341 ms** (corrigé : la page chargeait TOUS les pointages, 30 000, sans limite — pagination par 200 avec `page`, filtres conservés, total affiché) ;
« Toutes les demandes » 3 434 ms (4 000 demandes sans pagination + dates de gestion) ; « À régulariser » 11 927 ms (`getRegularisationParArticle` demande par demande — conçue pour une file bornée ; la base de test simule un arriéré de 2 000 demandes réglées non clôturées) ;
« Reporting (tableau unique) » 19 759 ms (3,9 s côté serveur pour 21 868 lignes, le reste est le rendu de ces lignes). **Non corrigés** (ni évidents ni sans risque) : voir points ouverts.

**10. Points ouverts.** (a) « À régulariser », « Toutes les demandes » et « Reporting » n'ont ni pagination ni période par défaut : lents au-delà de quelques centaines de demandes actives ; (b) le runbook est écrit pour le **planificateur intégré** (le cahier du lot demandait cron-job.org : il est obsolète depuis le 2026-10-14, appeler les routes
en plus est inutile) ; (c) `EncPartenaire`/`EncBranche` créés par un import de test sont conservés (configuration) ; (d) `ActionSignee` de budget conservées volontairement ; (e) le parcours de test complet après la purge laisse des données dans la base réelle (le runbook conseille de le faire avant) ; (f) le `Dockerfile` modifié n'a pas pu être construit ici ;
(g) un seuil de caisse validé n'est « en vigueur » qu'à sa date d'effet (au plus tôt aujourd'hui) : le planifier assez tôt ; (h) le build `next build` sans base joignable écrit un message `[FeedbackApp] Erreur synchronisation…` (bruit sans effet, préexistant).

**Tests** : vitest (`reinitialisationClassification` 6, `delegations` 8, `reinitialisationFichiers` 5, `reinitialisationCli` 7, `miseEnProduction` 28, `rattrapageProduction` 8) ; **`e2e/lot-n.mjs`** (base jetable autonome, fixture `e2e/lot-n-donnees.ts` : 30 tables purgées toutes remplies avant ; simulation sans écriture ; refus sans compte / mauvais rôle / mauvaise phrase / sauvegarde impossible ;
purge réelle, sauvegarde relue, table par table (30 purgées vides, 25 conservées intactes), historique, notifications, actions signées partielles, fichiers, configuration, verrou CLI/écran/route 409/403, script de vérification en lecture seule, **parcours neuf** : demande `DEM-…-000001` et solde d'ouverture
750 000 ressaisi par l'écran, levée du verrou par la commande SQL, seconde purge par l'écran du DG avec sauvegarde téléchargée) ; **`e2e/lot-o.mjs`** (données anciennes `e2e/lot-o-donnees-anciennes.ts` : simulation par défaut de chaque script, simulation chaînée, refus sans phrase, application, 2ᵉ simulation à 0, ré-application sans effet, cas ambigus non devinés, `--affecter`, journal de caisse intact).

**Vérifié** : vitest 1277 réussis (75 fichiers) ; tsc backend et frontend, eslint (backend + frontend) et `next build` propres ; `prisma migrate diff` vide (aucune migration) ; e2e `lot-n.mjs` 65/65 et `lot-o.mjs` 37/37 ; non-régression complète sur 18 scripts, 0 KO :
`articles-decision-finance` 65, `articles-beneficiaire-pieces` 34, `soumission-dg-article` 38, `reglement-par-article` 55, `regularisation-par-article` 38, `lot-c` 55, `lot-f` 60, `lot-g` 60, `lot-g-bis` 35, `lot-g-ter` 31, `lot-h` 46, `lot-i` 56, `lot-j` 87, `lot-j-ter` 118, `lot-j-bis` 61, `lot-k` 101, `lot-l` 91, `lot-m` 89
(un premier passage de `lot-m` a eu un KO sur « 1e. notification du DG » pendant qu'un autre test tournait en parallèle ; rejoué seul : 89/89 — contrôle sensible au délai de création de la notification, non lié au lot).
Piège d'environnement : `pkill -f "next start"` tue aussi le shell qui contient cette chaîne ; arrêter les serveurs par leur numéro de processus.

#### Lot Q — intégration du module Congés (Thierry) avec les lots Trésorerie (2026-10-22)

Base : `origin/aristide` après la fusion de `thierry-kouame`. **Aucune règle métier de Thierry modifiée, aucune valeur interne renommée** (`REFUSE`, `REFUSEE`, `motifRejet`, codes d'historique…), **aucune migration créée**.

**Partie 1 — corrections de fusion.**
- Migration : seule `20261030090000_conges_permissions_absence` existe. Sa copie `20261028110000_conges_permissions_absence`, restée par erreur dans l'arbre fusionné, est supprimée ; toutes les références (test `congesPermissions.test.ts`, `congesPermissions.ts`, `e2e/conges-migration-admin.sh`, CLAUDE.md) pointent sur le nom définitif. Vérifié : `migrate deploy` depuis zéro, une seule migration Congés, `migrate diff` vide.
- Marqueurs de conflit committés dans `pointage/mon-equipe/page.tsx` (cassaient `tsc`) : résolus en gardant les deux colonnes (« Jours de congé » et « Rejetées / non justifiées »). Deux lignes `///` orphelines (date d'embauche, champ qui n'existe pas) retirées de `schema.prisma`.
- Vocabulaire « Rejeter » dans Congés : boutons, « Motif du rejet », « Confirmer le rejet », « Motif du rejet : … » (détail), notification « Congé … rejeté : jour déjà passé compté comme absence » ; recette de Thierry (`e2e/conges-recette.mjs`) mise à jour sans toucher aux données, variables ni attributs `data-…`. `vocabulaireRejeter.test.ts` passe **sans élargir sa liste blanche** ; aucun autre texte visible de Congés ne contredit le vocabulaire.

**Partie 2 — réinitialisation.**
- `reinitialisationClassification.ts` : `DemandeConge` est classée **purgée** (données de test), avec ses plages d'absence (`PlageAbsenceAutorisee.demandeCongeId`, cascade), son historique (entité `DemandeConge`, constante `ENTITES_HISTORIQUE_CONGES`, séparée de `ENTITES_HISTORIQUE_POINTAGE`) et ses notifications (catégorie `RH`, déjà purgée). **Le module n'a ni solde, ni nombre de jours par an, ni table de paramètres** : il n'y a donc rien d'autre à classer ; les jours fériés (`JourFerie`) restent **conservés**.
- `reinitialisation.ts` : `chargerJeuxReinitialisation` sauvegarde `demandeConge` et l'historique Congés dans le JSON (donc dans l'empreinte) ; la purge supprime, dans la transaction et après les plages d'absence, les demandes puis leur historique. Texte de l'écran du DG mis à jour.
- **Purge du Pointage seul inchangée** (règle de Thierry) : `refusPurgePointageAbsences` refuse tant qu'une demande de congé existe, même rejetée ou annulée → mettre le Pointage en service **avant** d'ouvrir les congés, ou faire la purge globale.
- Test d'intégration : `e2e/lot-n.mjs` (base jetable) étendu — demandes de congé validée et rejetée, plage liée, historique, jour férié : demandes 2→0, historique purgé, aucune plage orpheline, jour férié conservé.

**Partie 3 — vérification avant mise en service.** `verifierPermissionsConges` (`miseEnProduction.ts`, pur) appelé par `verifier-mise-en-production.ts` (lecture seule) : (1) les 4 permissions `conges.*` existent (sinon « À CORRIGER » : migration `20261030090000` non appliquée) ; (2) chaque rôle porte les permissions que lui donne `permissionsCongePourCles` d'après ce qu'il a déjà (RH : valide, annule, consulte tout ; DG : demande et consulte tout ; personnel : demande ; Admin : demande), le DG ne porte jamais `conges.valider_rh` ni `conges.annuler`, et au moins un rôle porte `conges.valider_rh` ; (3) au moins 2 comptes actifs peuvent valider l'étape RH (la RH ne décide pas sa propre demande) ; (4) AVERTISSEMENT si un responsable de service actif ne peut pas demander son propre congé. 8 tests ajoutés dans `miseEnProduction.test.ts`.

**Vérifié** : vitest (1413 réussis), tsc backend et frontend, eslint, `next build`, `migrate diff` vide ; e2e `lot-n.mjs` 69/69 (65 + 4 contrôles Congés), `lot-o.mjs`, recette de Thierry `conges-recette.mjs` 48/48, série de non-régression Trésorerie (voir compte rendu). **Non relancés** : les autres scripts Congés (`conges-couche-base.ts`…) qui exigent leur propre base/ports.

**Points ouverts** : `docs/PLAN_FUSION_CONGES_V2.md` garde les noms de migration historiques (document daté) ; le lot P (performance, branche locale `wip-lot-p`) devra dater sa migration d'index après `20261030090000`.

#### Lot R — liste des rôles et permissions + remise à zéro de mise en production depuis l'application (2026-10-22)

> **⚠️ Étape 3 « Levée du verrou » SUPPRIMÉE par le lot S (2026-10-23, plus bas)** : l'écran n'a plus que 3 étapes (simulation, sauvegarde, remise à zéro) ; un verrou existant bloque tout dans l'application (message seul) et ne se lève que par `UPDATE` SQL. Les passages ci-dessous sur `leverVerrouAction`, `LEVER LE VERROU` et l'« étape 3 / 4 » sont superseded.

Le développeur n'a pas accès à la production : celui qui déploie ne fait que récupérer le code, lancer `prisma migrate deploy` et définir les variables ; **le reste se fait depuis l'application, par le DG ou l'Admin**.
**Aucune migration**, aucune permission nouvelle, aucune règle métier, `PERMISSIONS_DECISION_NON_DELEGABLES` et affectations de rôle intactes ; aucune base de production touchée (tout est testé sur bases jetables).
Procédure complète : [docs/mise-en-production.md](docs/mise-en-production.md) (Partie A = la personne qui déploie, Partie B = le DG ; l'ancienne procédure en ligne de commande devient l'annexe).

**1. État cible des rôles : `backend/src/rolesCibles.ts` (source UNIQUE).** Les 9 rôles (Collaborateur, Finance, DG, Admin, RH, Assistant Finance, 3 rôles Encaissements), les 6 modules et les **52 permissions** (Trésorerie 27, Pointage 9,
Congés 4, Encaissements 9, Feedback 1, Système 2) y sont décrits une fois ; les permissions Congés sont calculées par permission « sœur » (`permissionsCongePourCles`, jamais par nom de rôle). **`prisma/seed.ts` boucle désormais sur ce fichier** (mêmes
données déplacées telles quelles) : vérifié par comparaison de base — 76 attributions rôle↔permission, 52 permissions (clé, module, libellé) et réglages des 9 rôles **strictement identiques** avant et après.
- **`docs/roles-et-permissions.md`** (français, généré par `npx tsx prisma/generer-doc-roles.ts` depuis `rolesCibles.ts` + `rolesDocumentation.ts`, **ne pas l'éditer à la main** : le test `rolesDocumentation.test.ts` échoue s'il n'est plus à jour) :
  une section par rôle avec ses cases à cocher groupées par module (`- [ ] clé — ce qu'elle permet`), le rappel que « Responsable de service » n'est pas un rôle (aucune permission, `Service.responsableId`), la synthèse « permissions par rôle et par module »,
  l'encadré **« Permissions réservées »** (DG seul : `treso.valider_budget`, `treso.approuver_validation_complete`, `treso.decider_dg`, `systeme.reinitialiser`, `enc.mettre_en_service` ; 9 couples interdits dont **Finance et Admin sans `treso.approuver_validation_complete`** ; non-délégables),
  l'encadré **« Vérifier avant de cocher »** (permissions créées par les migrations récentes, avec leur migration : une permission absente de `/admin/roles` = migration non appliquée), les points **« À VALIDER PAR LE DG »** (V1 à V10), les **écarts seed ↔ migrations** et le tableau des 52 permissions
  (clé, module, libellé affiché dans `/admin/roles` ou « non affichée : module Système », phrase lue dans le code, rôles qui la portent).
- **Écarts seed ↔ migrations (vérifiés sur deux bases jetables)** : une simulation de production (seed du 2026-09-17 + toutes les migrations) donne **exactement** les mêmes 76 attributions que le seed actuel. Les 5 rôles historiques et les 8 permissions `pointage.*` d'origine n'existent que par le seed ;
  Assistant Finance et les 3 rôles Encaissements sont créés par migration ; `pointage.reinitialiser` est créée par migration si le module `pointage` existe ; les libellés coïncident. Rien n'est retiré par migration à Finance/Admin si une ancienne base leur avait donné `treso.approuver_validation_complete`.
- **`prisma/lister-roles-permissions.ts`** : script en **lecture seule** (`SET TRANSACTION READ ONLY`) qui lit `DATABASE_URL` et écrit `roles-et-permissions-base.md` (ignoré par git) : rôles réels, comptes actifs par rôle, permissions cochées, et **écarts avec le document** (cases à cocher / décocher, permissions absentes = migration à appliquer, rôles créés à la main, alertes : couple interdit,
  permission réservée au DG portée ailleurs). Logique pure testée : `backend/src/rolesComparaison.ts`. Code de sortie 1 s'il y a une alerte.

**2. Remise à zéro depuis l'écran `/systeme/reinitialisation`** (existait déjà, un seul formulaire ; refondu en **4 étapes dans l'ordre**, réservé à `systeme.reinitialiser` — DG seul, lue sur le RÔLE). La purge est **toujours `executerReinitialisation`** (`reinitialisation.ts`), le même code que `reinitialiser-production.ts` (aucune duplication) ;
la classification table par table (lot N+O) est inchangée.
| Étape | Ce qu'elle fait | Condition |
|---|---|---|
| 1 Simulation | `simulerAction` : décompte « supprimé » et « conservé » table par table (`simulerReinitialisationDetaillee`), fichiers, **avertissement ROUGE** « La caisse est entièrement vidée, solde d'ouverture compris ; il faudra le ressaisir. » (+ nombre d'écritures et solde) | — |
| 2 Sauvegarde | route `GET /api/systeme/reinitialisation/sauvegarde` : JSON + empreinte SHA-256 (`X-Backup-Sha256`) ; **autorisée même verrou actif** (la levée vient après) | simulation faite |
| 3 Levée du verrou | `leverVerrouAction(phrase, motif)` : **seulement s'il existe un verrou** (sinon l'étape n'est pas affichée) ; phrase `LEVER LE VERROU` + motif 10 à 300 caractères ; `UPDATE "ReinitialisationSysteme" SET verrou = 'LEVE-' || id` — **la ligne d'audit est conservée, jamais de DELETE** | simulation + sauvegarde |
| 4 Remise à zéro | `reinitialiserAction(phrase, empreinte)` : phrase `REINITIALISER`, une transaction sérialisable, empreinte revérifiée, **verrou reposé** par la purge | simulation + sauvegarde + verrou absent (levé) |
- **L'ordre est vérifié par le SERVEUR** (jamais seulement l'interface) : l'état de chaque étape est **lu dans l'historique d'audit** (`lireEtatEtapes`) — ce que CE compte a fait dans les 4 dernières heures et depuis la dernière remise à zéro (`debutFenetre`). Règles pures et testées : `backend/src/reinitialisationEtapes.ts`
  (`lignesEtapes`, `refusSauvegarde`, `refusLeveeVerrou`, `refusPurge`, phrases `PHRASE_LEVEE_VERROU`/`PHRASE_PURGE`). Un rejeu direct d'une Server Action hors ordre est refusé avec la phrase de l'étape manquante.
- **Sauvegarde téléchargée « dans cette session »** : le bouton de remise à zéro est grisé tant que l'empreinte n'est pas gardée dans la page (un rechargement l'oublie : il faut retélécharger). Côté serveur, `refusPurge` exige que l'empreinte transmise soit **exactement celle de la dernière sauvegarde générée pour ce compte**
  (tracée par la route), puis `executerReinitialisation` revérifie que les données n'ont pas changé depuis (refus sinon). Limite : la trace est écrite quand le serveur envoie le fichier (le serveur ne peut pas savoir si le navigateur l'a enregistré).
- **Tout est tracé** dans `HistoriqueEntry` (entité `ReinitialisationSysteme`, conservée par la purge : qui, quand, quelle étape) : `simulation_reinitialisation`, `sauvegarde_reinitialisation` (avec l'empreinte), `levee_verrou_reinitialisation` (ligne concernée + motif), `reinitialisation_systeme` (existant), `desactivation_comptes_test`.
  Audit visible au bas de la page (`listerReinitialisations` : date, auteur, empreinte, fichiers, verrou actif ou levé avec qui/quand/motif).
- **Conservé / supprimé** : inchangé par rapport au lot N+O (comptes, rôles, permissions, délégations, services, catégories/objets, budgets et seuils validés avec leur historique, paramètres, signatures enrôlées, jours fériés, verrous, audit permanent ; tout le reste de ce que la classification dit « purgé », `JournalCaisse` compris).
- **Après la remise à zéro, même page** (panneau `ComptesDeTestPanel`, aussi pour l'**Admin** sans `systeme.reinitialiser` — il n'y voit QUE ce panneau, et le lien de menu n'apparaît que s'il reste des comptes de test actifs après une remise à zéro enregistrée, `panneauComptesDeTestAVoir`) :
  liste des comptes `*@simassurances.test` **actifs** (`estCompteDeTest`, `comptesDeTest.ts`), bouton **« Désactiver les comptes de test »**, liste puis confirmation. **Désactiver, jamais supprimer** (`isActive = false`, `tokenVersion + 1` : sessions coupées, trace `DEACTIVATE` par compte + synthèse ; aucun e-mail).
  Jamais désactivés (`planifierDesactivation`, recalculé côté serveur à l'état courant — la liste affichée n'est pas crue) : **le compte connecté**, **un responsable de service** (même règle que la désactivation dans Administration : désigner d'abord un autre responsable), **le dernier compte actif qui porte `systeme.reinitialiser`** (créer d'abord le compte réel du DG).
  Seuls des comptes de test sont atteints ; un compte réel glissé dans la sélection est ignoré. Rappel affiché : « Saisir le solde d'ouverture de caisse avant d'ouvrir l'application. » (lien vers le solde d'ouverture).
- **Fichiers** : `reinitialisationEtapes.ts` (pur, aussi exposé par `backend/client`), `reinitialisationConstantes.ts` (la phrase, sans dépendance), `reinitialisationEtapesDb.ts` (audit, état, simulation détaillée, levée du verrou, comptes de test), `comptesDeTest.ts` (pur), `systeme/reinitialisation/{page,actions,AssistantReinitialisation,ComptesDeTestPanel}.tsx`.
  Le lien de menu « Réinitialisation » reste visible au DG **même verrou actif** (il n'est plus caché après l'exécution).

**3. Corrigé au passage** : le contrôle de sauvegarde de la route ne refuse plus (409) quand le verrou est actif — il refuse quand la simulation n'a pas été faite ; `e2e/lot-n.mjs` (parties 5 et 7) adapté à l'écran à 4 étapes.

**Tests** : vitest `rolesDocumentation.test.ts` (11 : catalogue, couples interdits, DG seul, document à jour), `rolesComparaison.test.ts` (7), `reinitialisationEtapes.test.ts` (14 : ordre des étapes avec et sans verrou, refus — pas de simulation, pas de sauvegarde, mauvaise empreinte, mauvaise phrase, verrou actif, motif —, fenêtre de validité,
comptes de test, désactivation du dernier porteur) ; e2e `e2e/lot-r.mjs` (base jetable `lot_r`, serveur sur le port 3102, fixture de `lot-n-donnees.ts`, rejeu RÉEL des Server Actions par leur identifiant du manifeste) : état initial, simulation, sauvegarde, remise à zéro table par table, comptes de test (Admin, refus, DG réel), verrou existant (levée, seconde remise à zéro), redémarrage et parcours neuf.

**Points ouverts** : (1) la vérification finale `verifier-mise-en-production.ts --final` reste un script (terminal) : le DG ne peut pas la lancer depuis l'écran — à demander à la personne qui déploie ; (2) l'étape 2 est tracée à l'envoi du fichier, pas à son enregistrement par le navigateur ; (3) un compte DG réel doit exister avant de désactiver les comptes de test
(sinon le dernier porteur est refusé) ; (4) les responsables de service de test doivent être remplacés par des responsables réels avant d'être désactivés ; (5) pendant la fenêtre « simulation → sauvegarde → remise à zéro », une écriture dans les tables purgées (notification RH par le planificateur, saisie) change l'empreinte et fait refuser la remise à zéro : recommencer à l'étape 2 ;
(6) les 10 points « À VALIDER PAR LE DG » du document de rôles attendent une décision ; (7) `lot-r` nécessite `next build` et la base de test locale (port 55497), comme `lot-n`.

**Vérifié** : vitest 1445 réussis (87 fichiers) ; tsc backend et frontend, eslint (backend + frontend) et `next build` propres ; e2e `lot-r.mjs` 104/104 (état initial, simulation sans écriture, sauvegarde et empreinte tracée, refus par rejeu réel des Server Actions — hors ordre, mauvaise phrase, mauvaise empreinte, compte sans permission —, remise à zéro table par table : 31 tables purgées vides et 25 conservées intactes, audit des étapes conservé, panneau des comptes de test, Admin limité à ce panneau, refus du compte connecté / d'un responsable de service / du dernier porteur de `systeme.reinitialiser`, désactivation réelle de 14 comptes de test par un DG réel, compte désactivé ne se connecte plus, levée du verrou par UPDATE avec ligne d'audit conservée, seconde remise à zéro, redémarrage et parcours neuf `DEM-…-000001` avec solde d'ouverture 750 000 ressaisi par l'écran) ; non-régression complète sur 20 scripts (`articles-beneficiaire-pieces` 34, `articles-decision-finance` 65, `soumission-dg-article` 38, `reglement-par-article` 55, `regularisation-par-article` 38, `lot-c` 55, `lot-f` 60, `lot-g` 60, `lot-g-bis` 35, `lot-g-ter` 31, `lot-h` 46, `lot-i` 56, `lot-j` 87, `lot-j-ter` 118, `lot-j-bis` 61, `lot-k` 101, `lot-l` 91, `lot-m` 89 (un premier passage dans la série a eu le KO intermittent « 1e. notification du DG » déjà connu au lot N+O, sensible au délai de création de la notification ; rejoué seul : 89/89), `lot-n` 69 adapté à l'écran à 4 étapes, `lot-o` 37).
Détails retenus pendant les tests : (a) la trace de synthèse `desactivation_comptes_test` est écrite pour CHAQUE tentative, y compris un rejeu refusé (0 compte désactivé, N refusés) : plusieurs lignes d'audit sont normales ; (b) la sauvegarde JSON nomme les notifications `notificationTresorerie` et `notificationRh` (pas `notification`) ; (c) les connexions écrivent dans `HistoriqueEntry` : un test qui compare l'état avant/après un refus doit exclure cette table ; (d) le libellé de permission « Valider ou refuser un paramétrage de budget (DG) » vient de la migration `20261023090000` et n'est pas réécrit (liste blanche motivée de `vocabulaireRejeter.test.ts`).

#### Lot S — verrou définitif de la remise à zéro (2026-10-23)

Demande : après une purge réussie, plus rien ne doit être possible depuis l'application, même pour le DG. **Aucune migration** (le verrou existant, la ligne `ReinitialisationSysteme` à `verrou = 'REINITIALISATION'`, est le verrou persistant : date `effectueeAt`, utilisateur `effectueeParId`, `decompte` = lignes purgées par table, `sauvegardeSha256`). Aucune règle métier, permission, rôle ni écriture de caisse modifiés (hors la purge elle-même).
- **Refus côté serveur, pas seulement un bouton masqué** : `exigerVerrouLibre()` (`backend/src/reinitialisation.ts`) lève `ReinitialisationError(messageVerrouActif(...))` — « Remise à zéro déjà effectuée le … par … : la fonction est verrouillée. Elle ne peut plus être simulée, sauvegardée ni exécutée depuis l'application, quelle que soit la permission. Seul un UPDATE SQL peut lever le verrou (docs/mise-en-production.md, § 10). » Appelée en premier par `simulerReinitialisation`, `simulerReinitialisationDetaillee`, `genererSauvegardeReinitialisation` et, DANS la transaction sérialisable, `executerReinitialisation` : l'écran, la route `GET /api/systeme/reinitialisation/sauvegarde` (409), les Server Actions et la ligne de commande `reinitialiser-production.ts` (simulation comprise : « REFUS : … », code 1) sont tous bloqués par le même garde. Règles pures (testées) dans `reinitialisationEtapes.ts` : `refusSimulation`, `refusSauvegarde`, `refusPurge` testent le verrou AVANT l'ordre des étapes ; le contrôle de permission (`Action non autorisée.`) reste, lui, avant le verrou.
- **Écran** (`systeme/reinitialisation/page.tsx`) : sous verrou, l'assistant disparaît et la page n'affiche que « Remise à zéro effectuée le [date] par [nom]. Fonction verrouillée. » (`phraseVerrouEcran`, `data-message-verrou`, `data-etat-verrou="actif"`), le décompte, l'audit et — après remise à zéro — le panneau des comptes de test (inchangé). La permission `systeme.reinitialiser` ne suffit plus. Le lien de menu reste visible (pour lire le message).
- **Plus aucune levée dans l'application** : `leverVerrouAction`, `leverVerrouReinitialisation`, la phrase `LEVER LE VERROU`, l'étape 3 et le motif de levée sont SUPPRIMÉS (la liste des étapes est `SIMULATION`, `SAUVEGARDE`, `PURGE`). Seule voie : `UPDATE "ReinitialisationSysteme" SET verrou = 'LEVE-' || id WHERE verrou = 'REINITIALISATION'` (docs/mise-en-production.md, § 10 ; ligne d'audit conservée, jamais de DELETE). L'audit affiche « Verrou levé (par UPDATE SQL, hors application) » pour une ligne levée. **La production a déjà un verrou actif (purge du 26/09/2026)** : une nouvelle purge exige donc cet UPDATE par la personne qui a l'accès à la base.
- **Vérifié** : vitest 1447 réussis (`reinitialisationEtapes.test.ts` réécrit : verrou bloque tout, plus d'étape de levée, messages) ; tsc, eslint, `next build` propres ; e2e **`lot-s.mjs` 30/30** (purge par l'écran, ligne de verrou avec date/utilisateur/décompte, message exact, aucun bouton, DG qui porte toujours la permission, deuxième purge refusée avec la bonne phrase et une vraie sauvegarde, simulation refusée, route 409, ligne de commande refusée, rien supprimé ni tracé, aucune action de levée dans le manifeste, survie à un redémarrage de l'application, levée par UPDATE SQL puis assistant de retour) ; `lot-r.mjs` 100/100 et `lot-n.mjs` 69/69 adaptés (3 étapes, verrou = message seul, levée par SQL).
- **Piège vocabulaire** : `vocabulaireRejeter.test.ts` interdit « refusé(es) » dans un texte visible — le texte de la page dit « impossibles ».

### Solde d'ouverture de caisse

`getSoldeCaisse()` reste toujours le seul calcul du solde (jamais modifié
lui-même) ; le solde d'ouverture est une écriture `JournalCaisse` ordinaire
(`type: ENTREE`, `demandeId: null` — ce champ est nullable pour permettre
ce cas). Réservé à `isAdmin() || treso.effectuer_reglement` (jamais le DG
seul).

- **`definirSoldeOuvertureAction`** — une seule fois (refusée si une
  écriture `solde_ouverture` existe déjà).
- **`corrigerSoldeOuvertureAction`** (motif obligatoire) — crée une
  écriture compensatoire (`SORTIE` du montant actuel) puis une nouvelle
  écriture (`ENTREE` du montant corrigé) ; l'écriture d'origine n'est
  jamais modifiée.
- **Pièce jointe justificative obligatoire** sur les deux actions
  (`PieceJointe.journalCaisseId`), revérifiée côté serveur avant toute
  écriture. Historique complet (définitions + corrections, chacune avec sa
  pièce jointe) affiché sur `/treso/finance/solde-ouverture`, reconstruit
  depuis le grand livre lui-même, jamais depuis un champ dédié.

### Nouvelle alimentation de caisse

Apport d'argent physique en caisse en cours d'exploitation — même écran
(`/treso/finance/solde-ouverture`), même rigueur de traçabilité que le
solde d'ouverture, mais un cycle **indépendant et répétable** (jamais
plafonné à une seule occurrence, contrairement au solde d'ouverture).
Bouton "Nouvelle alimentation de caisse" à côté de "Corriger le solde
d'ouverture" (`SoldeOuvertureCorrection.tsx`) — n'apparaît donc, comme lui,
qu'une fois un solde d'ouverture déjà défini (cas réel du portail en
production ; jamais bloquant en pratique).

- **`alimenterCaisseAction(montant, dateOperation, pieceJointeUrl, motif?)`**
  (`treso/finance/solde-ouverture/actions.ts`) — même garde que le solde
  d'ouverture (`isAdmin() || treso.effectuer_reglement`). Crée une écriture
  `JournalCaisse` ordinaire (`type: ENTREE`, `source:
  ALIMENTATION_CAISSE_SOURCE = "alimentation_caisse"`, `demandeId: null`) —
  `getSoldeCaisse()` n'a besoin d'aucune modification.
- **Pièce jointe obligatoire**, revérifiée côté serveur (jamais uniquement
  le bouton désactivé côté client) — même principe que le solde
  d'ouverture. Motif optionnel (contrairement à la correction du solde
  d'ouverture : une alimentation n'est pas la rectification d'une erreur).
- **`JournalCaisse.dateOperation`** (`DateTime?`, nouvelle colonne,
  migration `20260914073432_journal_caisse_date_operation`) — date RÉELLE
  de l'alimentation, potentiellement antérieure à sa saisie dans le portail
  (`createdAt`). `null` pour toutes les autres sources (règlement, retour,
  solde d'ouverture), où `createdAt` fait foi.
- **`getAlimentationsCaisseHistorique()`** — historique dédié, la plus
  récente en premier (inverse de l'historique du solde d'ouverture,
  chronologique croissant : une alimentation est un évènement répétable,
  seules les dernières occurrences intéressent Finance au quotidien).
  Affiché sur la même page, sous l'historique du solde d'ouverture
  (`AlimentationsCaisseHistorique.tsx`).
- Réutilise `PieceJointeUpload`/`POST /api/treso/pieces-jointes/upload`
  (aucune route d'upload dédiée créée).

### Pièce jointe (fonctionnelle)

Stockage disque local `./uploads/` (racine du projet, `process.cwd()` —
correspond au volume Docker nommé `uploads`). `POST
/api/treso/pieces-jointes/upload` : nom de fichier entièrement régénéré
(`randomUUID`), 10 Mo max, PDF/JPG/PNG uniquement. `GET
/api/treso/pieces-jointes/[id]` : Finance/DG, le créateur, ou le
bénéficiaire de la demande liée. Une `PieceJointe` peut être rattachée à
une `Demande`, une `DepenseLigne`, ou une écriture `JournalCaisse` (solde
d'ouverture) — jamais plusieurs à la fois. Présente sur les 3 formulaires
de création (demande standard, dépense directe, ligne de retour de caisse)
et sur le solde d'ouverture.

### Formulaire de demande (« Demande d'Achat »)

Ordre du formulaire, volontairement le "Tableau des articles" d'abord :
tableau de `LigneDemande` (libellé, quantité, prix unitaire) — première
chose remplie —, puis l'en-tête (bénéficiaire, date de livraison
souhaitée, devise, motif). `Demande.montant` = somme calculée des lignes,
jamais saisie directement.

**Aucune Catégorie d'achat sur ce formulaire.** `Demande.categorieId` est
toujours `null` à la création par le collaborateur — la catégorisation
reste entièrement un travail de Finance après création
(`CategorisationForm`, `/treso/finance/demandes/[id]`, déjà conçu pour une
demande non catégorisée, comme pour une dépense directe). Retiré du Select
d'en-tête, du zod de `creerDemandeAction` et de l'écriture Prisma — ne pas
le réintroduire côté collaborateur sans décision explicite contraire.

**Motif par ligne (2026-10-09, remplace le « Motif de l'achat » d'en-tête)** — migration idempotente
`20261009120000_motif_par_ligne` : `LigneDemande.motif`, `motifOriginal`, `motifDemandeur` (nullables en base) et
`Demande.description` rendue nullable. Le libellé (désignation de l'article) ne jouait pas ce rôle : nouvelle colonne.
- Obligatoire à la création (`creerDemandeAction`) et à la correction (`corrigerEtResoumettre`), 3 caractères minimum
  (`refusMotifLigne`, `MOTIF_LIGNE_MIN`, `backend/src/motifLigne.ts`). Une nouvelle demande standard n'a plus de motif
  d'en-tête (`description: null`).
- Versions et droits **identiques au libellé** : `modifierMotifLigneAction` (mêmes gardes que
  `modifierLibelleLigneAction` : `treso.modifier_description`, jamais le demandeur ni le bénéficiaire, Assistant après la
  décision finale, verrou `CLOTUREE` ; historique `modification_motif_ligne`, gestion interne) ; `motifOriginal` posé
  une seule fois ; le demandeur voit toujours sa version (`motifLigneDemandeur`) ; une correction versionne le motif
  comme le libellé et la version recopiée dans l'historique porte le motif de chaque ligne.
- Affiché partout où la ligne s'affiche : demandeur, Service, Finance et Assistant (`LignesValidationTable`), DG,
  historique des versions, export Excel (feuille « Demandes », colonne « Motif »). Listes : `resumeMotifDemande`
  (« libellé : motif »). Aucune notification ne citait le motif de l'achat (elles citent le motif d'un rejet).
- **Anciennes demandes** : leur motif d'en-tête reste en base et s'affiche en **lecture seule** (`modifierDescriptionAction`
  refuse une demande standard) ; leurs lignes sans motif en reçoivent un à la prochaine correction. La dépense directe
  (sans ligne) garde sa description, modifiable comme avant.

**Prix unitaire** — `LigneEdit.prixUnitaire` est une **chaîne**, pas un
nombre (`""` par défaut, jamais `"0"`) : un état initial numérique à `0`
aurait affiché "0" dans le champ, obligeant à le sélectionner/effacer
avant de taper un vrai montant (et risquant un "012000" résiduel sinon).
Placeholder `"0"` à titre indicatif ; converti en nombre
(`Number(...) || 0`) uniquement au calcul du total et à l'envoi à
`creerDemandeAction`. Le champ "Nombre" (quantité) n'a pas ce problème
(défaut `1`, jamais retouché).

`Demande.devise` (défaut `XOF`) n'est **pas encore propagée** aux écrans
Finance ni aux deux PDF (toujours « FCFA » en dur) — sans conséquence tant
qu'aucune demande n'utilise une autre devise.

**Champ « Bénéficiaire » (2026-10-09, remplace la liste « Entité bénéficiaire »)** — « Moi-même » (par défaut), un autre
compte ACTIF du portail (revérifié côté serveur) ou un nom libre ; `champsBeneficiaire` (`backend/src/beneficiaire.ts`)
remplit les trois champs existants : un compte → `COLLABORATEUR` + compte (aucun profil ne distingue un stagiaire sur un
compte) ; un nom libre → `ENTREPRISE` pour « SIM Assurances (CI) », sinon `FOURNISSEUR`, avec le nom saisi. Jamais un
compte et un nom à la fois. Les anciennes demandes gardent leur type et leur bénéficiaire. Aucune règle changée : la garde 8
(`refusExecutionPropreDemande`), les pièces jointes, le filtre et la colonne bénéficiaire du reporting, le reçu et le bon
de caisse lisent les mêmes champs. Vérifié : vitest (13 tests, 306 au total), Playwright sur base jetable (demande à
plusieurs lignes et motifs, bénéficiaire autre compte, Service → Finance → DG → correction → resoumission, garde 8 sur
l'Assistant bénéficiaire, règlement par un second Assistant, reçu, export filtré, ancienne demande antérieure à la
migration).

### Validation ligne par ligne

Pour toute demande ayant **au moins une ligne** (`Demande.lignes.length > 0`
— en pratique toute demande `STANDARD`, qui exige `.min(1)` ligne à la
création), **`validerLignesAction` est l'UNIQUE mécanisme de décision** :
elle remplace entièrement `validerTotalementAction`/
`validerPartiellementAction`/`validerComplementaireAction`/
`rejeterReliquatAction` pour ce cas — aucune notion de "reliquat" ne
survit, puisque toutes les lignes sont décidées en un seul geste. Pour une
demande **sans ligne** (`DEPENSE_DIRECTE`, qui n'en crée jamais), ces
quatre actions restent utilisées exactement comme avant, sans aucun
changement de comportement pour ce cas.

**Décision confirmée sur le périmètre choisi** (Option A2 du diagnostic
initial : décision unique et complète, jamais de reliquat par ligne
laissé en suspens ; Option B1 : les quatre anciennes actions restent
réservées aux demandes sans ligne) — les deux avaient été proposées avec
leurs alternatives puis explicitement confirmées avant toute
implémentation.

#### Schéma

- **`StatutLigneDemande`** (`EN_ATTENTE`/`VALIDEE`/`REJETEE`,
  migration `20260921160827_validation_ligne_par_ligne`) — nouveau champ
  `LigneDemande.statutValidation`, `EN_ATTENTE` par défaut, posé **une
  seule fois** (aucune fonction de "dévalidation", même principe
  qu'ailleurs dans le module).
- **`LigneDemande.motifRejet`** — obligatoire (3 caractères minimum,
  revérifié côté serveur) si `statutValidation = REJETEE`, sinon toujours
  `null`.
- **`LigneDemande.decideParId`/`decidePar`/`decideAt`** — auteur et date
  de la décision (validée OU rejetée), `null` tant qu'`EN_ATTENTE`.
- **`LigneDemande.libelleOriginal`** — même mécanique exacte que
  `Demande.descriptionOriginale` : `null` tant que `libelle` n'a jamais
  été modifié depuis la création, renseignée **une seule fois** à la
  première modification par Finance, jamais réécrite ensuite. Le
  Collaborateur créateur voit toujours `libelleOriginal ?? libelle`,
  jamais la version modifiée.
- Migration purement additive, aucune donnée de rattrapage (fonctionnalité
  développée et vérifiée en local avant toute mise en production, base de
  test vidée avant bascule réelle).

#### Server Actions (`treso/finance/demandes/[id]/actions.ts`)

- **`validerLignesAction(demandeId, decisions[])`** — une seule
  transaction : vérifie que la demande a au moins une ligne et est
  `EN_ATTENTE_VALIDATION` ; vérifie qu'**aucune** ligne n'est déjà décidée
  (voir le piège ci-dessous) ; vérifie que **toutes** les lignes de la
  demande sont couvertes par les décisions reçues, ni plus ni moins
  (refuse un id manquant, en trop, ou étranger à la demande) ; motif
  obligatoire pour chaque ligne `REJETEE` ; recalcule
  `Demande.montantValide` = Σ (quantite × prixUnitaire) des seules lignes
  `VALIDEE` ; appelle `calculerStatutDemande()` **sans aucune
  modification** de cette fonction ; une `HistoriqueEntry` par ligne
  décidée (`entity: "LigneDemande"`, `entityId: <ligneId>`, action
  `validation_ligne`/`rejet_ligne`).

  **Piège trouvé et corrigé pendant l'implémentation, avant toute mise en
  service** : `demande.statut !== "EN_ATTENTE_VALIDATION"` seul ne suffit
  PAS comme garde contre une seconde exécution. Si **toutes** les lignes
  sont rejetées, `montantValide` retombe à 0 et `calculerStatutDemande`
  (jamais modifiée) repasse la demande en `EN_ATTENTE_VALIDATION` — alors
  que ses lignes sont pourtant déjà toutes décidées. Sans un second
  contrôle explicite (`demande.lignes.some(l => l.statutValidation !==
  "EN_ATTENTE")` → refus), ce cas précis aurait permis à Finance de
  relancer une seconde décision sur les mêmes lignes, une forme de
  dévalidation par la bande contraire au principe "décision unique et
  complète". **Reproduit et vérifié en pratique** (demande de test à 2
  lignes, les deux rejetées → statut revenu à `EN_ATTENTE_VALIDATION`,
  `montantValide: 0`, nouvelle tentative de décision refusée avec
  "Les lignes de cette demande ont déjà été décidées.").

  **Permission : réservée au Responsable Finance UNIQUEMENT**
  (`treso.valider_demande` ET PAS `treso.approuver_validation_complete`)
  — **jamais** l'Assistant Finance, contrairement à
  `modifierLibelleLigneAction` ci-dessous. Décision confirmée après
  consultation explicite (le diagnostic initial recommandait ce choix sans
  trancher seul) : c'est une décision de VALIDATION, et l'Assistant
  Finance n'a, dans tout le reste du module, jamais aucun pouvoir de
  décision — seulement `effectuer_reglement`/`receptionner_retour`, des
  actions d'EXÉCUTION une fois la décision déjà prise par le Responsable
  (voir "Séparation stricte Responsable Finance / Assistant Finance").
  Vérifié en pratique par rejeu réseau direct : le DG (qui porte aussi
  `treso.valider_demande`) et l'Assistant Finance sont tous deux refusés.

- **`modifierLibelleLigneAction(ligneId, nouveauLibelle)`** — même pattern
  exact que `modifierDescriptionAction` (mécanique `libelleOriginal`,
  verrou `CLOTUREE` uniquement, `HistoriqueEntry` action
  `modification_libelle_ligne`). Permission **volontairement plus large**
  que la décision elle-même : `(treso.valider_demande` ET PAS
  `approuver_validation_complete) OU treso.effectuer_reglement` —
  Responsable ET Assistant Finance, jamais le DG. Modifier un libellé
  n'est jamais une décision de validation, reste donc ouvert à
  l'Assistant comme la description de la demande elle-même. Vérifié en
  pratique : l'Assistant Finance modifie un libellé avec succès, le DG
  est refusé.

- **Garde ajoutée sur les quatre anciennes actions**
  (`validerTotalementAction`/`validerPartiellementAction`/
  `validerComplementaireAction`/`rejeterReliquatAction`) : refus explicite
  dès que la demande a au moins une ligne ("Cette demande contient des
  lignes d'article : utilisez la validation ligne par ligne."), via un
  `prisma.ligneDemande.count()` ajouté en tête de chacune. Vérifié en
  pratique sur une demande à lignes (refusé) et sur la `DEPENSE_DIRECTE`
  existante (0 ligne, comportement métier préexistant inchangé —
  `validerComplementaireAction`/`rejeterReliquatAction` refusées pour
  leur raison habituelle, "reliquat déjà rejeté", jamais pour la nouvelle
  garde).

  **Point non tranché unilatéralement, signalé plutôt que décidé** :
  `rejeterDemandeAction` (rejet total AVANT toute validation) n'a
  volontairement **pas** reçu cette garde — la consigne énumérait
  explicitement les quatre actions ci-dessus, sans la mentionner. Une
  demande avec lignes reste donc, à ce stade, rejetable intégralement via
  cette action sans qu'aucune ligne ne soit individuellement décidée
  (`statutValidation` de chaque ligne resterait `EN_ATTENTE` malgré un
  statut de demande `REJETEE`) — incohérence potentielle mineure, à
  trancher explicitement si elle pose problème en pratique.

#### Interface Finance (`treso/finance/demandes/[id]`)

**`LignesValidationTable.tsx`** (nouveau, colocalisé) remplace
`ValidationActions`/le bloc reliquat dès que `demande.lignes.length > 0`,
sur toutes les branches de rendu concernées (`EN_ATTENTE_VALIDATION`,
`montantValide > 0`, et `CLOTUREE` en lecture seule pour la traçabilité) —
jamais les deux affichés à la fois pour une même demande. Détermine
lui-même son mode (interactif vs lecture seule) à partir du
`statutValidation` de chaque ligne, **jamais** de `demande.statut` seul
(voir le piège ci-dessus) :

- **Mode interactif** (au moins une ligne `EN_ATTENTE`) : par ligne,
  libellé (avec lien "Modifier" ouvrant un champ inline, même pattern
  visuel que `DescriptionEditor`, versions initiale/modifiée affichées en
  permanence dès qu'elles divergent), quantité, prix unitaire, total,
  deux boutons Valider/Rejeter (bascule de variante `Button`, pas de
  composant radio dédié dans le design system), champ motif apparaissant
  uniquement si "Rejeter" est choisi. Total "Montant qui sera validé"
  recalculé en direct côté client. Bouton unique "Enregistrer les
  décisions", désactivé tant que toutes les lignes n'ont pas de décision
  et que tous les motifs de rejet ne sont pas remplis (min 3 caractères) —
  revérifié de toute façon côté serveur.
- **Mode lecture seule** (toutes les lignes déjà décidées) : même tableau,
  badge de statut (`STATUT_LIGNE_DEMANDE_BADGE_VARIANT`, mêmes tokens
  sémantiques que `STATUT_DEMANDE_BADGE_VARIANT`) + motif si rejetée +
  auteur/date de la décision, aucun contrôle d'action. Le libellé reste
  modifiable indépendamment de l'état de décision (même verrou `CLOTUREE`
  que partout ailleurs) — modifier un libellé n'est jamais lié à la
  décision de validation elle-même.

#### Interface Collaborateur (`treso/demandes/[id]`)

Le "Tableau des articles" existant affiche désormais, par ligne, un badge
de statut (mêmes tokens que ci-dessus) et le motif en petit texte si
rejetée. **Le libellé affiché est toujours `ligne.libelleOriginal ??
ligne.libelle`** — jamais la version modifiée par Finance, même principe
que `Demande.descriptionOriginale`.

#### Historique (`DemandeHistorique.tsx`)

Les entrées `validation_ligne`/`rejet_ligne`/`modification_libelle_ligne`
portent `entity: "LigneDemande"` et `entityId: <ligneId>`, jamais
`entityId: demandeId` — le composant charge d'abord les lignes de la
demande pour les inclure dans le même historique fusionné (`OR` sur deux
familles d'entité). `modification_libelle_ligne` rejoint
`ACTIONS_GESTION_INTERNE` (même traitement que
`modification_description` : révèle l'ancien libellé, jamais montré au
Collaborateur). **`validation_ligne`/`rejet_ligne` restent volontairement
visibles** au Collaborateur, contrairement au reste de cette liste : la
Tâche 4 lui montre déjà directement, sur le tableau des articles, le
statut de décision de chaque ligne — les masquer dans l'historique créerait
une incohérence avec ce qu'il voit déjà par ailleurs.

#### Vérifications, parcours réel (comptes de test réels, rejeu réseau direct)

- Demande de test à 3 lignes : Finance valide 2 lignes et rejette la 3ᵉ
  avec motif → `montantValide` exactement égal à la somme des 2 lignes
  validées, statut `PARTIELLEMENT_VALIDEE`, 3 `HistoriqueEntry`
  (`entity: "LigneDemande"`) créées avec le bon `action`/`detail`.
- Rejet sans motif → refusé, testé par rejeu réseau direct (contournement
  du formulaire).
- Décisions incomplètes (une ligne non couverte) → refusée
  ("Toutes les lignes de la demande doivent être décidées...").
- Nouvelle tentative de décision sur des lignes déjà décidées → refusée
  ("Les lignes de cette demande ont déjà été décidées"), y compris dans
  le cas piège où le statut de la demande était revenu à
  `EN_ATTENTE_VALIDATION` (voir plus haut).
- DG et Assistant Finance refusés sur `validerLignesAction` (rejeu réseau
  direct) ; Assistant Finance autorisé sur `modifierLibelleLigneAction`,
  DG refusé.
- Collaborateur : badges corrects (y compris sur la demande où toutes les
  lignes ont été rejetées), motif affiché, libellé toujours original même
  après modification par Finance (0 occurrence de la version modifiée
  dans la page rendue), `modification_libelle_ligne` absente de son
  historique alors qu'elle apparaît dans celui de Finance.
- `DEPENSE_DIRECTE` existante (0 ligne) : `validerComplementaireAction`/
  `rejeterReliquatAction` refusées pour leur raison métier préexistante
  (reliquat déjà rejeté), jamais pour la nouvelle garde — confirme que le
  comportement des demandes sans ligne est resté inchangé.
- Un règlement (mode Banque) créé et confirmé sur la demande partiellement
  validée par lignes fonctionne normalement (`peutEffectuerReglement`/
  `getResteARegler` lisent `montantValide`, jamais les lignes
  directement) ; reçu PDF généré avec succès. Dashboard Finance,
  reporting, export Excel (12 feuilles) et écran "À décaisser" tous
  vérifiés fonctionnels sans aucune modification de leur code.
- Nettoyage complet après vérification : demandes de test, leurs lignes,
  `HistoriqueEntry` et l'unique règlement (mode Banque, donc zéro écriture
  `JournalCaisse` à annuler) supprimés ; solde de caisse revérifié
  identique avant/après (4 490 000 FCFA) ; base revenue à ses 7 demandes
  d'origine. Route de diagnostic temporaire et scripts `scratch-*.ts`
  supprimés après usage.
- `tsc --noEmit` et `next build` (66 routes) passent sans erreur avant
  nettoyage ; `next build` revérifié après nettoyage (65 routes, la route
  de diagnostic disparue).

**Piège d'environnement rencontré et corrigé, sans lien avec le code
métier** : le serveur `next dev` déjà en cours d'exécution pour cette
session avait chargé le Prisma Client généré **avant** la migration de
cette tâche (le singleton `globalForPrisma.prisma`, conservé sur
`globalThis` pour survivre au hot-reload, ne réimporte pas spontanément
un client Prisma régénéré sur disque) — les nouveaux champs de
`LigneDemande` étaient silencieusement absents des résultats de requête
malgré une base de données à jour, provoquant un faux positif ("lignes
déjà décidées" sur des lignes réellement `EN_ATTENTE`). Diagnostiqué par
une route de debug dédiée comparant la lecture Prisma vue par le serveur
et une lecture directe en script ; corrigé par un redémarrage du serveur
de dev (aucune conséquence en production, où `next build`/`next start`
repartent toujours d'un process neuf après `prisma generate`).

#### Bug signalé — "l'interaction se bloque après avoir cliqué Rejeter"

Signalement : sur `LignesValidationTable.tsx`, cliquer "Rejeter" affiche
bien le champ motif, mais ensuite "l'interaction se bloque" (saisir le
motif, ou "Enregistrer les décisions" semble ne plus réagir) — alors que
"Valider" sur toutes les lignes fonctionne normalement.

**Diagnostic fait avec une vraie interaction navigateur, pas seulement une
relecture de code** (voir méthodologie ci-dessous) : l'état React et la
logique de décision (`decisions`, `toutesDecidees`, `motifsValides`,
`peutEnregistrer`) se sont révélés **corrects** — taper un motif, y
compris caractère par caractère à vitesse réelle, met bien à jour la
valeur du champ, recalcule bien "Montant qui sera validé" en direct, et
active bien "Enregistrer les décisions" dès que toutes les lignes ont une
décision valide. **Cause réelle trouvée** : une fois qu'au moins une ligne
est "Rejeter" avec un motif de MOINS de 3 caractères, le bouton reste
CORRECTEMENT désactivé (comportement voulu) — mais **rien sur l'écran
n'expliquait pourquoi** : aucun message d'erreur sur le champ motif,
aucune indication près du bouton. Un test avec un motif volontairement
court ("na", 2 caractères) reproduit exactement la perception de blocage
signalée, sans qu'aucune ligne de code ne soit réellement en tort — un
défaut d'ergonomie (absence de retour), pas un bug de logique.

**Corrigé** (`LignesValidationTable.tsx`) : le champ motif reçoit
désormais une erreur inline ("3 caractères minimum.", même prop `error`
que partout ailleurs dans le design system) dès qu'il est non vide mais
trop court ; un message explicatif apparaît aussi juste au-dessus du
bouton "Enregistrer les décisions" tant qu'il reste désactivé pour une
raison de complétude (`raisonBlocage` : "Chaque ligne doit avoir une
décision..." ou "Un motif de rejet d'au moins 3 caractères est
requis..."), même principe que le message de permission
("Votre rôle ne permet pas...") déjà présent juste à côté.

**Méthodologie de diagnostic** (aucun outil de navigateur/test visuel
n'existait jusqu'ici dans ce projet — voir les nombreuses mentions
"aucune capture d'écran... outil non disponible dans cet environnement"
ailleurs dans ce document) : `vitest` + `@testing-library/react` +
`jsdom` installés **temporairement** (`npm install --no-save`, jamais
ajoutés à `package.json`) pour un premier test d'interaction isolé
(frappe clavier réelle simulée sur le composant seul, zéro erreur trouvée)
— insuffisant pour conclure avec certitude sur un bug qui pourrait être
spécifique à Next.js/au navigateur réel. **`playwright` installé de la
même façon** (chromium déjà partiellement en cache sur la machine,
complété par téléchargement), pour piloter un **vrai Chromium headless**
contre le VRAI serveur `next dev` déjà lancé, avec de vraies sessions
authentifiées (Collaborateur crée une demande à plusieurs lignes via le
vrai formulaire, Finance ouvre l'écran réel, clique réellement sur les
boutons, tape réellement au clavier) — plusieurs scénarios rejoués
(ordre Rejeter d'abord/Valider d'abord, motif à exactement 3 caractères,
frappe sans délai, 3 lignes avec décisions mixtes), avec capture de la
console navigateur (`page.on("console")`/`page.on("pageerror")`) à
chaque étape. Tous les devDependencies et scripts de test ont été
supprimés après usage (jamais ajoutés à `package.json`/au lockfile,
`npm uninstall --no-save` de retour à l'identique) — même rigueur que les
scripts `scratch-*.ts` déjà utilisés côté backend.

**Point non lié à cette tâche, observé et non corrigé** : un avertissement
d'hydratation React (`style={{caret-color:"transparent"}}` sur le champ
cache `demandeId` de `CategorisationForm.tsx`) est apparu de façon
intermittente pendant les tests navigateur — jamais bloquant (les
scénarios aboutissaient malgré tout), non reproductible de façon fiable,
et sans rapport avec `LignesValidationTable`. Signalé par transparence,
non creusé davantage (hors périmètre de cette tâche).

**Donnée réelle trouvée dans la base de dev partagée pendant la
vérification, non touchée** : une demande "DEPENSE GROUPE" (référence
attribuée automatiquement lors de la vérification, 4 lignes, catégorisée,
intégralement validée) portait un horodatage du jour même de cette tâche
— vraisemblablement le propre test manuel de l'utilisateur avant de
signaler ce bug. Laissée telle quelle (pas une donnée créée par les
scripts de cette tâche), conformément au principe "ne jamais supprimer
une donnée non reconnue sans clarification".

#### Bug trouvé et corrigé — demande à lignes mixtes bloquée définitivement dans "Demandes en attente"

Signalement : `DEM-2026-000009` (2 lignes, l'une validée à 12 000 FCFA,
l'autre rejetée) restait visible dans "Demandes en attente de validation"
sans plus aucune action possible dessus, ni validation ni clôture, alors
même que son montant validé était déjà intégralement réglé et régularisé
(règlement Caisse confirmé, retour réceptionné, solde à régulariser à 0).

**Diagnostic fait en base ET en pratique (compte Finance réel), pas
supposé** :
- Ses 2 `LigneDemande` étaient déjà TOUTES décidées
  (`statutValidation`: `VALIDEE`/`REJETEE`, `decideAt` renseignée) —
  `validerLignesAction` avait donc déjà fait son travail correctement,
  `montantValide` (12 000) correspondant exactement à la somme des lignes
  `VALIDEE`. Aucune donnée incohérente : c'est un vrai bug de code, pas
  une donnée de test à corriger.
- `demande.statut = "PARTIELLEMENT_VALIDEE"` (cohérent :
  `montantValide < montant`, `calculerStatutDemande` jamais modifiée).
- **Cause exacte** : `DEMANDES_EN_ATTENTE_VALIDATION_WHERE` (`tresorerie.ts`,
  utilisée par `/treso/finance/demandes` ET le compteur du dashboard)
  traite `PARTIELLEMENT_VALIDEE` comme "il reste toujours une décision à
  prendre" — vrai pour l'ANCIEN modèle par montant global (reliquat), FAUX
  pour une demande AVEC lignes une fois que `validerLignesAction` les a
  TOUTES décidées en un seul geste (jamais de reliquat par ligne, jamais de
  dévalidation, voir "Validation ligne par ligne" ci-dessus) : le
  caractère partiel devient alors définitif, exactement comme un reliquat
  explicitement rejeté (`reliquatRejete`, déjà exclu par ce même filtre)
  — mais ce deuxième cas n'avait jamais été couvert lors de l'introduction
  de la validation ligne par ligne.
- **Même bug, deuxième symptôme** : `STATUTS_VALIDATION_COMPLETE` (gate de
  `cloturerDemandeAction` ET de l'affichage de la section "Clôture" sur
  `treso/finance/demandes/[id]/page.tsx`) ne contient que les statuts
  atteignables quand `montantValide === montant` — jamais
  `PARTIELLEMENT_VALIDEE`. Une demande à lignes mixtes ne pouvait donc
  JAMAIS être clôturée, quel que soit l'avancement réel de son règlement.
  Reproduit en pratique : 0 bouton "Valider" et 0 bouton "Clôturer" sur
  l'écran de détail, alors que Règlement/Régularisation affichaient déjà
  "Reste à régler : 0 FCFA"/"Solde à régulariser : 0 FCFA".

**Corrigé** (`backend/src/tresorerie.ts`, nouvelle fonction
`lignesToutesDecidees(lignes)` — `true` si la demande a des lignes ET
qu'aucune n'est plus `EN_ATTENTE`, équivalent pour le modèle "ligne par
ligne" de `STATUTS_VALIDATION_COMPLETE` pour l'ancien modèle) :
- `DEMANDES_EN_ATTENTE_VALIDATION_WHERE` restructurée en `OR` : une
  demande SANS ligne suit l'ancienne règle inchangée ; une demande AVEC
  lignes ne compte comme "en attente" que si AU MOINS une ligne est
  encore `EN_ATTENTE` — couvre aussi, par construction, le cas où TOUTES
  les lignes seraient rejetées (`montantValide = 0`, `statut` retombant à
  `EN_ATTENTE_VALIDATION` — piège déjà documenté dans "Validation ligne
  par ligne").
- `cloturerDemandeAction` (`treso/finance/demandes/[id]/actions.ts`) et
  la condition d'affichage de la section "Clôture" sur `page.tsx` :
  `STATUTS_VALIDATION_COMPLETE.includes(demande.statut) ||
  lignesToutesDecidees(demande.lignes)` — une seule condition ajoutée aux
  deux endroits, jamais dupliquée sous une forme divergente.
- **Point signalé, volontairement NON traité (hors périmètre du
  signalement)** : le cas symétrique "TOUTES les lignes rejetées" (statut
  reste `EN_ATTENTE_VALIDATION`, `montantValide = 0`) sort désormais
  correctement de "Demandes en attente de validation" grâce au fix
  ci-dessus, mais reste volontairement **non rendu clôturable** — aucune
  demande de test dans cet état n'existe actuellement (voir vérification
  ci-dessous), et la question "une demande où rien n'a été validé
  doit-elle être clôturée, ou plutôt migrer vers `REJETEE`, l'état
  terminal déjà utilisé pour un rejet total ?" est une vraie décision
  produit distincte, jamais tranchée seule ici.

**Vérifications, parcours réel (comptes de test réels, jusqu'à la
clôture effective)** :
- `DEM-2026-000009` confirmée absente de "Demandes en attente de
  validation" après le correctif (recoupé aussi directement contre
  `DEMANDES_EN_ATTENTE_VALIDATION_WHERE`, requête vide).
- Bouton de clôture toujours invisible tant que le DG n'avait pas
  approuvé (comportement inchangé, verrou indépendant) ; DG approuve la
  validation complète via l'écran réel → `validationCompleteParDG: true`
  confirmé en base, statut de la demande inchangé (déverrouillage
  seulement, comme documenté dans "Vérification de la règle de clôture à
  double validation").
- "Clôturer totalement"/"Clôturer partiellement" apparaissent alors sur
  l'écran Finance → clôture totale confirmée via le vrai parcours
  (bouton → confirmation) → `statut: CLOTUREE` vérifié en base. La
  demande progresse désormais normalement, jusqu'à son terme réel.
- **Sanity check inverse** : une demande fraîchement créée avec une ligne
  encore `EN_ATTENTE` (aucune décision) continue d'apparaître dans le
  filtre — le correctif n'exclut que les demandes dont TOUTES les lignes
  sont décidées, jamais les demandes réellement en attente.
- Scan exhaustif de toutes les demandes à lignes de la base de dev
  partagée (9 au total) : `DEM-2026-000009` était la SEULE dans cet état
  incohérent — aucune autre demande de test à corriger.
- `tsc --noEmit`, `eslint` et `next build` (66 routes) passent sans
  erreur.

### Catégorisation par ligne + allocation budgétaire explicite par règlement

Besoin : une demande à plusieurs lignes (ex: "Transport" et "Matériel")
doit pouvoir recevoir une Catégorie/Objet **différente par ligne** — avant
cette tâche, une seule catégorisation s'appliquait à toute la demande,
empêchant de distinguer les natures de dépense d'une même demande. Même
découpage que "Validation ligne par ligne" : `DEPENSE_DIRECTE` (0 ligne)
garde sa catégorisation au niveau de la demande, inchangée ; `STANDARD`
(≥1 ligne) passe à une catégorisation par ligne.

**Option 2 du diagnostic préalable retenue pour le budget : allocation
EXPLICITE, jamais un apportionnement proportionnel calculé.** Chaque
Catégorie garde un budget strictement indépendant ; un règlement touchant
plusieurs catégories exige que Finance répartisse elle-même, explicitement,
le montant entre elles.

#### Schéma

- **`LigneDemande.categorieId`/`objetId`** (nullables, mêmes relations que
  sur `Demande`) — modifiables UNIQUEMENT tant que
  `ligne.statutValidation === "EN_ATTENTE"` (`categoriserLigneAction`
  refuse sinon) : relit la règle impérative "Catégorie/objet modifiables
  uniquement avant validation" à l'échelle de la LIGNE, pas de la demande
  entière. `Demande.categorieId`/`objetId` restent, eux, l'unique
  mécanisme pour `DEPENSE_DIRECTE` (jamais renseignés pour une
  `STANDARD` désormais).
- **`ReglementCategorieAllocation`** (`{ id, reglementId, categorieId,
  montant }`, `@@unique([reglementId, categorieId])`) — une ligne par
  Catégorie concernée par un règlement. **Toujours au moins une
  allocation** dès qu'un règlement porte sur une demande catégorisée
  (même une seule catégorie en crée une, à 100%, de façon transparente) ;
  la somme des `montant` de ses allocations égale TOUJOURS exactement
  `Reglement.montant`, revérifié côté serveur à chaque écriture. Migration
  purement additive (`20260922104612_categorisation_par_ligne_allocation_budgetaire`),
  aucune donnée de rattrapage (développée et vérifiée en local, base de
  test vidée avant bascule réelle).

#### Server Actions

- **`categoriserLigneAction(ligneId, categorieId, objetId)`**
  (`treso/finance/demandes/[id]/actions.ts`) — mirroir exact de
  `modifierLibelleLigneAction` : même permission
  (`treso.categoriser_demande`, inchangée), réutilise
  `creerCategorieInlineAction`/`creerObjetInlineAction` telles quelles (la
  création à la volée ne connaît pas la notion de ligne). Garde
  `ligne.statutValidation === "EN_ATTENTE"`, jamais le statut de la
  demande.
- **`categoriserDemandeAction`** reçoit le même gate
  `demande.lignes.length === 0` que les quatre actions de validation par
  montant — réservée désormais aux `DEPENSE_DIRECTE`.
- **`getMontantConsommeCategorie(categorieId)`** — **réécrite entièrement**,
  reste l'UNIQUE source de vérité (contrôle bloquant, aperçu
  `CategorisationForm`/`LignesValidationTable`, dashboard
  `getTopCategoriesBudget`, `getReportingSuiviBudgetaire` — aucun de ces
  appelants n'a de logique parallèle) : somme des
  `ReglementCategorieAllocation.montant` de cette catégorie dont le
  `Reglement` est confirmé et non annulé, au lieu de sommer directement
  les règlements par `Demande.categorieId`.

#### Règlement : allocation explicite par catégorie

`getCategoriesConcerneesDemande(demandeId)` (`tresorerie.ts`) détermine les
catégories distinctes concernées : lignes `VALIDEE` (uniquement — une
ligne encore `EN_ATTENTE`/`REJETEE` ne représente rien à régler) pour
`STANDARD`, `Demande.categorieId` unique pour `DEPENSE_DIRECTE`. Une ligne
`VALIDEE` sans catégorie n'ajoute rien à cette liste (aucune limite ne
s'applique à une portion non catégorisée, même principe qu'avant).

- **0 ou 1 catégorie concernée (le cas le plus fréquent, toute
  `DEPENSE_DIRECTE` incluse) : AUCUN changement visible pour Finance** —
  un seul champ montant comme avant cette tâche. `construireAllocations`
  (`reglementActions.ts`, partagée par création ET modification) crée
  automatiquement UNE allocation à 100% (ou aucune si 0 catégorie), de
  façon transparente.
- **≥ 2 catégories concernées** — `ReglementForm`/`ReglementRow` (édition)
  affichent, via `AllocationCategorieFields.tsx`, un champ de montant PAR
  CATÉGORIE (nommés `alloc_<categorieId>`, mêmes noms côté client et
  serveur), chacun avec un aperçu du budget restant (réutilise
  `getMontantConsommeCategorie`, jamais recalculé au changement de
  valeur — même convention que `BudgetCategorieApercu`). Validation
  stricte, client ET serveur (`construireAllocations`, comparaison en
  centimes entiers) : la somme doit égaler EXACTEMENT le montant total,
  refusée sinon.
- **`confirmerReglementAction`** — pour CHAQUE allocation du règlement,
  vérifie indépendamment `budgetAlloue(categorieId) −
  getMontantConsommeCategorie(categorieId) >= montant de cette
  allocation`. **Si UNE seule catégorie échoue, refuse la confirmation
  ENTIÈRE** (jamais de confirmation partielle — le contrôle s'exécute
  entièrement AVANT toute écriture, donc une catégorie saine n'est jamais
  touchée par le refus d'une autre) — message listant PRÉCISÉMENT chaque
  catégorie en dépassement et le montant alloué/restant. Vérifié en
  pratique : refus nommant uniquement la catégorie fautive, l'autre
  catégorie garde sa consommation exacte d'avant la tentative (aucun
  décompte fantôme).
- **Annulation** — aucune modification nécessaire : `getMontantConsommeCategorie`
  filtre déjà `reglement.estConfirme: true, estAnnule: false`, donc les
  allocations d'un règlement annulé cessent automatiquement de compter.
  Vérifié en pratique (règlement multi-catégorie confirmé puis annulé →
  les deux budgets redeviennent exactement ce qu'ils étaient avant ce
  règlement).
- **Reçu PDF** (`ReceiptDocument.tsx`) — si le règlement a plusieurs
  allocations, remplace les lignes "Catégorie"/"Objet" par une répartition
  ("Catégorie (X) : montant" par ligne) ; une seule allocation garde le
  rendu exact d'avant (pour `STANDARD`, la catégorie vient désormais de
  l'allocation elle-même plutôt que de `Demande.categorie`, toujours
  `null` pour ce type ; `objetLabel` reste `null` pour `STANDARD` — un
  règlement peut couvrir plusieurs lignes/objets d'une même catégorie,
  aucun "objet unique" n'existe plus à ce niveau).
- **Bon de caisse — DÉLIBÉRÉMENT non modifié** : déjà documenté comme
  "volontairement minimaliste", n'affiche jamais la catégorie ni le
  montant demandé/validé — y ajouter une répartition aurait contredit ce
  principe existant sans apporter de valeur à un document pensé pour
  rester minimal.
- **Export "Règlements"** — nouvelle colonne "Répartition par catégorie",
  vide pour un règlement à une seule catégorie (rendu inchangé, cette
  feuille n'avait jamais affiché de catégorie), renseignée pour un
  règlement multi-catégorie.

#### Reporting (`getReportingRows`/`getReportingFondsRemis`/`getReportingDemandesDetail`)

**"Unité comptable"** (`getUnitesComptables`, `reporting.ts`) — abstraction
qui unifie `DEPENSE_DIRECTE` (une unité = la demande entière, comportement
strictement inchangé) et `STANDARD` (une unité par LIGNE, chacune dans le
bucket de SA PROPRE catégorie/objet avec SON PROPRE montant), pour que le
bucketing Catégorie×Objet n'ait qu'un seul chemin de code.

- **"Demandé"/"Validé" par unité : exacts**, dérivés directement de
  `quantite × prixUnitaire` de la ligne (et de son `statutValidation`).
- **"Réglé"/"Réglé Caisse"/"Réglé Banque" : exacts** — dérivés de
  `ReglementCategorieAllocation`, jamais estimés. **Limite assumée et
  documentée dans le code** : une allocation ne descend qu'au niveau
  Catégorie, jamais Objet (le budget lui-même n'existe qu'à ce niveau) —
  si une demande a plusieurs lignes de MÊME catégorie mais d'Objets
  différents, chaque ligne Objet affiche le total "Réglé" de LA CATÉGORIE
  ENTIÈRE (la donnée la plus précise réellement disponible), avec un
  garde-fou (`demandeCategorieDejaComptee`) empêchant qu'une même
  (demande, catégorie) ne soit comptée deux fois dans les totaux agrégés.
- **`getReportingFondsRemis`** : `montantRemis` (Caisse) suit exactement le
  même principe (exact, par catégorie). **`depensesDeclarees`/
  `retoursRecus`, en revanche, n'ont AUCUNE dimension Catégorie dans le
  modèle de données** (un `RetourCaisse`/une `DepenseLigne` se rattachent
  à un `Reglement`, jamais à une Catégorie) — **seule estimation
  introduite par cette tâche** : répartie au prorata de la part de
  `montantRemis` que représente chaque catégorie dans le total remis de LA
  MÊME demande (ratio = 100% pour `DEPENSE_DIRECTE` ou toute `STANDARD`
  n'ayant qu'une seule catégorie concernée — comportement donc strictement
  inchangé dans ces deux cas très majoritaires). **Point signalé,
  non tranché unilatéralement** : accepter cette approximation pour ces
  deux seules colonnes, plutôt que de faire porter une Catégorie aux
  `DepenseLigne`/`RetourCaisse` eux-mêmes (changement de bien plus grande
  ampleur, hors périmètre de cette tâche).
- **`getReportingDemandesDetail`** (feuille Excel "Demandes") : une ligne
  = une ligne d'article pour `STANDARD` (nouvelle colonne "Ligne
  d'article"), une ligne = une demande pour `DEPENSE_DIRECTE`.
- **`getDemandesFiltrees`** — le filtre `categorieId`/`objetId` matche
  désormais `Demande.categorieId`/`objetId` OU `lignes.some({ categorieId,
  objetId })` (combiné via `AND: [...clauses]` explicite plutôt que deux
  propriétés `OR` dupliquées, impossibles dans le même objet littéral).
- Colonne "Nb. demandes" renommée **"Nb. lignes/demandes"** (écran +
  export) : compte désormais des LIGNES pour `STANDARD`, des demandes pour
  `DEPENSE_DIRECTE` — l'ancien intitulé aurait été trompeur.

#### Suppression de Catégorie/Objet

`supprimerCategorieAction`/`supprimerObjetAction` (`admin/categories/actions.ts`)
bloquent désormais aussi si `LigneDemande.count({ categorieId/objetId }) >
0`, en plus du contrôle existant sur `Demande` (qui ne concerne plus que
les `DEPENSE_DIRECTE`). Vérifié en pratique par rejeu réseau direct :
tentative de suppression d'une Catégorie/d'un Objet utilisé par une ligne
→ refusée, message listant précisément objets/demandes/lignes/budget en
cause.

#### Interface Finance — fusion dans le tableau de lignes

Pour les demandes `STANDARD`, la sélection Catégorie/Objet est fusionnée
directement dans `LignesValidationTable.tsx` (colonne "Catégorie / Objet"
par ligne, `LigneCategorisationCell` — mêmes Select en cascade, même
création à la volée, même aperçu de budget que `CategorisationForm.tsx`,
dont `BudgetCategorieApercu` est réutilisée telle quelle) plutôt qu'un
écran séparé. `CategorisationForm.tsx` reste utilisé tel quel UNIQUEMENT
pour les `DEPENSE_DIRECTE` — **le résumé demande-entière
(`CategorisationSummary`) a dû être explicitement masqué pour les
`STANDARD` dans les branches CLOTUREE et "montant validé > 0" de
`page.tsx`** (bug trouvé pendant la vérification : affichait à tort
"Non catégorisée" au niveau demande alors que ses lignes l'étaient
individuellement — corrigé).

Verrouillée dès que `ligne.statutValidation !== "EN_ATTENTE"` (comme côté
serveur) : l'éditeur ne s'affiche jamais pour une ligne déjà décidée, texte
en lecture seule uniquement.

#### Historique

`ACTION_LABELS` (`DemandeHistorique.tsx`) reçoit `categorisation_ligne`
(bug trouvé pendant la vérification : l'action s'affichait en clair, sans
libellé humanisé — corrigé) — rejoint `ACTIONS_GESTION_INTERNE` (même
principe que `CATEGORISER`/`modification_libelle_ligne` : la Catégorie/
l'Objet d'une ligne ne sont jamais montrés au Collaborateur, même
indirectement).

#### Vérifications, parcours réel + rejeu réseau (comptes de test réels)

- Demande à 2 lignes (Transport 60 000 FCFA catégorisé "Déplacements",
  Matériel 40 000 FCFA catégorisé "ACHat", budget de 30 000 FCFA
  temporairement posé sur "ACHat" pour le test) — catégorisation par ligne
  réussie via l'écran réel, les deux lignes validées (`montantValide` =
  100 000 FCFA).
- Règlement 1 (50 000 FCFA, répartition explicite Déplacements 30 000 /
  ACHat 20 000, budgets suffisants) → créé puis confirmé avec succès ;
  `getMontantConsommeCategorie` recoupé en base : ACHat = 20 000, Déplacements
  = 30 000 (exact, aucune estimation).
- Règlement 2 (50 000 FCFA restants, répartition Déplacements 20 000 / ACHat
  30 000 — ACHat atteindrait 20 000 + 30 000 = 50 000 > 30 000 de budget)
  → confirmation **refusée en entier**, message : `Ce règlement dépasse le
  budget disponible pour : « ACHat » (30 000 FCFA alloués, 10 000 FCFA
  restants) — confirmation refusée pour l'ensemble du règlement.`
  Recoupé en base : règlement resté `estConfirme: false`, ACHat toujours à
  20 000, **Déplacements toujours à 30 000 (totalement inaffecté)** —
  aucun décompte fantôme.
- Finance ajuste la répartition du brouillon (Déplacements 40 000 / ACHat
  10 000 — ACHat atteindrait exactement 30 000, la limite) → confirmation
  acceptée. Recoupé en base : ACHat = 30 000 (exactement le budget),
  Déplacements = 70 000.
- Annulation du règlement 2 (multi-catégorie, confirmé) → recoupé en base :
  ACHat revenu à 20 000, Déplacements revenu à 30 000 (les deux budgets
  redevenus disponibles, exactement l'état d'avant ce règlement).
- Suppression de la Catégorie "ACHat" et de l'Objet "materiel" (tous deux
  utilisés par une ligne) → refusées toutes les deux, message mentionnant
  explicitement "ligne(s) d'article" en plus des demandes/objets déjà
  comptés.
- Export Excel recoupé ligne par ligne : feuille "Demandes" montre bien 2
  lignes distinctes pour cette demande (une par ligne d'article, catégorie
  propre à chacune) ; feuille "Reporting" montre "ACHat"/"materiel" et
  "Déplacements"/"Transport" comme deux buckets séparés avec leurs propres
  colonnes Demandé/Validé/Réglé exactes ; feuille "Règlements" montre la
  répartition uniquement pour le règlement multi-catégorie, vide pour tous
  les règlements mono-catégorie préexistants (rendu inchangé) — et exclut
  correctement le règlement annulé de tous les totaux.
- Collaborateur : `grep` sur son propre écran de demande confirme zéro
  occurrence des catégories/objets utilisés ("Déplacements"/"ACHat"/
  "materiel" absents), y compris dans l'historique.
- Reçu PDF généré avec succès pour le règlement multi-catégorie ET pour un
  règlement mono-catégorie préexistant (aucune régression) — contenu texte
  non vérifiable dans cet environnement (pas d'extracteur PDF disponible),
  vérifié par relecture du code conditionnel (`route.tsx`).
- Aucune régression : dashboard Finance, écran de reporting, "À décaisser"
  tous chargés avec succès après les changements ; `JournalCaisse`/solde
  de caisse inchangés (tous les règlements de test en mode Banque,
  vérifié explicitement) ; `RegularisationSummary` affichée normalement
  sur l'écran de la demande de test.
- Nettoyage complet : demande de test, ses lignes, ses 2 règlements, leurs
  4 allocations et leur historique supprimés ; budget de "ACHat" restauré
  à `null` (illimité, son état d'origine) ; base revenue à ses 8 demandes
  (7 + la demande "DEPENSE GROUPE" du diagnostic précédent, non touchée).
- `tsc --noEmit` et `next build` (65 routes) passent sans erreur avant et
  après nettoyage.

#### Refonte visuelle en cartes + budget par ligne en temps réel

Suite directe de la fusion ci-dessus : le tableau HTML brut de
`LignesValidationTable.tsx` (défilement horizontal, colonnes serrées,
liens texte bleu plats) a été remplacé par une présentation en **cartes
empilées**, une par `LigneDemande` — plus aucun `<table>` dans ce
composant.

- **`LigneCard`** (remplace l'ancien `LigneRow`) — même classe de survol
  que `FinanceActionCard`/le reste du portail
  (`card-shadow-hover ... motion-safe:hover:-translate-y-0.5`, la seule
  technique qui fonctionne réellement dans ce projet, voir "Refonte
  visuelle du dashboard Finance" : `hover:shadow-elevated-lg` ne compile
  pas en Tailwind v4 ici). En-tête de carte : libellé mis en valeur à
  gauche (avec "Modifier" en pastille discrète, icône crayon, plus un lien
  texte bleu isolé) et le Total de la ligne à droite, en grand
  (`text-xl font-black tabular-nums`). Corps : Quantité × Prix unitaire en
  une seule ligne secondaire, petite taille, sous le libellé — ne
  concurrence plus visuellement le montant. Sous un séparateur
  (`border-t`), deux zones côte à côte (`grid sm:grid-cols-2`) : bloc
  Catégorie/Objet (badge + `LigneCategorisationCell`) et bloc Décision
  (boutons Valider/Rejeter, ou badge de statut si déjà décidée) — jamais
  de défilement horizontal requis, les deux blocs s'empilent
  naturellement sous `sm`.
- Le total courant "Montant qui sera validé : X FCFA" et le message d'aide
  sous "Enregistrer les décisions" (logique de `LignesValidationTable`
  elle-même : `decisions`/`toutesDecidees`/`motifsValides`/
  `peutEnregistrer`) sont restés **strictement inchangés** — seule la
  présentation de chaque ligne individuelle a changé.
- **`LigneBudgetApercu`** (nouveau) — affiche côte à côte le montant DE
  LA LIGNE (`quantite × prixUnitaire`, jamais un autre montant) et
  `BudgetCategorieApercu` (réutilisé tel quel depuis
  `CategorisationForm.tsx`, jamais recalculé séparément — même fonction
  que le contrôle bloquant du règlement et l'aperçu de
  `CategorisationForm`) pour la catégorie actuellement sélectionnée sur
  cette ligne précise. Rendu à deux endroits dans
  `LigneCategorisationCell` : une fois en lecture seule sous le badge
  (catégorie déjà assignée, éditeur fermé) et une fois **à l'intérieur du
  panneau d'édition ouvert**, keyé sur l'état local du `Select` (pas sur
  `ligne.categorieId`, qui ne change qu'après enregistrement) — change
  donc instantanément, sans requête réseau ni rechargement, dès que
  Finance sélectionne une autre catégorie dans la liste déroulante, en
  réutilisant le même tableau `budgetParCategorie` déjà chargé une seule
  fois par la page (même convention que l'aperçu de
  `CategorisationForm` : jamais recalculé au changement de `Select` côté
  client).
- Purement informatif, comme documenté pour `CategorisationForm` : aucun
  blocage ici, le contrôle bloquant réel reste exclusivement dans
  `confirmerReglementAction`.

**Vérifications, parcours réel (Playwright, comptes de test), desktop
(1280px) et mobile (390px) :**
- Zéro `<table>` restant, zéro défilement horizontal nécessaire aux deux
  largeurs pour lire une ligne complète (libellé, montant, catégorie,
  décision) — confirmé par inspection du DOM rendu, pas seulement par
  relecture de code.
- Sélection d'une catégorie sur une ligne encore non catégorisée →
  `LigneBudgetApercu` apparaît immédiatement dans le panneau d'édition,
  montant de la ligne et budget alloué/consommé/restant exacts, recoupés
  par une requête directe en base sur la même catégorie.
- Changement de catégorie sur la même ligne, éditeur toujours ouvert →
  l'aperçu bascule instantanément sur les chiffres de la nouvelle
  catégorie (y compris le cas "Aucun budget défini" pour une catégorie
  sans `budgetAlloue`), sans rechargement de page.
- Rechargement complet de la page sur une ligne déjà catégorisée mais pas
  encore décidée → l'aperçu réapparaît correctement en lecture seule avec
  les mêmes chiffres (vérifié avec des locators DOM précis après un
  faux-négatif initial dû à `innerText` sur un `<select>`, qui inclut le
  texte de toutes les `<option>`, pas seulement celle sélectionnée — sans
  rapport avec un bug applicatif, corrigé côté script de vérification
  uniquement).
- Deux lignes d'une même demande catégorisées différemment → chacune
  affiche exclusivement le budget de SA PROPRE catégorie (recoupé en
  base), jamais mélangé.
- Aucune régression : une ligne validée, une autre rejetée avec motif,
  "Enregistrer les décisions" correctement activé et fonctionnel ; le
  contrôle bloquant de `confirmerReglementAction` (allocation explicite,
  refus atomique multi-catégorie) inchangé et revérifié fonctionnel.
- `tsc --noEmit`, `eslint` et `next build` (65 routes) passent sans
  erreur.

### Catégorisation Finance : jamais de redirection après succès

`CategorisationForm.tsx` (`/treso/finance/demandes/[id]`) **reste toujours
sur l'écran de traitement** après un enregistrement réussi — jamais de
`router.push` vers la liste. `categoriserDemandeAction` ne change jamais
`statut` (la demande reste `EN_ATTENTE_VALIDATION`) : le `revalidatePath`
qu'elle appelle suffit à réafficher ce même formulaire, désormais
pré-rempli avec la catégorie/l'objet qui viennent d'être enregistrés, avec
`ValidationActions` toujours visible juste en dessous sur la même page —
Finance peut enchaîner catégoriser puis valider sans changer d'écran.

### Description du besoin modifiable avec traçabilité permanente

**Renommée depuis "Libellé de demande modifiable..."** — voir "Correction :
le bon champ était déjà ciblé" plus bas : l'ancien titre, utilisant le mot
"libellé", entretenait une confusion avec le catalogue Catégorie/Objet
(dont les entrées portent elles-mêmes un "libellé"/`label`). Le champ
concerné a toujours été, et reste, `Demande.description` — jamais un champ
d'`Objet`.

La "Description du besoin" (`Demande.description`, le motif écrit par le
collaborateur créateur à la création de sa demande) devient modifiable par
le Responsable Finance ET l'Assistant Finance, avec les deux versions
(initiale/courante) TOUJOURS visibles côte à côte dès qu'elles divergent —
jamais un remplacement silencieux, jamais besoin de cliquer pour voir
l'ancienne version.

**Mécanisme retenu : un champ simple (`Demande.descriptionOriginale`),
pas une table d'historique dédiée** — `descriptionOriginale` (`String?`,
migration `20260921135917_demande_description_originale`) reste `null`
tant que `description` n'a jamais été modifiée depuis la création (elle
fait alors office des deux versions à la fois) ; à la TOUTE PREMIÈRE
modification, `descriptionOriginale` est renseignée une seule fois
(`?? demande.description`, jamais réécrite ensuite même après une
deuxième/troisième modification) — `description` reste la version
COURANTE, modifiable autant de fois que nécessaire. Garde donc "version
initiale" et "version actuelle" en permanence, jamais chaque étape
intermédiaire (voir la tâche : "pas nécessairement chaque version
intermédiaire").

**Chaque modification est malgré tout tracée dans `HistoriqueEntry`**
(action `modification_description`, ancienne valeur dans `detail`) — pour
l'audit complet, cohérent avec la règle impérative du projet ("toute
opération importante historisée"), même si l'écran lui-même n'affiche que
les deux bornes.

- **`modifierDescriptionAction`** (`treso/finance/demandes/[id]/actions.ts`)
  — verrouillée une fois `CLOTUREE`, même principe que le reste du module.
  **Conflit de spécification rencontré et résolu avec le même schéma déjà
  validé pour "Restreindre 'Déléguer des accès'"** : la demande nommait
  `treso.valider_demande` OU `treso.effectuer_reglement`, mais
  `treso.valider_demande` seule n'exclut PAS le DG (qui la possède aussi).
  Garde retenue : **(`treso.valider_demande` ET PAS
  `treso.approuver_validation_complete`) OU `treso.effectuer_reglement`**
  — couvre Responsable Finance et Assistant Finance, exclut le DG et le
  Collaborateur, sans comparaison de nom de rôle. Repéré en pratique lors
  de la vérification (le DG a d'abord réussi une modification avant ce
  correctif) — jamais supposé correct sans test réel.
- **`DescriptionEditor.tsx`** (nouveau, colocalisé) — remplace le simple
  `<dd>{demande.description}</dd>` dans le bloc d'information partagé (en
  haut de page, rendu pour TOUS les statuts) : affiche "Description du
  besoin — version initiale (saisie par le collaborateur)" (si
  `descriptionOriginale` non nul) ET "Description du besoin — version
  modifiée"/"Description du besoin" (courante), avec un déclencheur
  "Modifier" ouvrant un `Textarea` inline (même convention que
  `MarquerNonJustifiee.tsx`). Toujours rendu, jamais conditionné par la
  permission côté page — déclencheur VISIBLE MAIS DÉSACTIVÉ (`disabled`)
  pour qui n'a pas le droit ou une fois clôturée, même principe "visible
  mais désactivé" que le reste du module depuis "Séparation Responsable
  Finance / Assistant Finance". **Libellés "Demande initiale"/"Demande
  modifiée" d'origine renommés** (voir "Correction" plus bas) — laissaient
  penser à tort qu'une autre entité pouvait être concernée.

**Choix documenté pour le Collaborateur créateur** (CDC ambigu sur ce
point précis, tranché plutôt que deviné) : `treso/demandes/[id]/page.tsx`
affiche désormais `demande.descriptionOriginale ?? demande.description`
— TOUJOURS la version originale si elle existe, jamais la version
modifiée par Finance, conformément à l'instruction "si ambigu, affiche
par défaut la version ORIGINALE". Le Collaborateur ne voit aucune trace
qu'une modification a eu lieu (ni bannière, ni mention) — `DemandeHistorique`
lui masque aussi les entrées `modification_description` (voir "Masquer
Catégorie/Objet côté historique Collaborateur" ci-dessous, même
mécanisme).

**Vérifications, parcours réel + rejeux réseau (comptes de test)** :
- Responsable Finance modifie la description → les deux versions
  ("Description du besoin — version initiale"/"version modifiée")
  visibles immédiatement sur son écran.
- Assistant Finance modifie à nouveau la même demande (déjà validée) →
  fonctionne identiquement, `descriptionOriginale` reste celle de la toute
  première modification (jamais écrasée par cette deuxième modification).
- DG : rejeu réseau direct refusé (`"Action non autorisée."`) — confirmé
  APRÈS correctif du conflit de permission ci-dessus (le premier essai,
  avant correctif, avait à tort réussi).
- Collaborateur : rejeu réseau direct refusé.
- Le Collaborateur créateur voit bien la description ORIGINALE sur son
  propre écran, jamais la version modifiée par Finance/Assistant —
  confirmé par inspection du HTML rendu. `HistoriqueEntry` complet (les 3
  modifications + catégorisation + validation) visible côté Finance,
  seule "Validation" visible côté Collaborateur.
- `tsc`/`eslint` clean, vrai `next build` réussi.

### Correction : le bon champ était déjà ciblé (pas un champ d'Objet)

Retour de compréhension : "le champ modifiable a été branché sur le
mauvais champ — pas une description liée à l'entité Objet, mais le
motif écrit par le demandeur à la création". **Diagnostic exhaustif fait
avant toute correction de logique** (schéma Prisma, code de l'action, du
composant, du câblage dans `page.tsx`, ET la documentation CLAUDE.md
préexistante de "Formulaire de demande (« Demande d'Achat »)") :

- `Demande.motif` **n'existe pas** dans le schéma — jamais existé. Le
  champ "Motif de l'achat"/"Description du besoin" saisi par le
  collaborateur (`Textarea` élargie à 7 lignes, voir "Formulaire de
  demande") est, et a toujours été, **`Demande.description`** — déjà
  documenté noir sur blanc AVANT même la tâche précédente : "même champ
  (`Demande.description`), pas un champ séparé".
- `Objet` (modèle du catalogue Catégorie/Objet) ne porte, et n'a jamais
  porté, aucun champ `description`/`descriptionOriginale` — ses seules
  colonnes réelles sont `id`/`label`/`isActive`/`categorieId` (confirmé
  par une requête directe en base sur un `Objet` réel).
- `descriptionOriginale` a été ajoutée sur `Demande` (migration
  `20260921135917_demande_description_originale`, juste à côté de
  `description`), jamais sur `Objet`. `modifierDescriptionAction` lit et
  écrit exclusivement `prisma.demande.update(...)`. `page.tsx` passe
  `description={demande.description}`/`descriptionOriginale=
  {demande.descriptionOriginale}` à `DescriptionEditor` — jamais
  `demande.objet.quoi que ce soit`.
- **Confirmé par requête directe en base** sur une demande de test ayant
  À LA FOIS une description modifiée ET une catégorie/objet réellement
  assignés (pour écarter tout doute) : `description`/`descriptionOriginale`
  bien portées par la ligne `Demande` elle-même (`categorieId`/`objetId`
  restent des colonnes voisines, sans aucun rapport) ;
  `HistoriqueEntry.entity = "Demande"` (jamais `"Objet"`) pour l'action
  `modification_description`.

**Conclusion : le bon champ était déjà ciblé depuis l'origine — aucune
correction de logique nécessaire.** Cause la plus probable de la
confusion, identifiée et corrigée (voir la section ci-dessus) : le mot
"libellé", utilisé à la fois dans le titre de section CLAUDE.md d'origine
("Libellé de demande modifiable...") ET dans le vocabulaire du catalogue
Catégorie/Objet (`label`, "Le libellé doit contenir au moins 2
caractères" dans les deux actions de création inline), ainsi que les
libellés d'écran "Demande initiale"/"Demande modifiée" (suggérant à tort
une duplication de la "Demande" entière plutôt qu'un seul champ texte) —
les deux tâches (description modifiable et catalogue Catégorie/Objet)
ayant en plus été livrées dans le même message, sur le même écran. Titre
de section et libellés d'écran renommés en conséquence (voir plus haut) ;
zéro changement de schéma, d'action ou de câblage de données.

### Bouton de catégorisation sans retour visuel

`CategorisationForm.tsx` : `isPending` (via `Button.loading`, déjà un
spinner intégré) ne suffisait pas — la soumission est souvent trop rapide
pour être perçue, et rien ne confirmait le succès SUR le bouton lui-même
(seule la notification `sonner` externe le faisait, découplée
visuellement de l'action qui vient d'être cliquée).

- Texte du bouton désormais explicite pendant l'attente
  ("Enregistrement...", pas seulement le spinner).
- **Confirmation visuelle brève au succès** : bascule "Enregistré ✓"
  (icône `circle-check` + texte) pendant 1,8 seconde après chaque
  `state.status === "success"` — réaction ponctuelle à un `ActionState`
  via `useEffect`/`setTimeout` (même pattern déjà établi dans
  `DepenseDirecteForm.tsx` : jamais un état dérivé du rendu, un
  `eslint-disable-next-line react-hooks/set-state-in-effect` documenté).
- Vérifié par revue de code + rejeu réseau de `categoriserDemandeAction`
  (confirme que le `state.status` transite bien vers `"success"`,
  déclenchant l'effet) — **le rendu visuel exact du bouton dans le temps
  (avant/pendant/juste après clic) n'a pas pu être observé par capture
  d'écran dans cet environnement**, aucun outil de test visuel/navigateur
  disponible ici (même limite déjà documentée pour d'autres tâches UI de
  ce projet).

### Visibilité des catégories/objets existants pendant la catégorisation

**Diagnostic** : la création d'Objet "à la volée" (`creerObjetInlineAction`,
réservée à `treso.categoriser_demande`) existait déjà depuis l'origine —
un Select "Objet" propose toujours "+ Ajouter un nouvel objet" et ouvre
automatiquement le panneau de création si la catégorie choisie n'a encore
aucun objet. **Ce qui manquait précisément** : (1) aucun aperçu visuel des
paires Catégorie→Objets existantes — les deux `Select` restaient
totalement indépendants, sans jamais montrer à Finance ce qui existe déjà
avant de choisir ; (2) aucun moyen de créer une nouvelle CATÉGORIE depuis
cet écran (seul l'Objet avait son mécanisme à la volée).

- **`creerCategorieInlineAction`** (nouveau, `actions.ts`) — mirroir exact
  de `creerObjetInlineAction` : même garde (`treso.categoriser_demande`,
  PAS `treso.gerer_categories` — cohérence délibérée entre les deux
  créations inline, jamais l'une plus permissive que l'autre), même
  historisation, mêmes chemins revalidés. Nouvelle option "+ Ajouter une
  nouvelle catégorie" dans le Select "Catégorie" (même sentinelle
  `VALEUR_NOUVELLE_CATEGORIE` que `VALEUR_NOUVEL_OBJET`), panneau de
  création inline identique — deux mécanismes symétriques, jamais l'un
  plus élaboré que l'autre.

**Correction (retour "l'ajout précédent a mal visé") : l'aperçu retiré,
jamais réintroduit.** Le premier essai avait aussi ajouté un
`CatalogueApercu` (liste/accordéon permanent de toutes les catégories
avec leurs objets, affiché au-dessus du Select) — **jugé après coup comme
compliquant l'écran plutôt que de le simplifier**, mélangeant
consultation et création dans un même bloc visuel alors que la demande
réelle était un flux simple en deux temps distincts (sélection, PUIS
création séparée si besoin). `CatalogueApercu` entièrement supprimé
(composant + son rendu) — l'écran revient à sa forme originale (deux
`Select` indépendants, Catégorie puis Objet filtré par la catégorie
choisie), avec les deux SEULS ajouts qui restent : l'option "+ Ajouter
une nouvelle catégorie" (nouvelle) et "+ Ajouter un nouvel objet"
(préexistante depuis l'origine) — chacune ouvrant son propre petit
panneau de création séparé, jamais une liste mélangée. Aucune régression
sur `BudgetCategorieApercu` (aperçu du budget de la Catégorie
SÉLECTIONNÉE, sans rapport avec le catalogue complet, non concerné par
cette correction).

**Vérifications, parcours réel + rejeux réseau (comptes de test)** :
- Écran confirmé plus simple : aucun aperçu/accordéon Catégorie→Objets
  visible, seulement les deux `Select` + les deux options de création.
- Sélection d'une catégorie et d'un objet déjà existants → enregistrement
  réussi sur la demande (`categoriserDemandeAction`), sans aucune liste
  superflue affichée.
- Catégorie inexistante → création simple via "+ Ajouter une nouvelle
  catégorie" (`creerCategorieInlineAction`), résultat immédiatement
  sélectionnable et utilisé avec succès pour catégoriser la demande de
  test.
- Objet inexistant (catégorie existante) → identique, comportement
  strictement inchangé depuis avant cette tâche (mécanisme d'origine du
  projet, jamais modifié).
- `tsc`/`eslint` clean, vrai `next build` réussi.

### Masquer Catégorie/Objet côté historique Collaborateur

La Catégorie et l'Objet assignés par Finance sont une information de
gestion interne — jamais destinée au Collaborateur créateur. Retirés de
`treso/demandes/[id]/page.tsx` (deux blocs `<dd>` en moins, `include`
Prisma `categorie`/`objet` retiré, devenu inutile sur cet écran).

**Fuite indirecte trouvée et corrigée en vérifiant "qu'aucune autre
information sensible équivalente n'y est exposée par erreur"** :
`DemandeHistorique.tsx` (rendu sans filtre sur cette même page) affichait
en clair, via l'entrée `HistoriqueEntry` `CATEGORISER`, le libellé de la
catégorie ET de l'objet choisis par Finance (`detail: "Catégorie « X »,
objet « Y »"`) — exactement l'information que la tâche demande de
masquer, révélée par un chemin détourné. La nouvelle action
`modification_description` (voir "Libellé de demande modifiable"
ci-dessus) aurait posé le même problème dans l'autre sens : révéler au
Collaborateur qu'une modification a eu lieu et le contenu de l'ancienne
version, contredisant le choix de ne lui montrer que la version
originale, silencieusement.

- **`DemandeHistorique`** — nouvelle prop `masquerGestionInterne` (défaut
  `false`) : exclut les actions `CATEGORISER`/`modification_description`
  de la requête (`ACTIONS_GESTION_INTERNE`, un `Set` explicite plutôt
  qu'une liste dupliquée). Passée `true` UNIQUEMENT depuis l'écran
  Collaborateur ; l'écran Finance continue de tout voir, sans filtre.
- Recherche exhaustive faite avant correction (`grep` sur `categorie`/
  `Categorie`/`objet.label` dans tous les écrans Collaborateur : "Mes
  demandes", "Mon tableau de bord", règlements reçus, retours de caisse) —
  aucune autre exposition trouvée.

**Vérifications, parcours réel (comptes de test)** :
- Compte Collaborateur : Catégorie/Objet absents du détail de sa demande,
  ET absents de son historique (seule "Validation" visible, sur 5
  entrées réelles) — confirmé par inspection du HTML rendu, pas seulement
  supposé depuis le code.
- Compte Finance : Catégorie/Objet et historique complet (Catégorisation
  + 3 modifications de description + Validation) toujours visibles
  normalement sur son propre écran — aucune régression.
- `tsc`/`eslint` clean, vrai `next build` réussi (66 routes).

### Détail des dépenses sur l'écran de Régularisation

Retour Finance : la carte « Régularisation » (`RegularisationSummary.tsx`,
`treso/finance/demandes/[id]/page.tsx`) n'affichait « Dépenses effectuées »
qu'en un seul montant agrégé (justifiées + non justifiées combinées) —
Finance voulait la répartition, et pouvoir agir sur la justification
directement depuis cet écran plutôt que de devoir aller sur
`/treso/finance/retours`.

- **Diagnostic préalable** : le calcul séparé n'existait qu'implicitement
  (`getMontantNonJustifie`, par `RetourCaisse`, pas par `Demande`) —
  aucune fonction n'exposait déjà la répartition au niveau d'une demande
  entière. `marquerDepenseNonJustifieeAction` (`treso/finance/retours/retourActions.ts`)
  existait déjà et n'était jusqu'ici utilisable que depuis
  `/treso/finance/retours` (`RetoursEnAttenteTable.tsx`, qui ne liste que
  les retours PAS ENCORE réceptionnés).
- **`getDepensesDeclareesParJustification(demandeId)`** (nouvelle,
  `backend/src/tresorerie.ts`) — deux `aggregate` sur le même périmètre
  exact que `getDepensesDeclarees` (jamais un second calcul divergent),
  un avec `justification: "SANS_PIECE"`, l'autre sans filtre ; la
  différence donne le montant justifié. La somme des deux vaut toujours
  l'ancien total unique — `ecart` (`RegularisationSummary`) continue de
  sommer les deux, formule strictement inchangée.
- **`getDepenseLignesDetail(demandeId)`** (nouvelle, même fichier) —
  détail ligne par ligne de TOUTES les `DepenseLigne` de la demande (tous
  ses `RetourCaisse`, réceptionnés ou non — contrairement à
  `RetoursEnAttenteTable` qui ne montre que les non-réceptionnés),
  `pieceJointeId`/`motifNonJustifie`/`retourEstReceptionne` inclus pour
  que l'appelant sache si l'action de marquage reste possible.
- **`RegularisationSummary.tsx`** — nouvelle prop optionnelle
  `canGererJustification` (défaut `false`) : affiche, EN PLUS de
  l'éclatement justifiées/non justifiées (toujours visible, y compris
  côté Collaborateur), le détail ligne par ligne avec lien "Voir la pièce
  jointe" et l'action "Marquer non justifiée". **Jamais transmise depuis
  l'écran Collaborateur** (`treso/demandes/[id]/page.tsx`, reste
  volontairement en lecture seule) — passée `true` uniquement depuis
  `treso/finance/demandes/[id]/page.tsx`, calculée avec la même permission
  que l'action elle-même revérifie déjà côté serveur
  (`treso.receptionner_retour`), et seulement dans la branche active (pas
  la branche `CLOTUREE`, où `ClotureActions` explique déjà qu'aucune
  action n'est plus possible — afficher le bouton là aurait proposé une
  action vouée à l'échec serveur).
- **`MarquerNonJustifiee.tsx`** (nouveau, `components/tresorerie/`) —
  extrait tel quel de `RetoursEnAttenteTable.tsx` (même comportement,
  même appel à `marquerDepenseNonJustifieeAction`) pour être réutilisé par
  `RegularisationSummary` sans dupliquer l'implémentation ; `RetoursEnAttenteTable.tsx`
  importe désormais ce composant partagé au lieu de sa copie locale
  (supprimée).
- Ligne déjà réceptionnée sans motif : message « Retour déjà réceptionné :
  justification définitivement verrouillée. » à la place du bouton
  (jamais un bouton voué à l'échec serveur) — la ligne conserve son lien
  pièce jointe, indépendant du statut de justification.

**Vérifications, parcours réel + rejeux réseau (demande jetable, cycle
complet création → validation → règlement Caisse confirmé → retour
déclaré avec 2 lignes) :**
- Retour à 2 lignes (6 000 FCFA avec facture + pièce jointe, 4 000 FCFA
  sans pièce) → carte affiche « Dépenses justifiées : 6 000 FCFA » /
  « Dépenses non justifiées : 4 000 FCFA », somme 10 000 FCFA identique à
  l'ancien total unique, Solde à régulariser toujours à 0 (formule
  inchangée, vérifiée avant/après).
- Lien « Voir la pièce jointe » présent pour la ligne avec facture,
  absent (« Aucune pièce jointe. ») pour l'autre — conforme aux données
  réellement attachées.
- **Marquage non justifiée depuis ce nouvel emplacement testé pour de
  vrai** : la ligne à 6 000 FCFA (facture) marquée non justifiée via
  `marquerDepenseNonJustifieeAction` appelée depuis cette carte → relecture
  de la page : « Dépenses justifiées : 0 FCFA » / « Dépenses non
  justifiées : 10 000 FCFA » (somme toujours 10 000), motif Finance
  affiché avec l'auteur, Solde à régulariser inchangé (0).
- **Verrou de réception revérifié depuis ce nouvel emplacement** : retour
  réceptionné, puis nouvelle tentative de marquage sur l'autre ligne (non
  encore marquée) → refusée par le serveur (« Ce retour de caisse a déjà
  été réceptionné... »), page affichant bien le message de verrouillage à
  la place du bouton.
- Nettoyage : règlement annulé (compense exactement l'écriture
  `JournalCaisse` de sa confirmation — impact net vérifié à 0 avant
  suppression), retour/lignes/demande/historique supprimés ensuite.
- `tsc`/`eslint` clean, vrai `next build` réussi (65 routes).

### Tableau de bord collaborateur détaillé

`treso/tableau-de-bord/page.tsx` (Collaborateur) affiche, sous les 5
indicateurs agrégés et les zones "À traiter"/"Retours de caisse", une
nouvelle section "Mes demandes" (`MesDemandesDetailTable.tsx`) listant
**chaque demande séparément** — jamais agrégées derrière les indicateurs
globaux — avec son statut, son montant reçu (fonds remis) et son propre
état de régularisation.

- **`getMesDemandesDetail(userId)`** (`backend/src/tresorerie.ts`) —
  réutilise directement `getTotalRegle`/`getDepensesDeclarees`/
  `getRetoursRecus` (les mêmes fonctions déjà partagées par
  `RegularisationSummary`/`getEcart`) plutôt que d'appeler `getEcart`
  telle quelle : cette dernière recalculerait `getTotalRegle` une seconde
  fois en interne pour arriver au montant déjà nécessaire par ailleurs
  comme "montant reçu" (voir "Diagnostic de latence — requêtes
  redondantes" ci-dessous) — la formule du solde à régulariser reste
  rigoureusement identique (`totalRegle - depensesDeclarees -
  retoursRecus`), seul le double appel est évité.
- N+1 assumé (3 agrégats par demande, une requête `Promise.all` par
  demande) : le volume de demandes d'un seul Collaborateur reste toujours
  modeste (même hypothèse que `getReglementsCaisseADeclarer`), pas la
  même échelle qu'un écran Finance portant sur toute l'organisation.
- **État de régularisation affiché** (`EtatRegularisation`,
  `MesDemandesDetailTable.tsx`) : "Rien reçu pour l'instant" si aucun
  règlement encore confirmé ; "Régularisée" si le solde à régulariser vaut
  exactement 0 ; "À régulariser : X FCFA" (teinte `warning`) si positif ;
  "Anomalie : X FCFA en trop justifiés/retournés" (teinte `danger`) si
  négatif — jamais plafonné à 0, même principe que `getSoldeARegulariser`.
  Icônes ajoutées à cette présentation (voir "Modernisation du dashboard
  Collaborateur" ci-dessous) sans toucher au contenu ni aux seuils.

### Modernisation du dashboard Collaborateur

Refonte visuelle de `treso/tableau-de-bord/page.tsx`, même esprit que la
refonte du dashboard Finance (cartes à badge d'icône, graphiques réels
tirés des vraies données) mais avec sa propre identité, jamais un
copier-coller. Skill `frontend-design` (`/mnt/skills/public/frontend-design/
SKILL.md`) demandée en préalable : **chemin inexistant sur cet
environnement** (même constat déjà fait pour la refonte de FeedbackApp) —
appliqué à la place les patterns déjà établis (`FinanceActionCard.tsx`,
`SoldeCaisseTrendChart.tsx`, `ReglementsModeDonut.tsx`).

- **`CollaborateurStatCard.tsx`** (nouveau, colocalisé avec la page) —
  remplace `StatCard` pour les 5 cartes "Vue d'ensemble" UNIQUEMENT.
  **`StatCard` (partagé avec DG/Admin/Finance) n'est pas modifié** —
  confirmé par un diff vide sur ce fichier, et par un grep confirmant que
  `CollaborateurStatCard`/`CollaborateurDemandesBarChart`/
  `TauxRegularisationGauge` ne sont importés nulle part ailleurs que par
  cette seule page. Identité distincte de `FinanceActionCard` (qui l'a
  inspiré) : badge CIRCULAIRE en haut-DROITE (`FinanceActionCard` : badge
  carré en haut-gauche), libellé au-dessus du badge plutôt qu'en dessous,
  pictogramme fantôme surdimensionné en bas-droite (très faible opacité,
  flourish propre à cette carte). Survol : élévation + léger fond teinté
  par `tone` (`.card-shadow-hover`, même classe déjà nécessaire ailleurs
  car `hover:shadow-elevated-lg` ne compile pas dans ce projet — voir
  "Refonte visuelle du dashboard Finance").
- **`getMesDemandesParMois(userId, nombreDeMois = 6)`** (nouvelle fonction,
  `backend/src/tresorerie.ts`) — montant DEMANDÉ (`Demande.montant`, pas
  `montantValide`) par mois calendaire, fenêtre de 6 mois glissants
  (volume mensuel d'un seul Collaborateur toujours modeste — une fenêtre
  de 12 mois multiplierait surtout les mois à 0). Renvoie TOUS les mois de
  la fenêtre, y compris à 0 — c'est `CollaborateurDemandesBarChart.tsx`
  qui décide, lui, si la fenêtre entière est vide.
- **`CollaborateurDemandesBarChart.tsx`** — barres SVG tracées à la main
  (même choix que `SoldeCaisseTrendChart.tsx` : volume toujours modeste),
  montant affiché au-dessus de chaque barre (jamais de `<title>` SVG —
  piège React 19 déjà documenté : hissé vers `<head>`, casse
  l'hydratation). **Deux états vides distincts** : aucune demande n'a
  JAMAIS existé (`aDejaDesDemandes: false`, message identique à celui de
  `MesDemandesDetailTable` pour rester cohérent) vs. aucune demande sur la
  fenêtre récente alors que l'historique existe (message différent,
  jamais confondu).
- **Taux de régularisation** (`TauxRegularisationGauge.tsx`) — anneau SVG
  (même technique que `ReglementsModeDonut.tsx`, un seul arc). **Ne
  recalcule strictement rien** : `demandesReglees`/`demandesRegularisees`
  sont dérivés dans `page.tsx` du même tableau déjà renvoyé par
  `getMesDemandesDetail` (`montantRecu > 0` / `soldeARegulariser === 0` —
  exactement les mêmes seuils que `EtatRegularisation`), zéro requête
  supplémentaire. Teinte selon le taux (danger &lt;40%, warning 40-79%,
  success ≥80%) — tokens sémantiques déjà existants, aucune nouvelle
  échelle de couleur inventée pour ce seul indicateur.

**Vérifications, recoupement DB direct** :
- **"Demandé" recoupé** : 2 demandes réelles pré-existantes (37 000 FCFA)
  + 2 demandes de test créées via les vraies Server Actions (8 000 FCFA ce
  mois-ci, 15 000 FCFA le mois précédent — `createdAt` corrigé
  directement en base pour ce seul champ, aucune autre donnée simulée) →
  dashboard affiche bien "60 000 FCFA", confirmé par une requête directe
  en base sur les 4 lignes.
- **Taux de régularisation recoupé et testé en transition réelle** : cycle
  complet via les vraies Server Actions (création → validation totale →
  règlement Caisse créé puis confirmé → jauge à 67% = 2/3, teinte
  `warning`, valeur recoupée par un calcul direct
  `getTotalRegle`/`getDepensesDeclarees`/`getRetoursRecus` en base) →
  retour de caisse déclaré (formulaire simplifié, tout retourné) puis
  réceptionné par Finance → jauge repasse à 100% = 3/3, teinte `success` —
  la transition demandée par la tâche a été observée pour de vrai, pas
  seulement en théorie.
- **Graphique testé avec 2 demandes à des mois différents** : la barre du
  mois précédent (15 000 FCFA) et celle du mois courant (8 000 + 12 000 +
  25 000 déjà existants) apparaissent distinctement, total affiché "60 000
  FCFA" cohérent avec la somme des deux mois.
- **Nettoyage** : les deux demandes de test, leur règlement et leur retour
  de caisse supprimés après vérification (ordre de dépendance respecté :
  `LigneDemande` → `RetourCaisse`/`Reglement` → `Demande`). **Les écritures
  `JournalCaisse` créées par ce test n'ont volontairement PAS été
  supprimées** — `JournalCaisse` n'a aucune vraie relation Prisma vers
  `Demande` (`refId` est un simple `String`, jamais une clé étrangère), et
  CLAUDE.md documente déjà cette table comme un grand livre append-only
  ("jamais réécrit ni supprimé") : l'entrée SORTIE (règlement) et l'entrée
  ENTRÉE (retour) s'annulent exactement (impact net nul sur le solde de
  caisse réel), cohérent avec ce principe plutôt qu'une exception ad hoc
  pour des données de test. Dashboard revérifié après nettoyage : revenu
  exactement à l'état d'origine (37 000 FCFA, 2/2 régularisées, 100%).
- **Aucune régression** : `StatCard.tsx` diff vide (jamais modifié) ;
  dashboards Finance, DG (général), Admin et le dashboard général en tant
  que Collaborateur tous testés après la refonte, chargent normalement.
- **Rendu mobile** : vérifié par relecture de code (grilles
  `grid-cols-1 sm:...`/`lg:grid-cols-2` qui empilent sous leurs seuils,
  jauge en `flex-wrap` pour éviter tout débordement horizontal, graphique
  en barres en SVG `viewBox` + `w-full` qui se redimensionne
  proportionnellement) — pas de capture d'écran ni de test visuel réel
  possible dans cet environnement.

### Diagnostic d'une régression visuelle perçue sur la page racine — aucune cause de code trouvée

Signalement : les cartes "Vos accès" de la page racine sembleraient
réduites depuis la refonte FeedbackApp et celle du dashboard Collaborateur.
Diagnostic exhaustif fait AVANT toute correction :

- **`globals.css`** entre le commit précédant la refonte FeedbackApp et
  l'état courant : 127 lignes strictement AJOUTÉES, zéro ligne modifiée ou
  supprimée — toutes sous des noms de classe spécifiques
  (`.feedback-hero-bg` à l'époque, `.animate-select-pop`,
  `.animate-step-in`, `.animate-confirm-ring`), aucune classe générique ni
  token `@theme` partagé (couleurs, espacement, `ease-out-strong`,
  `.shadow-elevated`) touché.
- **`(dashboard)/page.tsx`** (page racine) : diff vide depuis un commit
  largement antérieur à toutes les tâches de cette session — ni les tâches
  FeedbackApp, ni celle du dashboard Collaborateur ne l'ont touché.
- **Composants partagés vérifiés un par un** (diff vide sur tous) :
  `StatCard.tsx`, `FinanceActionCard.tsx`, le layout du groupe
  `(dashboard)`, `AppShell.tsx`, `Sidebar.tsx`, `Topbar.tsx`, `Badge.tsx`,
  `PageHeader.tsx`, `EmptyState.tsx`. Seul `icons.tsx` a été touché, de
  façon strictement additive (une icône `star` ajoutée, aucune icône
  existante modifiée).
- **Vérifié en direct** : cache Turbopack vidé, serveur redémarré à froid,
  page racine chargée pour de vrai — le HTML rendu contenait exactement
  les classes attendues du code source, sans substitution ni artefact de
  cache.

**Conclusion (avant la tâche suivante, qui a depuis intentionnellement
changé le style de ces cartes — voir "Cartes de modules de la page
racine" ci-dessous)** : aucune preuve de code n'expliquait la différence
perçue à ce stade — signalé tel quel plutôt que de forcer une correction
sans cause identifiée.

### Cartes de modules de la page racine — fond bleu plein + logo (décision produit)

Suite au diagnostic ci-dessus (aucune régression de code trouvée), demande
produit explicite de changer délibérément le style des cartes "Vos accès"
(`(dashboard)/page.tsx`) : fond blanc + badge d'icône coloré par module →
fond bleu SIM Assurances plein + logo de l'entreprise, identique sur
toutes les cartes.

- **`.brand-gradient-bg`** (`globals.css`) — l'ancienne classe
  `.feedback-hero-bg` (bandeau hero de FeedbackApp) a été RENOMMÉE et
  généralisée plutôt que dupliquée : même dégradé (`#004B9C` → survol
  radial `#51AEE2`, voir plus haut "FeedbackApp — refonte visuelle"),
  réutilisé tel quel ici plutôt que d'inventer une nouvelle valeur de
  couleur — cohérent avec la demande explicite de réutiliser l'existant.
  Le hero de FeedbackApp utilise maintenant cette même classe renommée,
  sans changement visuel pour lui.
- **Logo** : ~~affiché dans une pastille `bg-white/15`~~ — traitement
  **remplacé** par un filigrane, voir "Cartes de modules de la page
  racine — filigrane logo (ajustement)" ci-dessous. À l'origine (cette
  tâche) remplaçait l'ancien badge d'icône par module (`MODULE_ICON`,
  entièrement retiré — devenu mort) par le logo, identique sur les 4
  cartes (FeedbackApp, Gestion des demandes et trésorerie, Pointage RH,
  Administration) — plus aucune icône différente par module ; ce
  principe (un seul logo, pas d'icône par module) reste vrai après
  l'ajustement, seul le TRAITEMENT du logo a changé.
- **Texte** : titre en `text-white` (gras, comme avant), description/lien
  "Accéder au module" en `text-white/80` s'éclaircissant en `text-white`
  au survol (`group-hover`) — hiérarchie titre/description préservée,
  juste la couleur de base adaptée au fond sombre.
- **État désactivé** ("Bientôt disponible"/"Aucun accès", cartes sans
  `href`) : reçoit lui aussi le fond bleu (plus de fond blanc pour ce
  state), à `opacity-60` (contre `0.75` avant — légèrement plus estompé
  pour rester distinct des cartes actives, qui sont maintenant, elles
  aussi, en bleu). Le badge n'utilise plus le composant partagé `Badge`
  (ses variantes `bg-*-bg`/`text-*` sont calibrées pour un fond clair,
  risque réel de mauvais contraste ou de bataille de spécificité Tailwind
  en tentant de le surcharger) : un `<span>` dédié à cette carte
  (`border-white/40 bg-white/15 text-white`), plus sûr qu'une tentative de
  surcharge du composant partagé.
- **Survol** : `.card-shadow-hover` (déjà la seule technique qui fonctionne
  réellement dans ce projet — voir "Refonte visuelle du dashboard
  Finance", `hover:shadow-elevated-lg` ne compile pas) + `hover:brightness-110`
  (filtre CSS réel, remplace l'ancien `scale-110` du badge d'icône,
  disparu avec le badge lui-même) + translation verticale déjà existante
  inchangée.
- L'ancienne barre d'accent de tête (`bg-primary` sur un fond déjà bleu
  aurait été invisible) a été retirée — le fond plein est maintenant lui
  même le signal de couleur.

**Vérifications, plusieurs comptes de test réels** :
- Comparaison des occurrences de `brand-gradient-bg` sur la page rendue
  entre 5 comptes (Collaborateur, RH, DG, Admin, Finance) : nombre de
  cartes cohérent dans chaque cas avec les permissions réelles de chaque
  rôle (ex. Finance : Trésorerie + FeedbackApp seulement, RH : Pointage +
  FeedbackApp seulement).
- Logo confirmé présent sur chacune des 4 cartes nommées par la tâche
  (recherche de l'attribut `src="/logo-sim-blanc.svg"` dans le HTML rendu),
  aucune icône par module résiduelle.
- **État désactivé testé pour de vrai** : le rôle "Admin" de cette base
  porte depuis longtemps une anomalie déjà documentée (23 `RolePermission`
  réelles, voir "estAdmin — accès à la console /admin") qui lui donne en
  pratique accès à tous les modules — il ne permettait donc pas d'observer
  la carte désactivée. Un rôle et un compte de test temporaires
  (`estAdmin: true`, zéro `RolePermission`) ont été créés spécifiquement
  pour exercer ce chemin de code, vérifiés (fond bleu, logo, badge "Aucun
  accès" en blanc bien lisible à `opacity-60`), puis supprimés
  (`HistoriqueEntry` de connexion supprimée en premier, seule ligne
  bloquant la suppression du compte).
- **Aucune régression** : en-tête ("Tableau de bord") et section
  notifications confirmés inchangés sur la page rendue.
- **Rendu mobile** : grille `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`
  strictement inchangée (seul le contenu interne des cartes a changé, pas
  la grille qui les contient) — aucun nouveau risque de mise en page
  introduit.
- `tsc`/`eslint` clean, vrai `next build` réussi.

### Cartes de modules de la page racine — filigrane logo (ajustement)

Correction directe demandée après la tâche ci-dessus : la pastille
`bg-white/15` contenant le logo (petit badge, `<Image src="/logo-sim-blanc.svg">`)
jugée incohérente avec le seul autre endroit du portail qui affiche déjà le
logo sur un fond bleu plein — le bandeau hero de FeedbackApp
(`FeedbackHero()`, `(dashboard)/feedback/page.tsx`), qui utilise un **grand
filigrane pâle** du pictogramme en arrière-plan, pas un badge. Demande :
reproduire exactement ce traitement sur les 4 cartes "Vos accès".

- **Pastille entièrement retirée** — le `<span className="bg-white/15
  px-3 py-2">` contenant `<Image src="/logo-sim-blanc.svg">` a disparu des
  3 branches de rendu (carte accessible, carte désactivée, carte
  Administration). L'import `next/image` a été retiré de la page (plus
  aucun usage).
- **`ModuleCardWatermark()`** (nouveau, `(dashboard)/page.tsx`) — reproduit
  la technique du hero au trait près : `BRAND_ICON_PATHS`/
  `BRAND_ICON_VIEWBOX` (le pictogramme triangle seul, déjà factorisé dans
  `@/components/ui/brandIcon` et déjà réutilisé par la Sidebar réduite et
  `BrandBackdrop` — jamais le fichier `logo-sim-blanc.svg`, qui contient le
  texte "SIM Assurances" et ne convient pas à un filigrane décoratif),
  `fill="currentColor"` sur chaque `<path>` (résout en blanc via le
  `text-white` déjà hérité de la carte), `pointer-events-none absolute`
  débordant en haut à droite, `aria-hidden="true"`.
- **Taille volontairement réduite par rapport au hero** — `size-24
  sm:size-32` (96px/128px) contre `size-56 sm:size-72` (224px/288px) sur le
  hero, offset `-right-6 -top-6` contre `-right-10 -top-10`, opacité
  `0.14` contre `0.12` (légèrement remontée pour rester perceptible à
  cette taille réduite). **Déviation assumée, pas un oubli** : le hero est
  un bandeau pleine largeur (`px-10 py-14`), ces cartes sont de petits
  panneaux `p-5` en grille 1/2/3 colonnes — reproduire les 224-288px du
  hero y aurait fait dominer visuellement le titre/texte de la carte,
  contredisant l'exigence de lisibilité de la tâche. Même langage visuel
  (style, position, transparence, source SVG), taille proportionnelle au
  conteneur.
- **Carte désactivée** : le `<div className="flex items-start
  justify-between gap-2">` qui alignait pastille + badge côte à côte a été
  simplifié en `<div className="relative flex justify-end">` ne portant
  plus que le badge "Bientôt disponible"/"Aucun accès" (le filigrane
  devient un élément de fond indépendant, plus un élément de cette ligne
  flex).
- **`relative` ajouté sur titre/description/lien** (`h3`/`p`) des 3
  branches — le filigrane étant le premier enfant `absolute` du
  conteneur, le texte doit explicitement se replacer dans le flux normal
  au-dessus de lui (`position: relative` suffit avec l'ordre naturel du
  DOM, sans z-index nécessaire).
- Fond dégradé (`.brand-gradient-bg`), texte blanc, et survol
  (`.card-shadow-hover`/`hover:brightness-110`) strictement inchangés —
  seul le traitement du logo a été modifié, conformément à la demande.

**Vérifications, comptes de test réels + inspection du HTML rendu** :
- **Cohérence visuelle avec le hero FeedbackApp confirmée** : même SVG
  (`viewBox="0 0 114 94"`, mêmes 3 `<path>` de `BRAND_ICON_PATHS`), même
  technique de positionnement/opacité/`fill="currentColor"`, seule la
  taille diffère (proportionnellement au conteneur, voir ci-dessus).
- **Les 4 cartes affichent le filigrane** : vérifié par connexion réelle
  (Collaborateur → 3 cartes, Admin → 4 cartes avec Administration) et
  inspection du HTML renvoyé — un `<svg>` filigrane par carte, zéro trace
  résiduelle de l'ancienne pastille (`grep` sur `bg-white/15 px-3 py-2` :
  0 occurrence dans les deux cas).
- **Texte parfaitement lisible malgré le filigrane** : classes
  `text-white`/`text-white/80` sur titre/description/lien inchangées,
  filigrane à opacité `0.14` uniquement (jamais superposé au-dessus du
  texte grâce à `relative` sur ce dernier).
- **État désactivé cohérent** : compte de test temporaire recréé
  (`estAdmin: true`, zéro `RolePermission`, même technique que la tâche
  précédente — nécessaire car le rôle "Admin" réel reste avec son anomalie
  de 23 `RolePermission`, seul cas rendant ce chemin de code inatteignable
  autrement) → carte "Aucun accès" confirmée avec filigrane en fond, badge
  seul aligné à droite (`flex justify-end`), fond bleu et `opacity-60`
  inchangés. Compte et rôle supprimés après vérification
  (`HistoriqueEntry` de connexion supprimée avant l'utilisateur, même
  contrainte FK que la tâche précédente).
- **Rendu mobile** : vérifié par relecture de code — grille
  `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3` inchangée, `sm:size-32`
  n'agrandit le filigrane qu'à partir du même palier `sm` que le reste du
  design system, aucun débordement horizontal possible (`overflow-hidden`
  sur le conteneur de carte).
- `tsc`/`eslint` clean, vrai `next build` réussi (65 routes générées sans
  erreur).

## Diagnostic de latence — requêtes redondantes

Deux points de redondance réseau réels trouvés par lecture directe du code
(pas de correctif hasardeux — chacun vérifié avant/après par comptage
exact des allers-retours DB) :

- **`getSession()`** (`frontend/src/lib/auth.ts`, appelée à chaque page et
  chaque Server Action authentifiée, mémoïsée par requête via `cache()`)
  faisait 3 requêtes Prisma **séquentielles** (`role`, `user`,
  `permissionDelegation`) alors qu'elles sont mutuellement indépendantes
  (`delegations` utilise `session.user.id`, déjà connu du JWT, jamais le
  résultat de `user`) — désormais un seul `Promise.all`. Réduit la latence
  de base de **tout** bouton du portail.
- **`peutEffectuerReglement`/`getResteARegler`** (`backend/src/tresorerie.ts`)
  acceptent désormais des valeurs pré-chargées optionnelles
  (`demandeConnue`/`montantValideConnu`/`totalRegleConnu`, comportement
  strictement inchangé si omis — tous les autres appelants, dont
  `reporting.ts`, ne sont pas affectés). Avant ce correctif,
  `confirmerReglementAction` déclenchait jusqu'à **3 lectures de la même
  `Demande` et 2 calculs identiques de `getTotalRegle`** pour un seul clic
  sur "Confirmer" (`peutEffectuerReglement` refetchait la demande en
  interne, puis `getResteARegler` la refetchait une deuxième fois en
  interne, puis l'action la refetchait une troisième fois explicitement) ;
  `creerReglementAction`/`modifierReglementAction` avaient le même défaut.
  Les trois actions transmettent maintenant la `demande`/le `totalRegle`
  déjà chargés — ramené à 1 lecture de la demande + 2 agrégats (le second
  agrégat n'a pas été éliminé, jugé trop risqué à dédupliquer sans
  complexifier l'API partagée pour un gain marginal).
- **`treso/finance/demandes/[id]/page.tsx`** — les 3 requêtes de la page
  (historique du dernier évènement négatif DG, catégories actives, objets
  actifs) étaient enchaînées en 2 `await` séquentiels alors
  qu'indépendantes ; regroupées en un seul `Promise.all`. Cette page héberge
  les 3 actions les plus utilisées de Finance (catégorisation, validation,
  règlement).

**Vérifié par comptage exact des allers-retours DB avant/après** (lecture
du code, pas une mesure chronométrée — une comparaison A/B chronométrée
isolée a été tentée via `git worktree` + jonction `node_modules`, mais
Turbopack refuse un `node_modules` symlinké hors de la racine détectée du
projet ; abandonné plutôt que forcer une copie complète de `node_modules`,
coûteuse en temps pour un gain de rigueur marginal face à un comptage de
requêtes déjà exact) : `confirmerReglementAction` passe de 6-8 à 3-4
allers-retours DB selon le cas (catégorisé + budget alloué ou non).

**Piste explorée, non corrigée, signalée par transparence** — chaque
Server Action mutante appelle `publishDataChanged()` (diffusion SSE) EN
PLUS de son `revalidatePath` ; or Next.js déclenche déjà un rafraîchissement
implicite de la page courante à la fin de tout appel de Server Action
(`revalidatePath` + le mécanisme natif des Server Actions). L'onglet qui
vient de cliquer reçoit donc, quelques centaines de ms plus tard, SA PROPRE
diffusion SSE (`Topbar.tsx` ne distingue pas "mon propre changement" de
"changement d'un autre utilisateur") et déclenche un second
`router.refresh()` — un second aller-retour RSC complet, systématiquement
redondant pour l'auteur de l'action. Un correctif propre nécessiterait un
identifiant de tab/session propagé du clic jusqu'à l'évènement SSE (le
Server Action s'exécute côté serveur, sans accès direct à l'onglet
appelant) — non implémenté ici : la plomberie nécessaire (id de tab par
requête Server Action) touche un mécanisme transverse à tout le portail,
jugée trop invasive pour être poussée sans mesure de production
supplémentaire. Confirmé comme structurel (pas hypothétique) par lecture du
code de `Topbar.tsx`/`eventBus.ts`, mais son impact réel sur la latence
perçue n'a pas pu être isolé chronométriquement (voir limite ci-dessus).

**Piste explorée et écartée** — le serveur `next dev` (Turbopack) compile
chaque route/Server Action à la demande : le TOUT PREMIER appel d'une
Server Action donnée dans un process de dev server coûte ~600-1400 ms,
les appels suivants de la même action quelques dizaines de ms seulement
(mesuré explicitement : catégoriser deux fois de suite sur le même écran,
1374 ms puis 37-48 ms). **Ce phénomène est spécifique à `next dev` et
disparaît entièrement dans un build de production** (`next build`
précompile tout à l'avance) — si la lenteur "en local" rapportée par
Finance a été observée contre un serveur de dev jamais redémarré depuis
longtemps ou fraîchement relancé, une bonne part de la gêne ressentie peut
venir de cet artefact de compilation à la demande, sans rapport avec le
code applicatif. À tester contre `next build && next start` pour objectiver
la latence réelle hors de cet artefact.

## Module Pointage RH — architecture et fonctionnalités complètes

> **Documentation détaillée dédiée :**
> - **Architecture technique, sécurité & scalabilité** : [docs/POINTAGE_ARCHITECTURE.md](docs/POINTAGE_ARCHITECTURE.md).
> - **Guide d'utilisation et règles fonctionnelles** : [docs/GUIDE_FONCTIONNEL_POINTAGE.md](docs/GUIDE_FONCTIONNEL_POINTAGE.md).

Module complet de gestion des temps de présence, retards, départs anticipés et absences du personnel, développé et durci par Thierry Kouame.

### 1. Modèle de données & Rôles
- **Modèles Prisma** ([backend/prisma/schema.prisma](backend/prisma/schema.prisma)) : `Pointage` (sources `QR_CODE`, `ORDINATEUR`, `RH_EXCEPTIONNEL`, `GEOLOCALISATION`), `ParametrageHoraire` (horaires et coordonnées GPS bureau), `CorrectionPointage` (registre d'audit transparent, zéro édition silencieuse), `Absence` (`A_CONTROLER`, `CONFIRMEE`, `JUSTIFIEE`), `JourFerie` (jours chômés), **`JustificationPointage`** (Pointage V2 : une par retard ou départ anticipé, statuts `EN_ATTENTE`/`SOUMISE`/`ACCEPTEE`/`REFUSEE`/`NON_JUSTIFIEE`, décideur = responsable du service, **repli RH = un autre compte dont le rôle porte `pointage.corriger_pointage`, dernier recours le DG (`treso.decider_dg`)**, voir section 14 ; `Pointage.motif` n'est plus écrit, gardé pour l'historique).
- **Permissions `pointage.*`** : 8 permissions fines réparties entre Collaborateur (`pointer`, `consulter_historique`), RH (les 8 droits complets), DG (lecture seule `/rh/presence` et reporting), et Admin (supervision).

### 2. Double barrière de sécurité & Géolocalisation
- **Contrôle réseau d'entreprise** : Filtrage IP et masques de sous-réseau CIDR (`ALLOWED_OFFICE_IPS`, `ipaddr.js`, gestion IPv4/IPv6 `::ffff:`).
- **Fallback Géolocalisation GPS (Formule de Haversine)** : Si l'agent est hors réseau Wi-Fi, calcul automatique de la distance au siège SIM Assurances (`bureauLatitude`, `bureauLongitude`, `rayonAutorise` configurable entre 30m et 200m). Filtre de précision GPS (seuil 150m max) et alerte de sécurité instantanée aux RH en cas de tentative hors périmètre.

### 3. Parcours Collaborateur & Temps Réel
- **Composant adaptatif** (`SmartPointage.tsx`) : Détection automatique du statut journalier (arrivée, départ). **Plus aucun motif au pointage** (Pointage V2, lots 3 à 5) : retard au-delà de la tolérance enregistré immédiatement, départ anticipé confirmé explicitement ; justification ensuite via `/pointage/justifier/[pointageId]`, décision sur `/pointage/justifications`, relances par la tâche planifiée `/api/cron/relances-justification` (toutes les 5 min, `CRON_SECRET`). Voir sections 7 à 11 ci-dessous.
- **Pointage Mobile par QR Code** (`/pointage/qr` -> `/pointage/pointer?source=QR_CODE`) : Scan sécurisé à l'accueil de l'entreprise.
- **Synchronisation Server-Sent Events (SSE)** (`/api/pointage/stream`) : Tout pointage actualise instantanément les compteurs et listes des tableaux de bord RH sans rechargement.

### 4. Automatisation des Absences & Oublis (CRON)
- **Route planifiée** (`/api/cron/absences`) sécurisée par `CRON_SECRET`.
- **Règles d'équité** : Exclusion stricte des week-ends et des jours fériés (`JourFerie`).
- **Protection de l'ancienneté (Option B)** : Aucune absence ne peut être imputée avant ou le jour même de la date de création ou de réactivation du compte collaborateur.
- **Détection des oublis de départ** : Alerte prioritaire envoyée à l'employé et aux RH si l'arrivée a été pointée sans départ après le délai configurable (`delaiAlerteOubliDepartMinutes`).
- **Rattrapage manuel** : Action `recoverAbsencesAction` disponible depuis l'interface RH.

### 5. Boîte à Outils RH
- Présence du jour en direct (`/pointage/rh/presence`), pointage exceptionnel avec régularisation automatique (`/pointage/rh/pointages/nouveau`), corrections tracées (`/pointage/rh/corrections`), traitement des absences (`/pointage/rh/absences`), configuration horaires et GPS (`/pointage/rh/horaires`, `/pointage/rh/geolocalisation`), et reporting Excel multi-feuilles aux couleurs SIM Assurances (`/pointage/rh/reporting`, `exceljs`).

### 6. Chantiers Transverses Réalisés Hors Pointage
- **Plateforme de Notifications Multi-Canal** : Moteur unifié à 3 niveaux de priorité (`CRITIQUE`, `IMPORTANT`, `INFO`), intégration Firebase Cloud Messaging (Web Push) multi-terminaux avec auto-nettoyage des tokens, tiroir latéral (`NotificationDrawer.tsx`), alertes audio Web Audio API.
- **Console Admin — Adoption Push** : Supervision sous `/admin/notifications` avec analyse des navigateurs/OS et export CSV.
- **Charte Emails & Compatibilité Outlook** : Gabarits tabulaires responsives, police Calibri universelle, logo CID embarqué, notifications de statut de compte.
- **Réinitialisation de Mot de Passe par Email** : Parcours sécurisé `/forgot-password` et `/reset-password/[token]` avec jeton 1h et hachage bcrypt.
- **Refonte Profil & Audit** : Vues de profil personnalisées par rôle (`/profil`), élimination des waterfalls de rendu dans `LogsList.tsx` et traçabilité des services.
- **Durcissement FeedbackApp** : Exclusion du rôle technique Admin des destinataires de feedback (`peutRecevoirFeedback: false`), modération RH/DG, système de notation structurée.

### 7. Durcissement sécurité (2026-09-30)
- **Flux SSE `/api/pointage/stream`** : exige une session (`auth()`, 401 sinon), même garde que `/api/events`. Rappel : `authorized()` laisse passer `/api/*`, chaque route se protège elle-même.
- **`/api/network-config`** : outil de dev (URL réseau du QR code en local), répond 404 quand `NODE_ENV === "production"`.
- **`backend/prisma/set-admin.ts`** (plus appelé par `init`, lancement manuel à la première installation) : sans `ADMIN_EMAIL`/`ADMIN_PASSWORD`, message et sortie en code 0 (ne bloque jamais `init`). Un admin existant garde son mot de passe (changement fait depuis `/profil` préservé), sauf `ADMIN_FORCE_PASSWORD_RESET=true`. Rattrapage `Role.estAdmin` conservé.
- **Pointage géolocalisé** : la précision GPS est obligatoire (absente ⇒ refus) avant le contrôle de précision. Limite connue : coordonnées et précision viennent du navigateur, donc restent falsifiables — l'activation de la géolocalisation est une décision RH.
- **IP de confiance** : `getTrustedClientIp` (`backend/src/pointage-utils.ts`) retient l'IP la plus à droite de `x-forwarded-for` (ajoutée par Traefik, seul proxy devant l'app), repli `x-real-ip`. Utilisée par `enregistrerPointageAction` ; les autres lectures de l'en-tête (login, audit, FeedbackApp) restent à migrer. `getClientIp` (IP la plus à gauche) est falsifiable par le client.

### 7. Pointage V2 — lot 3 : une seule règle de retard, pointage automatique, départ confirmé (2026-10-08)

Plan et règles : [docs/PLAN_POINTAGE_V2.md](docs/PLAN_POINTAGE_V2.md) (§2 validé, lot 3 au §4). Aucune migration.

- **Une seule règle** (`backend/src/pointage-utils.ts`) : `checkLateStatus(now, horaires, plages)` — à l'heure jusqu'à
  la référence + `toleranceRetardMinutes` INCLUSE, retard compté depuis la FIN de la tolérance (07:45 + 15 : 08:00 à l'heure,
  08:10 = 10 min ; **modifié le 2026-10-15** : avant, 25 min, compté depuis la référence ; les retards déjà enregistrés gardent leur valeur) ; référence repoussée par une permission du matin. `heureReferenceDepartMinutes` /
  `estDepartAnticipe` (fin de journée avancée au début d'une permission qui la couvre), `departTropTot`
  (`DELAI_MINIMUM_DEPART_MINUTES = 30`), `horairesPointage(parametrage)` + `HORAIRES_PAR_DEFAUT` (07:45, 16:45, 15).
  Utilisée par l'écran (`pointer/page.tsx`), `enregistrerPointageAction`, la correction RH et le pointage exceptionnel
  RH — plus aucun calcul local de retard dans ces fichiers.
- **Pointage collaborateur** (`enregistrerPointageAction`) : plus aucun motif (champ retiré du schéma zod) ; un départ
  moins de 30 min après l'arrivée est refusé avec l'heure à partir de laquelle il sera possible ; un retard ou un
  départ anticipé crée `JustificationPointage` (EN_ATTENTE) dans la même transaction que le pointage ; l'alerte RH
  « Anomalie de pointage signalée » est supprimée (alertes de sécurité et information géolocalisation gardées).
  Seule cette action crée une justification : la correction RH et le pointage exceptionnel RH recalculent seulement
  retard et départ anticipé.
- **Écran** (`SmartPointage.tsx`) : l'arrivée en retard est enregistrée automatiquement comme l'arrivée à l'heure
  (message « Arrivée enregistrée à HH:MM, N min de retard… ») ; le départ anticipé exige « Pointer mon départ
  anticipé » puis « Confirmer mon départ » (rien n'est créé à l'ouverture de l'écran) ; le panneau géolocalisation
  passe avant l'écran « En poste » (sinon il ne s'affichait jamais pour un départ confirmé). La présence exceptionnelle
  d'un jour non ouvré devient un simple bouton « Pointer mon arrivée ». `PointageForm.tsx` supprimé.
- Vérifié : vitest (22 tests `pointage-utils`), tsc, eslint, `next build`. Parcours à l'écran non encore testés.

### 8. Pointage V2 — lot 4 : justification et décision (2026-10-08)

Aucune migration. Les envois automatiques (premier envoi à 15 min, relances, clôture) arrivent au lot 5 : sans eux, le
collaborateur trouve sa justification à faire dans « Mon historique ».

- **Moteur pur** `backend/src/justificationPointage.ts` (20 tests vitest) :
  - `resoudreDecideurJustification({ collaborateurId, service })` : le responsable ACTUEL du service ; sinon la RH
    (`PERMISSION_RH_POINTAGE`) pour `SANS_SERVICE`, `SANS_RESPONSABLE`, `RESPONSABLE_INACTIF`, `EST_RESPONSABLE`
    (le DG tombe dans ce dernier cas, responsable de « Direction DG »).
  - `refusDecideur(decideur, acteur, collaborateurId)` : recalculé à chaque action ; jamais le collaborateur, même
    porteur de la permission RH ; la RH ne décide pas à la place d'un responsable utilisable.
  - `transitionJustification` : soumission depuis `EN_ATTENTE` ou `NON_JUSTIFIEE` (motif nettoyé, 3 à 500 caractères) ;
    décision depuis `SOUMISE` seulement (refus : motif de 3 caractères minimum) ; `ACCEPTEE` et `REFUSEE` définitives.
  - Libellés de statut, actions d'historique, messages (variante RH « X, responsable du service Y, … »).
- **Application en base** (frontend) : `soumettreJustificationAction` (`pointage/justifier/[pointageId]/actions.ts`) et
  `accepter`/`refuserJustificationAction` (`pointage/justifications/actions.ts`). Écriture `updateMany` conditionnée au
  statut lu (deux décisions simultanées : une seule passe, l'autre reçoit « déjà acceptée ») ; une `HistoriqueEntry`
  `entity: "JustificationPointage"` par transition (`soumission_`, `acceptation_`, `refus_justification`), entité
  ajoutée à `ENTITES_HISTORIQUE_POINTAGE` (`reinitialisation.ts`). Lecture et décideur : `frontend/src/lib/justificationsPointage.ts`.
- **Notifications** (`IMPORTANT`, catégorie `POINTAGE`) : à la soumission, le responsable (lien `/pointage/justifications`)
  ou, cas RH, `notifyByPermission(PERMISSION_RH_POINTAGE)` sauf le collaborateur ; à la décision, le collaborateur (lien
  vers sa page de justification, motif du refus).
- **Écrans** :
  - `/pointage/justifier/[pointageId]` : propriétaire du pointage avec `pointage.pointer` (sinon 404) ; date, heure,
    minutes de retard ou départ, statut, motif, refus éventuel, et qui examinera (responsable nommé ou « la RH ») ;
    formulaire tant que le statut le permet.
  - `/pointage/justifications` : file du décideur actuel (filtrée en code), Accepter / Refuser avec motif ; onglet
    « Traitées » (décisions prises par ce compte, ou sur des collaborateurs dont il est aujourd'hui décideur). Accès :
    responsable d'au moins un service ou `PERMISSION_RH_POINTAGE`. Menu « Justifications » avec compteur ; la branche
    Pointage reste visible pour un responsable sans permission `pointage.*`.
  - « Mon historique » : colonne « Justification » (badge, lien « Justifier » ou « Voir »).
- **Lien de l'email sans être connecté — bug corrigé** : le middleware d'Auth.js renvoie vers /login avec un
  `callbackUrl` ABSOLU (`http://hôte/…`), que l'action de connexion jetait (seuls les chemins relatifs étaient acceptés) :
  tout lien profond revenait sur l'accueil. `cheminRetourConnexion` (`backend/src/cheminRetour.ts`, 3 tests) garde le
  chemin si l'URL vise le même hôte que la requête, sinon « / » (aucune redirection ouverte).
- **Limites** : une justification du seul compte RH (responsable du service RH) ne peut être décidée par personne si
  aucun autre compte ne porte `pointage.corriger_pointage` ; `notifyByPermission` lit les permissions du rôle, donc un
  compte qui a reçu cette permission par délégation voit la file RH mais n'est pas notifié.
- Vérifié : vitest (398 tests, seul échec connu `feedback.test.ts`), tsc, eslint, `next build` ; Playwright 35/35 sur
  PostgreSQL 16 jetable (`collaborateur@`, `responsable-commercial@`, `rh@`) : retard sans formulaire et justification
  EN_ATTENTE, historique, lien sans session → /login → retour sur la page, envoi, notification au seul responsable,
  404 pour un autre compte, acceptation, refus avec motif affiché au collaborateur, cas RH (le responsable ne voit pas sa
  propre justification, message « responsable du service Commercial »), deux décisions RH simultanées (une seule
  tracée), file refusée au collaborateur, 390 px sans défilement horizontal, aucune erreur JavaScript.

### 9. Pointage V2 — lot 5 : envois, relances et clôture (tâche planifiée, 2026-10-09)

- **Moteur pur** (`backend/src/justificationPointage.ts`) : `prochaineActionJustification(etat, params, now)` → `ENVOI(n)`,
  `CLOTURE` ou `AUCUNE`, exactement les 5 règles du plan (1er envoi à pointage + délai ; relances tous les
  `intervalleRelanceJustificationMinutes`, au plus `nombreMaxRelancesJustification` envois premier compris, avant la fin
  de journée ; clôture à `heureFinApresMidi` du jour du pointage, au moins un intervalle après le dernier envoi ;
  rattrapage automatique si la tâche était en panne). Heure locale du serveur, comme le module. Messages :
  `messageDemandeJustification`, `messageAlerteDecideurJustification`, `messageClotureJustification`. Tests :
  `relancesJustification.test.ts` (retard 08:10, départ 16:40, statut déjà soumis, maximum atteint, panne la veille).
- **Route** `GET /api/cron/relances-justification`, toutes les 5 minutes (planificateur intégré depuis le 2026-10-14, section 15 ; la route sert au déclenchement manuel). Protégée
  par `refusCron` (`frontend/src/lib/cronAuth.ts` → `secretCronValide`, `backend/src/cronAuth.ts` : `Authorization:
  Bearer <CRON_SECRET>`, temps constant, refus si `CRON_SECRET` absent) — aussi utilisée par `/api/cron/absences`.
  Idempotence : chaque envoi est réservé par `updateMany` sur le `nombreEnvois` attendu, la clôture par `updateMany`
  EN_ATTENTE → NON_JUSTIFIEE (`clotureeAt`) ; rien ne part si la réservation échoue. Envois (§2) : collaborateur 1er
  envoi `CRITIQUE` (interne + push + e-mail, lien `/pointage/justifier/{id}` préfixé par `AUTH_URL`), relances
  `IMPORTANT` ; décideur (responsable actuel du service, sinon RH du pointage sans le collaborateur) au 1er envoi et à
  la clôture seulement. Journal : une ligne `[Cron relances-justification]` chiffrée par exécution (examinées, envois,
  clôtures, déjà traitées, erreurs), erreurs repérées par identifiant de justification seulement.
- **Clôture sans entrée d'historique** : `HistoriqueEntry.userId` est obligatoire et la tâche n'a pas d'auteur (comme le
  cron des absences) ; la clôture est tracée sur la ligne (`statut`, `clotureeAt`). Aucune migration.
- Vérifié : vitest (14 nouveaux tests), tsc, eslint, `next build` ; intégration sur base jetable (401 sans en-tête, mauvais
  secret ou sans « Bearer » ; deux appels simultanés = 3 envois et 1 clôture au total ; troisième appel sans effet ;
  responsable alerté, RH alertée pour un responsable en retard, aucun autre compte notifié).

### 10. Pointage V2 — lot 6 : « Se souvenir de moi » coché par défaut vers le pointage (2026-10-09)

- Page de connexion : le chemin de retour est lu UNE fois, par `cheminRetourConnexion` (point de validation unique) ; la
  case est cochée par défaut (`defaultChecked`) quand ce chemin VALIDÉ commence par `/pointage/`
  (`seSouvenirDeMoiParDefaut`, `backend/src/cheminRetour.ts`) — arrivée par le QR (`/pointage/qr`, posé par le
  middleware) ou un lien de justification. Un chemin refusé vaut « / » et ne coche jamais. Le champ caché porte lui aussi
  le chemin validé. L'utilisateur peut décocher. Durées de session inchangées (`auth.config.ts` non modifié).
- « Session mémorisée jusqu'au … » non affiché : il faudrait exposer `rememberMe` ou l'expiration du jeton, ce que le
  plan exclut (« seulement si c'est simple »).
- Vérifié : vitest (règle sur chemins validés, y compris refusés), Playwright sur base jetable 12/12 (liens pointage,
  QR, lien absolu du middleware : cochée ; sans lien, /treso, liens refusés : décochée ; décochage manuel envoyé sans
  `rememberMe` ; retour sur /pointage/pointer).

### 11. Pointage V2 — lot 7 : écrans RH, reporting, documentation (2026-10-09)

Une seule source de lecture, aucun recalcul : les écrans et l'export lisent le statut stocké de `JustificationPointage`
et les champs `estRetard`/`minutesRetard` calculés au pointage par `checkLateStatus` (lot 3). Aucune migration, aucune
permission nouvelle.
- **`justificationAffichee(pointage)`** (`backend/src/justificationPointage.ts`) : statut, libellé
  (`LIBELLE_STATUT_JUSTIFICATION`, lot 4), motif (celui de la justification, sinon l'ancien `Pointage.motif`) et
  « Décidée par » (seulement pour `ACCEPTEE`/`REFUSEE`). Sans justification : libellé « — », ancien motif.
- **`utilisateursCouvertsParAbsence(plages, horaires)`** (`backend/src/pointage-utils.ts`) : comptes dont la journée est
  entièrement couverte (`journeeCouverteParAbsence`, la règle du cron des absences, lot 1).
- **Présence du jour** (`pointage/rh/presence`) : onglet Retards avec colonne « Justification » (badge
  `VARIANTE_STATUT_JUSTIFICATION`, « par X ») et motif lu par `justificationAffichee` ; badge sous l'heure d'un départ
  anticipé ; nouvel onglet et compteur **« Absence autorisée »** (« Congé 00:00–23:59 », « Permission … ») — ces
  comptes ne sont ni absents (même si une ligne `Absence` existe) ni manquants ; un compte présent n'y figure jamais.
- **Reporting et export** (`getDetailsRetards`, `ReportingTables.tsx`, feuille « Détails des retards ») : colonnes
  « Justification », « Motif », « Décidée par », mêmes valeurs à l'écran et dans le fichier.
- **Réinitialisation** : `ENTITES_HISTORIQUE_POINTAGE` contient toujours `JustificationPointage` (vérifié) ; le dépôt n'a
  aucun test de réinitialisation.
- **Limites connues, non traitées (hors lot 7)** : ~~détail limité aux retards ; export tronqué à 50 lignes~~ (corrigés
  au lot 8, section 12) ; le reporting n'inclut que
  les comptes portant `pointage.pointer` ; une permission partielle n'apparaît pas en « Absence autorisée » ; aucun écran
  ne crée encore de `PlageAbsenceAutorisee`.
- Documentation : `docs/GUIDE_FONCTIONNEL_POINTAGE.md` et `docs/POINTAGE_ARCHITECTURE.md` (motif obligatoire retiré,
  circuit, paramètres, tâche planifiée).
- Vérifié : vitest (`lectureRhPointage.test.ts`, 5 tests), Playwright 14/14 sur base jetable (rh@ : justifications
  SOUMISE et ACCEPTEE « par RH Test », repli sur l'ancien motif, départ anticipé « Justification attendue », congé et
  permission de journée en « Absence autorisée », écran du reporting et export cohérents).

### 12. Pointage V2 — lot 8 : départs anticipés dans le reporting, export complet (2026-10-09)

Aucune migration, aucune permission.
- **Une seule requête et une seule ligne** (`backend/src/pointageReporting.ts`) : `construireRequeteDetails(type,
  filters, pagination?)` (`RETARD` = arrivée `estRetard`, `DEPART_ANTICIPE` = départ `estDepartAnticipe`, tous deux
  posés au pointage par les règles du lot 3, jamais recalculés ; mêmes filtres, tri du plus récent au plus ancien) et
  `ligneDetailPointage` (via `justificationAffichee` : statut, motif, « Décidée par »). `getDetailsRetards` et
  `getDetailsDepartsAnticipes(filters, pagination?)` : **sans pagination = toutes les lignes** (l'ancien `take` de 50 par
  défaut, qui tronquait l'export, a disparu ; l'écran passe `{ skip, take }` explicitement).
- **Écran** (`/pointage/rh/reporting`) : section « Détail des départs anticipés » sous celle des retards, chacune paginée
  à 50 (`page`, `pageDeparts`, indépendants) ; au-delà, « N lignes affichées sur M, export complet disponible ».
- **Export** : feuille « Départs anticipés » après « Détails des retards », toutes les lignes, mêmes colonnes **sauf
  « Minutes de retard »** : l'avance d'un départ n'est pas enregistrée au pointage, et la déduire de `heurePrevue`
  (fin de journée non ajustée d'une permission) serait un second calcul divergent. Même choix à l'écran.
- `docs/GUIDE_FONCTIONNEL_POINTAGE.md` et `docs/POINTAGE_ARCHITECTURE.md` décrivent encore deux feuilles (non modifiés,
  hors périmètre du lot).
- Vérifié : vitest (`reportingDetailsPointage.test.ts`, 6 tests), tsc, eslint, `next build` ; Playwright sur PostgreSQL 16
  jetable (60 retards, 55 départs anticipés, rh@) : mentions « 50 sur 60 » et « 50 sur 55 », page 2 des départs (5
  lignes, page des retards conservée), « Total : 0 » sous la limite, départs refusé/accepté « par Responsable Commercial
  Test »/envoyé, 390 px sans défilement horizontal, export à 3 feuilles avec 60 et 55 lignes, colonnes et valeurs
  identiques à l'écran (ancien motif en repli), aucune erreur JavaScript.

### 13. Pointage V2 — lot 3 bis : jour non ouvré, départ avant 30 min, double départ (2026-10-11)

Corrige les 4 écarts relevés par la vérification du lot 3. Aucune migration, aucune permission.
- **Jour non ouvré** : `estJourNonOuvre(date, joursFeries)` (`backend/src/pointage-utils.ts`) — samedi, dimanche ou date
  de la table `JourFerie`, la même règle que la détection des absences (jour local), lue en base par `lireJourNonOuvre`
  (`frontend/src/lib/joursOuvres.ts`). `reglesPointage(type, now, horaires, plages, jourNonOuvre)` est désormais la
  SEULE fonction qui fixe retard, minutes et départ anticipé : tous nuls un jour non ouvré, donc aucune justification.
  Utilisée par `enregistrerPointageAction`, `pointer/page.tsx`, la correction RH et le pointage exceptionnel RH. Seule
  `enregistrerPointageAction` crée une justification : la tâche de relances n'a rien à traiter un jour non ouvré.
- **Présence exceptionnelle** : `refusArriveeHoraire` refuse l'arrivée à partir de `heureFinApresMidi` un jour ouvré
  seulement (même libellé `MESSAGE_JOURNEE_TERMINEE`). Le pointage compte dans « Présences » et jamais dans les retards.
- **Départ avant 30 min** : `heureDepartPossible(arrivée)` (= arrivée + 30 min). Le serveur garde le refus et son
  libellé. La page ne passe jamais en `AUTO_DEPART` dans ce cas (mode `EN_POSTE`) ; `SmartPointage` affiche « Départ
  possible à partir de HH:MM » en information (`role="status"`, ton `info`, pas de toast), bouton « Pointer mon
  départ » désactivé puis réactivé par un minuteur, **sans rechargement** (un rechargement pourrait déclencher un départ
  automatique pendant que la page reste simplement ouverte).
- **Tranché le 2026-10-11 : un jour non ouvré, jamais de départ automatique**, quelle que soit l'ancienneté de
  l'arrivée : la page reste « en poste » avec le bouton « Pointer mon départ » puis confirmation (départ jamais
  anticipé). Le départ automatique (`AUTO_DEPART`) ne vaut qu'un jour ouvré, 30 min après l'arrivée, départ non
  anticipé. Seule règle : `choisirModeDepart(arrivée, now, horaires, plages, jourNonOuvre)` (`pointage-utils.ts`),
  utilisée par `pointer/page.tsx` (prop `jourNonOuvre` de `SmartPointage` pour le libellé du bouton).
- **Double départ** : dans `enregistrerPointageAction`, relecture des pointages du jour, refus (`refusPointage`, libellés
  inchangés) et création dans une seule transaction sous `pg_advisory_xact_lock(hashtext('pointage:<user>:<jour>'))`.
- **Tests** : vitest `jourNonOuvrePointage.test.ts` (samedi, dimanche, jour férié, jour ouvré, acceptation de
  l'arrivée, heure de départ possible). **Playwright conservé dans le dépôt** : `e2e/` (README, `base-jetable.sh`,
  `arreter.sh`, `pointage-lot3bis.mjs` ; Playwright installé sans l'enregistrer, base PostgreSQL jetable uniquement).
  Résultat 22/22, lancé un dimanche : présence exceptionnelle sans retard ni justification ; réouverture de la page
  plus de 30 min après l'arrivée : aucun départ créé, bouton « Pointer mon départ » ; départ confirmé non anticipé, tâche
  de relances sans justification, reporting (1 présence, 0 retard, 0 départ anticipé) ; message d'information, bouton
  désactivé puis réactivé sans rechargement, aucun toast rouge ; deux confirmations simultanées → un seul départ, l'autre
  « déjà pointé ». Le jour férié est testé par vitest, et par le script s'il est lancé en semaine (férié inséré).

### 14. Pointage V2 — décision des justifications en trois niveaux (2026-10-12)

Aucune migration, aucune permission nouvelle.
- **Qui décide, par priorité** (`resoudreDecideurJustification`, `backend/src/justificationPointage.ts`) : (1) le
  responsable actif du service, s'il n'est pas le collaborateur ; (2) sinon la RH, s'il existe un compte actif AUTRE que
  le collaborateur dont le RÔLE porte `pointage.corriger_pointage` (`chargerComptesRH`, `frontend/src/lib/justificationsPointage.ts`,
  même lecture que `notifyByPermission`) ; (3) sinon le DG, repéré par `PERMISSION_DG_JUSTIFICATION` = `treso.decider_dg`
  (la permission de l'étape DG du circuit : seed et migration `20261006120000` la donnent au seul rôle DG, et elle n'est
  pas délégable). Personne ne décide sa propre justification (`refusDecideur`), à aucun niveau ; ni la RH ni le DG ne
  décident à la place d'un responsable présent ; le DG ne décide pas au niveau RH.
- **Notifications** : `destinatairesDecideur` (pur) → responsable, sinon comptes RH, sinon DG, toujours sans le
  collaborateur ; utilisé par la soumission et par la tâche de relances. Le DG n'est notifié que dans le repli.
- **Écran** `/pointage/justifications` : `estDecideurJustifications` admet aussi le DG quand le repli est possible (au
  plus un compte RH actif) ou s'il a déjà décidé ; carte « décision DG (aucun autre compte RH) ». Page du collaborateur :
  « examinée par le DG ».
- **Menu « Justifications »** (`compteurMenuJustifications`, pur ; `compteurMenuJustificationsSession`) : un compte RH
  (par son rôle) le voit toujours ; le DG seulement si sa file de décision n'est pas vide ou s'il a déjà décidé une
  justification — **même s'il est responsable d'un service** (dans le seed, dg@ est responsable de « Direction DG » :
  une justification d'un membre de ce service remplit sa file) ; un autre responsable de service le voit toujours.
- **Décider se lit sur le RÔLE, corriger accepte la délégation (2026-10-12)** : `refusDecideur`
  (`ActeurJustification.rolePermissions`), la file (`chargerJustificationsDecideur`), l'accès à l'écran et le menu lisent
  `session.rolePermissions`, jamais `session.permissions` (qui inclut les délégations) — un délégué de
  `pointage.corriger_pointage` ne décide pas une justification et ne voit pas l'écran de décision à ce titre.
  `PERMISSIONS_DECISION_NON_DELEGABLES` n'est PAS modifiée : `/delegations` permet toujours de déléguer cette
  permission (donneur dont le rôle porte `treso.deleguer_acces` ET elle, ex. rôle combiné Finance/RH), et les actions RH
  de correction, de pointage exceptionnel et d'absences gardent `hasPermission` (délégations comprises).
- Vérifié : vitest (`decideurJustificationNiveaux.test.ts`, 24 tests dont délégué refusé à la décision mais autorisé à
  corriger, et le menu ; 549 au total, seul échec connu `feedback.test.ts`), tsc, eslint, `next build` ; Playwright
  `e2e/pointage-decision-dg.mjs` 18/18 sur base jetable (dont menu du DG absent file vide, présent file non vide et après
  une décision) (rh@ seul RH en retard :
  DG notifié, rh@ non notifié et sans sa justification dans sa file, assistant-finance@ refusé, DG accède à l'écran et
  au menu, accepte ; collaborateur ordinaire : responsable notifié, ni DG ni RH) ; `e2e/pointage-lot3bis.mjs` 22/22.

### 15. Fiabilisation du pointage — phase 2 : planificateur intégré (2026-10-14)

Plan : `docs/PLAN_FIABILISATION_POINTAGE.md`. Les tâches planifiées vivent **dans l'application** (plus de cron-job.org).
- **Logique pure** `backend/src/planificateur.ts` (14 tests, horloge simulée) : `tachesDues(now, dernieres)`, `dernierCreneau`,
  `prochaineExecution`, `tacheEnRetard`, `libelleBilan`, `erreurCourte`. Cadence (heure locale du serveur = Abidjan) :
  relances toutes les 5 minutes (créneaux alignés sur les multiples de 5), absences lundi-vendredi 17:30 et 20:00, purge
  quotidienne 03:00 (journaux et traces de quota FeedbackApp), rappels des congés en attente lundi-vendredi 08:30 (Module Congés). Une tâche est due quand le créneau le plus récent passé n'est couvert par aucune exécution
  (`debut` ≥ créneau, tous statuts) : rattrapage automatique après arrêt, pas de doublon avec un déclenchement manuel.
- **Exécution** `frontend/src/lib/taches/` : `relancesJustification.ts`, `absences.ts`, `purge.ts`, `rappelsConges.ts` (logique des anciennes
  routes, sans duplication) ; `executer.ts` (`executerTache(tache, declenchement)`, SEUL point d'exécution : verrou
  `pg_try_advisory_xact_lock(hashtext('tache:<nom>'))` tenu par une transaction ouverte pendant toute l'exécution — verrou
  pris ⇒ ligne `IGNOREE`, rien n'est lancé ; ne lève jamais ; écrit une ligne `ExecutionTache`) ; `planificateur.ts`
  (minuterie de 60 s, premier passage 15 s après le démarrage, une seule minuterie par processus via `globalThis`, tâche
  déjà en cours dans le processus non relancée, aucune exception ne sort).
- **Démarrage** `frontend/src/instrumentation.ts` (`register()`, runtime `nodejs` seulement). `PLANIFICATEUR_ACTIF=false`
  le désactive. Les routes `/api/cron/relances-justification` et `/api/cron/absences` restent (déclenchement manuel,
  `CRON_SECRET`) et passent par `executerTache` (déclenchement `MANUEL`).
- **Modèle** `ExecutionTache` (migration `20261014090000_execution_tache`, rejouable) : `tache` (RELANCES_JUSTIFICATION,
  ABSENCES, PURGE, RAPPELS_CONGES), `declenchement`, `debut`, `fin`, `statut` (SUCCES, ECHEC, IGNOREE), `bilan` (JSON), `erreur` (texte
  court sans donnée personnelle). La purge supprime les exécutions de plus de 90 jours (jamais le marqueur de clôture initiale, § 18, qui vit dans `MarqueurUnique`).
- **Limite connue** : l'écriture de la ligne d'exécution se fait à la FIN ; une exécution qui plante le processus entier n'en
  laisse pas.

### 16. Fiabilisation du pointage — phase 3 : journal technique et moniteur des tâches (2026-10-14)

Objectif : voir dans l'admin ce qui échoue sans faire tomber l'application (les erreurs d'e-mail, de push et de tâches ne finissaient
que dans les logs du serveur).
- **Modèle** `JournalTechnique` (migration `20261014100000_journal_technique`, rejouable) : `niveau` (ERREUR, AVERTISSEMENT), `source`
  (EMAIL, PUSH, TACHE, IMPORT, AUTRE), `code` stable, `message`, `contexte` JSON, `createdAt`.
- **Logique pure** `backend/src/journalTechnique.ts` (6 tests) : codes (`SMTP_ECHEC`, `SMTP_NON_CONFIGURE`, `FCM_ECHEC`, `FCM_JETON_INVALIDE`,
  `FIREBASE_NON_CONFIGURE`, `TACHE_ECHEC`, `TACHE_ERREURS_PARTIELLES`) ; `contexteAssaini` ne garde que des clés d'une LISTE BLANCHE
  (identifiants, nom de tâche, code FCM, compteurs : jamais mot de passe, contenu d'e-mail ni jeton entier) ; `messageAssaini` masque les
  adresses e-mail.
- **Une seule fonction d'écriture** `journaliserIncident()` (`frontend/src/lib/journalTechnique.ts`) : ne lève jamais (échec ⇒ `console.error`
  seulement) ; anti-inondation : au plus une ligne par `code` et par minute dans un processus, les répétitions sont comptées dans
  `contexte.repetitions`. Branchée sur : `sendEmail` (échec SMTP ; envoi simulé en production ⇒ `SMTP_NON_CONFIGURE`), `sendFcmPush` (échec,
  jetons supprimés), `firebaseAdmin.ts` (JSON absent ou invalide en production), `executerTache` (tâche en échec ou terminée avec des erreurs).
- **`Notification.emailSent`** ne passe plus à `true` pour un e-mail SIMULÉ (SMTP absent) : l'indicateur « critiques sans e-mail envoyé » est honnête.
- **Écran `/admin/journal-technique`** (`isAdmin`, 3 onglets en GET) : *Moniteur des tâches* (dernière exécution avec bilan lisible, dernière réussie,
  prochaine attendue, badge « En retard » = `tacheEnRetard`, historique de 50, bouton « Lancer maintenant » = `lancerTacheAction` → même
  `executerTache` en déclenchement MANUEL, `isAdmin` revérifié) ; *Incidents* (filtres niveau/source/période, 50 par page, plus récents d'abord) ;
  *Santé de la configuration* (oui/non, JAMAIS une valeur : SMTP, Firebase serveur, Firebase navigateur — clés `NEXT_PUBLIC_FIREBASE_*` figées dans
  l'image —, `AUTH_URL`, planificateur ; sur 7 jours : notifications critiques sans e-mail, importantes ou critiques sans push). Carte « Journal
  technique » sur `/admin` (erreurs 24 h, tâches en retard, rouge si anomalie) et entrée de menu.
- **Purge** : les incidents de plus de 90 jours sont supprimés avec les exécutions (tâche `PURGE`).
- **Invariant à préserver** : le retard va au supérieur, pas à la RH — prouvé par `e2e/planificateur-journal.mjs` (un membre de Commercial en
  retard : 1 notification pour `responsable-commercial@`, aucune pour `rh@` ni le DG).

### 17. Fiabilisation du pointage — phase 5 : « Mon équipe » du responsable (2026-10-14)

- **Accès** : être **responsable ACTUEL d'au moins un service** (`Service.responsableId`, désignation dans Admin > Services) — **aucune permission**.
  Revérifié côté serveur sur chaque page (`chargerEquipeResponsable`, `frontend/src/lib/equipe.ts`, relu à chaque requête : un changement de
  responsable ou de service prend effet immédiatement) ; sinon `notFound()` (404). Entrée de menu « Mon équipe » (`NavFlags.canVoirMonEquipe`,
  branche Pointage) visible à cette seule condition.
- **Périmètre** : les membres ACTIFS des services dont il est responsable, **sans lui-même**, parmi les comptes qui pointent (`USER_CAN_POINT_WHERE`,
  le périmètre du reporting RH). La RH garde sa vue globale ; le DG voit son service (Direction DG) comme tout responsable.
- **`/pointage/mon-equipe`** : *Aujourd'hui* (état de chaque membre — `etatJourMembre`, `backend/src/equipe.ts`, 7 tests : à l'heure, en retard + minutes,
  parti en avance, absence autorisée, absent, jour non ouvré, pas encore pointé —, arrivée, départ, état de la justification) ; *À décider* (compteur
  `compteurMenuJustificationsSession`, lien vers `/pointage/justifications`) ; *Sur la période* (GET `du`/`au`, mois en cours par défaut, `periodeEquipe`) :
  retards, minutes, départs anticipés, absences, justifications refusées ou non justifiées, lien « Historique ».
  **`/pointage/mon-equipe/[userId]`** : historique d'un membre en LECTURE SEULE (404 pour tout compte qui n'en est pas le responsable, lui-même compris).
- **Aucun second calcul** : la lecture de la page « Présence du jour » de la RH a été EXTRAITE dans `frontend/src/lib/presenceJour.ts`
  (`chargerPresenceJour(date, userIds?)`) et la page de la RH l'utilise désormais elle aussi ; la période passe par `getReportingAgrégé` (le reporting
  RH) et le nouveau `getSyntheseEquipe` (`pointageReporting.ts`) ; `PointageReportingFilters` gagne `userIds` (`filtreIdentifiants` : intersection avec
  `userId`). Retard, minutes et départ anticipé sont ceux stockés au pointage (règles du lot 3), jamais recalculés. `PresenceData.departAnticipe` ajouté.
- **Pas d'export** dans cette version.
- Vérifié par `e2e/mon-equipe.mjs` : chiffres identiques à ceux du reporting RH (même période, même service), 404 hors responsabilité, accès qui suit
  un changement de responsable, 390 px.

### 18. Fiabilisation du pointage — clôture initiale au premier passage en production (2026-10-14)

Décision de Thierry : au tout premier passage du planificateur **en production** (`NODE_ENV === "production"`), clôture SANS AUCUN ENVOI de
l'arriéré, pour ne pas inonder les collaborateurs au démarrage. `backend/src/clotureInitiale.ts` (`cloturerEnAttenteInitiale`, 5 tests) ;
appelée par `assurerClotureInitiale()` (`frontend/src/lib/taches/planificateur.ts`) AVANT toute tâche : en cas d'échec le passage s'arrête (les
relances n'envoient rien sur l'arriéré) et le suivant réessaie.
- **Justifications** `EN_ATTENTE` dont le pointage est d'avant le jour courant (00:00 heure locale) → `NON_JUSTIFIEE` + `clotureeAt`, aucune notification.
  Les justifications SOUMISE/ACCEPTEE/REFUSEE et celles du jour courant ne sont pas touchées.
- **Absences** `A_CONTROLER` d'avant le jour courant → **`CONFIRMEE`**, sans notification (`controleParId` vide ; motif « Clôture automatique à la mise en
  production… » seulement si l'absence n'en avait pas). **Statut vérifié** : `CONFIRMEE` est l'« Absence injustifiée (confirmée) » de l'écran RH, le SEUL
  statut qui garde l'absence comptée sans prétendre qu'elle est excusée ; `JUSTIFIEE` effacerait la sanction sans motif, et laisser `A_CONTROLER` ne clôturerait
  rien. Les compteurs et exports comptent les absences quel que soit leur statut. Aucun autre statut ne convenait mieux.
- **Une seule fois** : table `MarqueurUnique` (migration `20261014110000_marqueur_unique`, jamais purgée), clé `pointage.cloture_initiale`. L'insertion
  (`ON CONFLICT DO NOTHING`) fait office de verrou, dans la MÊME transaction que les clôtures et que la ligne de journal : un échec annule tout (le marqueur
  aussi) ; si deux instances démarrent ensemble, la seconde attend la première, puis constate le marqueur (ou exécute si la première a annulé).
- **Journal technique** : une ligne `TACHE` / `CLOTURE_INITIALE` (niveau AVERTISSEMENT) avec `justificationsCloturees` et `absencesConfirmees`, même à 0.
- Hors production (`NODE_ENV` ≠ `production`), rien n'est exécuté. `PLANIFICATEUR_ACTIF=false` empêche aussi cette clôture.
- Vérifié par `e2e/cloture-initiale.mjs` (18 contrôles : statuts, aucune notification, journal, marqueur, redémarrage sans rejeu, concurrence avec marqueur
  validé puis annulé par l'autre instance).

### 19. Réinitialisation du Pointage seul, avant sa mise en service (2026-10-14)

Distincte de la réinitialisation globale (« Réinitialisation avant mise en production », déjà exécutée et verrouillée, `systeme.reinitialiser`, jamais touchée).
- **Permission** `pointage.reinitialiser` (migration `20261014120000_pointage_reinitialisation`, module Pointage) : attribuée **explicitement** (une
  `RolePermission`, jamais le contournement `estAdmin`) aux rôles portant `estAdmin` — **autre exception délibérée** à l'invariant « le rôle Admin n'a aucune
  RolePermission » (avec `feedback.moderer`) ; retirable dans `/admin/roles` ; **jamais délégable** (`PERMISSIONS_DECISION_NON_DELEGABLES`). Le DG ne l'a pas.
  **Conséquence** : tout compte du rôle Admin peut purger le Pointage → neutraliser les comptes de test en production AVANT de déployer (`DEPLOIEMENT.md` § 8).
- **Écran** `/admin/reinitialisation-pointage` (gardé par la permission EN PLUS du layout `/admin` ; redirection et toast sinon) ; **sauvegarde**
  `GET /api/admin/reinitialisation-pointage/sauvegarde` (JSON, `X-Backup-Sha256`, 401/403/409). Lien de menu « Purge du Pointage » tant que le Pointage n'est pas en service.
- **Mécanique** (`backend/src/reinitialisationPointage.ts`, 5 tests) — celle de `reinitialisation.ts` : sauvegarde JSON + SHA-256 ; la purge relit les données dans sa
  transaction et refuse si l'empreinte diffère ; mot exact `REINITIALISER-POINTAGE` revérifié côté serveur ; UNE transaction sérialisable, enfants avant parents ;
  verrou consultatif `pg_try_advisory_xact_lock` : de deux exécutions simultanées une seule réussit.
- **Purgé** : `CorrectionPointage`, `JustificationPointage`, `Pointage`, `Absence`, `PlageAbsenceAutorisee`, notifications `POINTAGE` et `RH`, historique des entités
  `Pointage`/`PointageQR`/`PointageGeo`/`JustificationPointage`, `ExecutionTache`, `JournalTechnique`. **Gardé** : comptes, rôles, permissions, services et responsables,
  `ParametrageHoraire`, `JourFerie`, `FcmToken`, Trésorerie, Encaissements, FeedbackApp, et les tables d'audit ci-dessous.
- **Écart assumé** : `ExecutionTache` et `JournalTechnique` sont sauvegardées et purgées mais **hors empreinte** — le planificateur y écrit toutes les 5 minutes, l'empreinte
  ne tiendrait sinon jamais le temps de télécharger la sauvegarde et de confirmer.
- **Audit permanent** : `ReinitialisationPointage` (date, auteur, décompte par table, empreinte ; jamais purgée, une ligne par purge, aussi dans `HistoriqueEntry`) ; les comptes qui
  y figurent ne sont plus supprimables. **Répétable** tant que le Pointage n'est pas en service.
- **« Mettre le Pointage en service »** (même permission, mot `METTRE-EN-SERVICE-POINTAGE`) : marqueur définitif `PointageMiseEnService` (`verrou` unique). Ensuite la purge est
  refusée (action, et sauvegarde en 409), le lien de menu disparaît et l'écran n'affiche plus que l'audit.
- **Après une purge — plus aucune dépendance au superviseur** : la tâche des absences part de la date la plus RÉCENTE entre `SYSTEM_START_DATE` (plancher), le **lendemain du jour de la
  dernière purge** (`ReinitialisationPointage.effectueeAt`, la date enregistrée à l'audit : la purge a supprimé les pointages de ce jour-là, la tâche y verrait à tort des absents) et le **jour de la
  mise en service** (`PointageMiseEnService.misEnServiceAt`, inclus). Fonction pure `dateDebutAbsences` (`backend/src/absencesDebut.ts`, 8 tests), lue par `lib/taches/absences.ts` à chaque exécution.
  Plus aucun rappel « régler SYSTEM_START_DATE » à l'écran : le message de succès et le formulaire indiquent que la date de purge est enregistrée.
- Vérifié par `e2e/reinitialisation-pointage.mjs` (43 contrôles dont la tâche des absences relancée après la purge : aucune absence recréée avant la date de purge, contre-épreuve avec la purge antidatée ; serveur lancé avec `PLANIFICATEUR_ACTIF=false`) : refus sans permission (écran, sauvegarde, actions), mot faux,
  empreinte invalide et périmée, deux purges successives, deux simultanées, mise en service puis refus, Trésorerie/FeedbackApp/comptes/configuration intacts.

### 20. Adresse du portail dans les liens et le QR code en développement (2026-10-15)

- **QR code de pointage** (`/api/network-config`, dev seulement, 404 en production) : `backend/src/reseauLocal.ts` choisit l'adresse réseau local en ignorant les
  cartes virtuelles (vEthernet/WSL/Hyper-V/Docker/VirtualBox/VMware…) puis en préférant 192.168.x.x, 10.x.x.x, 172.16-31.x.x ; port repris de l'hôte ; `DEV_NETWORK_IP` force l'adresse.
- **Liens absolus des e-mails** : UNE règle, `urlPublique()` (`frontend/src/lib/urlPublique.ts` → `backend/src/urlPublique.ts`), à utiliser pour tout lien hors application.
  Production : l'origine de `AUTH_URL` (puis `NEXTAUTH_URL`), jamais remplacée. Développement : si `AUTH_URL` est absente ou en localhost, l'adresse réseau local (ouvrable depuis un téléphone).
- **Bug de production corrigé** : le lien du mail « mot de passe oublié » lisait `NEXTAUTH_URL` seule, absente du compose de production (qui ne définit que `AUTH_URL`) → il pointait sur `http://localhost:3000`.
  Les autres fichiers (réinitialisation, profil, gabarits, invitation) utilisent maintenant la même règle ; ne plus écrire `process.env.… || "http://localhost:3000"` dans un fichier.
- **Limite en dev** : le retour après connexion reste validé contre l'origine `AUTH_URL` (open redirect) ; pour tester le lien d'un e-mail depuis un téléphone jusqu'à la page demandée, mettre `AUTH_URL` à l'adresse réseau (ex. `http://192.168.1.49:3000`), sinon le téléphone retombe sur l'accueil après connexion.

## Module FeedbackApp — module privé, auteur anonyme

Troisième module : chaque employé **connecté** peut donner un avis structuré sur un collègue (« Collaboration ») ou sur les
conditions de travail. L'auteur reste anonyme pour tout le monde, RH et DG compris.

### Quatre règles (2026-11-27, décision du responsable)

1. **Module privé** : il faut être connecté pour donner ou lire un avis. `/feedback` est dans le groupe `(dashboard)`
   (coquille du portail), n'est plus exclu du `matcher` de `frontend/src/proxy.ts`, et la page comme la Server Action
   revérifient elles-mêmes `getSession()`. `/feedback/nouveau` redirige vers `/feedback#soumettre-un-feedback`.
   `source` vaut toujours `INTERNAL` ; l'enum `FeedbackSource` est gardé (les anciens avis gardent `PUBLIC`). La liste
   publique des avis n'existe plus.
2. **RH et DG voient les vrais noms** des destinataires et les avis « Conditions de travail » : permission
   `feedback.voir_details` (voir plus bas). Personne d'autre, Admin compris.
3. **Un avis « Collaboration » par collègue évalué et par jour calendaire** (Abidjan, UTC+0).
4. **Un avis « Conditions de travail » par jour calendaire** ; ces avis ne sont lus qu'avec `feedback.voir_details`.

| Écran | `feedback.moderer` + `feedback.voir_details` (RH, DG) | `feedback.moderer` seul (Admin) | Autres |
|---|---|---|---|
| Modération `/feedback/admin` | vrai nom du destinataire, avis « Conditions de travail » | pseudonyme, aucun avis « Conditions de travail » | refusé |
| Export `/api/feedback/export` | même règle | même règle | refusé |
| `/feedback` (formulaire) | formulaire | formulaire | formulaire |
| « Mes critiques reçues » | inchangé (`peutRecevoirFeedback`) | inchangé | inchangé |

`feedback.voir_details` seule n'ouvre pas la modération : `feedback.moderer` reste la porte d'entrée.

- **Filtrage côté serveur** : `getAdminFeedbacks(filters, acces)`, `getFeedbackStats(acces)` et
  `getDestinatairesAyantRecuUnFeedback(acces)` prennent un `AccesFeedback` **obligatoire**. Sans `voirDetails`, la requête
  se limite à `COLLABORATION`, aucun nom n'est lu, les paramètres `type` et `destinataire` sont ignorés, et les
  statistiques ne comptent pas les avis « Conditions de travail ». L'entrée envoyée au navigateur porte un seul champ
  `destinataire` (nom réel **ou** pseudonyme) : jamais l'identifiant du destinataire.
- **Modération** : bouton « Voir » (`DetailFeedbackDialog.tsx` : date, type, destinataire, texte entier, réponses question par
  question). Les réponses viennent de `detailNotesFeedback` (`feedback-questions.ts`), qui ne garde que les questions
  connues et les valeurs valides : le JSON `ratings` brut n'est jamais envoyé. Ancien avis sans `ratings` : texte seul.
  Filtres « Type » (tous les modérateurs ; « Conditions de travail » proposé avec `voirDetails` seulement) et
  « Destinataire » (`voirDetails` seulement, personnes ayant reçu au moins un avis, triées par nom, repris par l'export) ;
  la colonne « Destinataire » n'est triable (sur le nom réel) qu'avec `voirDetails`.

### Masquer et rétablir

`modererFeedback` et `retablirFeedback` (`feedback.ts`), actions `modererFeedbackAction` / `retablirFeedbackAction`,
réservées à `feedback.moderer` ; motif obligatoire (3 à 500 caractères) ; bouton « Rétablir » à la place de « Modérer » sur
une ligne masquée, même fenêtre de confirmation (`ModererFeedbackDialog`, prop `operation`). **Un avis « Conditions de
travail » exige aussi `feedback.voir_details`** : sans elle, la réponse est « Message introuvable. », la même que pour un
identifiant inexistant, quel que soit l'état de l'avis (`acces` est un paramètre obligatoire des deux fonctions).

- **Historique** : chaque masquage et chaque rétablissement écrit une `HistoriqueEntry` dans la même transaction que le
  changement d'état (auteur de la MODÉRATION et motif ; jamais rien sur l'auteur de l'avis ni son destinataire). Entité
  `Feedback` pour un avis « Collaboration », **`FeedbackConditionsTravail`** pour l'autre type. Actions
  `moderation_masquage` / `moderation_retablissement`. Les deux entités sont conservées par la réinitialisation globale.
- **Rétablir ne change que `isModerated`** : `motifModeration` / `moderatedById` / `moderatedAt` gardent le dernier masquage
  (montrés à l'écran et à l'export seulement tant que l'avis est masqué). La ligne de rétablissement rappelle le masquage
  levé, ce qui couvre les masquages antérieurs à l'historique. Un nouveau masquage réécrit les colonnes ; l'historique
  garde les précédents. Aucune table nouvelle.
- **Journal d'audit** (`/admin/logs`) : sans `feedback.voir_details`, les lignes `FeedbackConditionsTravail` sont exclues
  (sinon l'Admin apprendrait qu'un tel avis existe et lirait le motif). `getLogsAction` exige désormais `isAdmin`
  **dans l'action** : auparavant, tout compte connecté pouvait l'appeler directement et lire tout le journal d'audit
  (e-mails et adresses IP compris), les layouts ne protégeant pas une Server Action.

### Règle absolue : l'auteur n'est jamais enregistré

- **Modèle `Feedback`** — colonnes : `id`, `content`, `recipientId`, `source`, `type`, `ratings`, `submittedAt`,
  `isModerated`, `motifModeration`, `moderatedById`/`moderatedAt` (qui a MODÉRÉ, sans rapport avec l'auteur).
  **Aucune colonne** `authorId`/`authorIp`/`authorSession` ni équivalent.
- **`submittedAt` est une colonne SQL `DATE`** : aucune heure n'est stockable.
- **Aucune IP lue** par `soumettreFeedbackAction`, aucun `logAuditAction` ni `HistoriqueEntry` sur l'envoi.
  `backend/src/feedback.ts` ne reçoit **jamais** l'identifiant de l'auteur.
- **Échec d'enregistrement** : seuls le **nom de l'étape** (`cle`, `quota`, `avis`, `transaction`) et le **code Prisma**
  (`P2003`, ou `INCONNU`) sont journalisés — jamais le message, la cause ni une valeur (un message Prisma peut citer ce
  qui était écrit). `createFeedback` abandonne l'erreur d'origine (`ErreurEnregistrementFeedback`, `feedbackErreur.ts`).
  En production : `journaliserIncident`, niveau `ERREUR`, source `AUTRE`, codes `FEEDBACK_QUOTA_ECHEC` /
  `FEEDBACK_AVIS_ECHEC` / `FEEDBACK_ENVOI_ECHEC`, **sans contexte** ; ailleurs, `console.error`. L'anti-inondation
  regroupe par code : deux échecs de la même étape dans la minute ne font qu'une ligne (celle du premier). PostgreSQL, lui,
  écrit ses propres erreurs dans ses journaux (une violation de clé étrangère y cite l'identifiant du destinataire
  manquant, jamais l'auteur ni l'empreinte).
- La connexion elle-même reste tracée comme partout (`LOGIN_SUCCESS` avec IP) : elle ne dit rien d'un avis. Les anciennes
  garanties « aucun cookie pour un visiteur » et les vérifications associées **n'ont plus d'objet** (plus de visiteur).

### Limite d'un avis par jour : la trace chiffrée (`FeedbackQuota`)

- Table `FeedbackQuota` : `cle` (unique) et `jour` (`DATE`), **aucune autre colonne, aucune relation**. Ne jamais en ajouter.
- `cle` = HMAC-SHA256 de `<auteur>|<cible>|<AAAA-MM-JJ>` (cible : id du destinataire, ou `CONDITIONS_TRAVAIL`), avec une clé
  dérivée `HMAC-SHA256(AUTH_SECRET, "feedback-quota-v1")` (`backend/src/feedbackQuota.ts`, pur, testé, jamais dans
  `client-safe.ts`). **Sans `AUTH_SECRET`, l'envoi est refusé.** Changer `AUTH_SECRET` en cours de journée remet les
  limites du jour à zéro.
- Trace et avis sont écrits dans **une seule transaction** (`createFeedback(tx, …)`) : un avis qui échoue ne consomme pas la
  limite ; deux envois simultanés, un seul passe (contrainte d'unicité).
- **`ON CONFLICT DO NOTHING` (`createMany` + `skipDuplicates`), pas une erreur `P2002`** : une violation d'unicité ferait
  écrire `Key (cle)=(…) already exists` dans les journaux de PostgreSQL, horodaté, qui survivraient à la purge. Ne pas
  revenir à un `create` suivi d'un `catch P2002`.
- La date entre dans l'empreinte : une trace d'un autre jour porte une autre clé et ne bloque jamais (aucune suppression
  à l'envoi).
- **Sauvegardes** : tout `pg_dump` doit porter `--exclude-table-data='"FeedbackQuota"'` (`docs/mise-en-production.md`),
  sinon la trace dure aussi longtemps que la sauvegarde. Une restauration donne une table vide : au pire, un employé peut
  redonner un avis le jour de la restauration. Les sauvegardes physiques, les journaux WAL et une sauvegarde automatique
  d'hébergeur qui ne filtre pas la table la conservent.
- **Purge** : la tâche quotidienne de 03:00 (`lib/taches/purge.ts`) efface les lignes dont `jour` est antérieur au jour
  courant (`quotasFeedbackSupprimes` au bilan). Planificateur arrêté (`PLANIFICATEUR_ACTIF=false`) = traces conservées.
  La table n'est ni dans la réinitialisation globale ni dans sa sauvegarde (classée `CONSERVEE`).
- Le formulaire annonce d'avance les collègues déjà évalués aujourd'hui (confort ; la Server Action reste l'autorité).

**Ce que peut faire quelqu'un qui a à la fois la base et `AUTH_SECRET`** (hébergeur, exploitant) : recalculer les empreintes
de tous les couples (auteur, cible) et retrouver qui a évalué un collègue donné, ou donné un avis sur les conditions de
travail, **dans la journée**, tant que la trace existe. De plus, la trace et l'avis étant écrits dans la même transaction,
ils partagent le même identifiant de transaction PostgreSQL (colonne système `xmin`) et se suivent physiquement : il peut
alors relier l'auteur retrouvé **à son avis précis**, pas seulement au collègue évalué. Après la purge, la base vivante ne
porte plus ce lien (les lignes effacées disparaissent au `VACUUM`), **mais une sauvegarde non filtrée, une copie des
fichiers de la base ou les journaux WAL pris avant la purge le conservent** : leur durée de conservation borne la
garantie. Un `pg_dump` qui exclut les données de `FeedbackQuota` ne contient pas la trace. Aucun
utilisateur du portail, RH et DG compris, ne peut faire ce rapprochement depuis l'application.

**Texte affiché aux employés** (ne rien promettre de plus, y compris dans les cartes de réassurance) : « Votre avis est
anonyme : le portail n'affiche jamais son auteur, ni à la RH, ni à la Direction, ni aux administrateurs. Pour limiter
chaque personne à un avis par collègue et par jour, une trace technique chiffrée est conservée jusqu'au lendemain, puis
effacée automatiquement. Les avis sur les conditions de travail sont lus uniquement par la RH et la Direction générale. »
La promesse porte sur ce que le PORTAIL affiche, pas sur ce que peut recalculer qui détient la base et `AUTH_SECRET`.

Le serveur refuse aussi un destinataire inactif **ou** dont le rôle a `peutRecevoirFeedback: false` (rejeu réseau vers un
compte Admin), et l'auto-évaluation. Test de bout en bout : `e2e/feedback-prive.mjs`.

### Anti-spam

La limite par IP a été retirée le 2026-11-25 (décision du superviseur) et l'IP n'est plus lue. Depuis le 2026-11-27, le
module est privé et limité à un avis par collègue et par jour (voir ci-dessus) ; le champ piège `site_web` reste.

### Anti-bot : honeypot (pas de CAPTCHA tiers pour cette V1)

Champ caché `site_web` (`FeedbackForm.tsx`), invisible et hors du flux de
tabulation pour un humain — un bot qui le remplit reçoit un **faux succès
silencieux** (même message que "Merci, votre message a bien été envoyé."),
sans jamais révéler la détection, et **aucune écriture en base** (vérifié
en pratique). Choix V1 volontairement simple plutôt qu'un vrai CAPTCHA
tiers (Turnstile/hCaptcha) — à renforcer si le spam devient un problème
réel en production.

### Filtre anti-haine et validation de contenu

`backend/src/feedback-constants.ts` (voir plus bas pourquoi ce fichier est
séparé de `feedback.ts`) : `FEEDBACK_CONTENT_MIN`/`MAX` (20-500
caractères, revalidés côté serveur par zod, aucune contrainte de longueur
au niveau SQL), `FEEDBACK_BANNED_WORDS` (liste française simple,
comparaison insensible casse/accents, facilement extensible — pas de
service tiers ni de modèle IA pour cette V1), `containsUrl` (rejette toute
URL/lien détectable). Les trois vérifiées en pratique par requête réseau
directe (message trop court, trop long, contenant un lien, contenant un
mot banni → tous rejetés avec un message précis).

### Permission `feedback.moderer`

Nouvelle permission dédiée, **jamais héritée automatiquement du bypass
`estAdmin`** (même principe que toutes les permissions `treso.*`/
`pointage.*`) — attribuée dans le seed aux rôles **RH et DG** (décision
confirmée : la Direction modère aussi, au même titre que RH), **jamais à
Admin**. Vérifiée en base : la permission est assignée aux deux rôles, à
aucun autre. Vérifiée aussi **en pratique** via une vraie connexion (compte
DG réel, JWT réel, `getSession()` réel avec sa jointure Prisma
rôle→permissions) : `session.permissions` contient bien `feedback.moderer`
pour ce compte — c'est exactement le tableau que `hasPermission()`
consulte partout où l'écran de modération le vérifie (voir "Module
FeedbackApp — Tranche B" plus bas). Aucune autre logique du projet ne
suppose que seul RH la possède : seul `seed.ts` référence cette clé en
dur, aucun composant/action ne compare `role.name === "RH"` pour ce module.

**Régression trouvée puis corrigée (voir "Module FeedbackApp — Tranche B —
régression `ensureFeedbackPermissions()`" plus bas)** : un mécanisme
runtime ajouté en Tranche B réattribuait automatiquement cette permission
à RH/DG **et Admin** à chaque redémarrage de process, écrasant toute
révocation Admin — corrigé, `Admin` n'y a plus jamais accès sauf choix
manuel explicite d'un Admin via `/admin/roles`.

### Permission `feedback.voir_details`

« Voir les destinataires et les avis sur les conditions de travail (FeedbackApp) », module `feedback`. Donnée aux rôles
**RH et DG** seulement, **jamais à Admin**, jamais héritée de `estAdmin`. Posée par `rolesCibles.ts`/`seed.ts` et par la
migration `20261127090000_feedback_prive_quota_voir_details` (idempotente, une seule fois ; elle crée aussi
`FeedbackQuota`). **Aucune attribution au démarrage** ; librement modifiable dans `/admin/roles` (section « Module
FeedbackApp »). Conséquence à connaître : un compte qui accède à `/admin/roles` peut la cocher pour n'importe quel rôle,
et le texte affiché aux employés (« lus uniquement par la RH et la Direction générale ») ne reste vrai que si elle reste
sur ces deux rôles. Un rôle combiné créé à la main (ex. « Finance/RH ») ne la reçoit pas automatiquement.

### Décisions confirmées

- **Destinataires proposables** (`getFeedbackRecipients`,
  `backend/src/feedback.ts`) : **tous** les `User` actifs du portail dont
  le rôle est éligible (`role.peutRecevoirFeedback`, voir ci-dessous) —
  confirmé, ne pas restreindre par rôle métier au-delà de ça.
- Le formulaire ne propose pas le compte connecté lui-même.

### `Role.peutRecevoirFeedback` — exclure les comptes techniques

Un rôle "Admin" représente un **compte technique**, pas un vrai employé à
évaluer : ses comptes ne doivent jamais apparaître comme destinataires sur
`/feedback/nouveau`. Un rôle combiné comme "Admin / Collaborateur" (qui
porte aussi `estAdmin: true` mais représente, lui, un vrai employé) doit en
revanche rester proposable — **jamais de comparaison sur le nom du rôle en
dur** (`role.name === "Admin"`), même principe que `estAdmin`/
`peutEtreBeneficiaireDelegation` : un champ dédié sur `Role`.

- **`Role.peutRecevoirFeedback`** (`Boolean @default(true)`) — migration
  additive (`20260915145338_role_peut_recevoir_feedback`) suivie d'une
  migration de rattrapage dédiée
  (`20260915145339_role_admin_peut_recevoir_feedback_rattrapage`, même
  esprit que `20260911090822_role_collaborateur_beneficiaire_delegation_rattrapage`)
  qui met ce champ à `false` **uniquement** pour le rôle nommé exactement
  "Admin" sur les bases déjà seedées, où la nouvelle colonne apparaît sinon
  à `true` pour tout le monde. `seed.ts` crée aussi directement le rôle
  "Admin" avec `peutRecevoirFeedback: false`, donc une base neuve n'a pas
  besoin de la migration de rattrapage pour être correcte.
- **`getFeedbackRecipients`** filtre désormais avec
  `where: { isActive: true, role: { peutRecevoirFeedback: true } }`.
- **Librement modifiable à tout moment** depuis `/admin/roles`
  (`PeutRecevoirFeedbackToggle.tsx` /
  `toggleRolePeutRecevoirFeedbackAction`, `admin/roles/actions.ts`) — même
  principe que `peutEtreBeneficiaireDelegation` : ce n'est pas un invariant
  de sécurité critique comme `estAdmin` (jamais figé), aucun risque de
  verrouillage à protéger. Chaque changement est historisé
  (`HistoriqueEntry`, actions `GRANT_RECEVOIR_FEEDBACK`/
  `REVOKE_RECEVOIR_FEEDBACK`).
- **Vérifié en pratique** (comptes de test réels, requêtes réseau réelles,
  pas seulement en base) : le compte "Admin Test" a disparu de la liste
  des destinataires sur `/feedback/nouveau` ; un compte de test temporaire
  sous le rôle "Admin / Collaborateur" (déjà présent en base sans compte
  assigné, voir "Anomalie connue" plus haut) y reste bien proposable ;
  Finance/RH/DG/Collaborateur restent proposables normalement ; et la
  bascule Admin elle-même a été testée via une vraie connexion Admin et un
  vrai appel de `toggleRolePeutRecevoirFeedbackAction` (protocole Server
  Action réel, pas une écriture DB directe) — Finance a bien disparu puis
  réapparu de la liste après avoir retiré puis rendu l'éligibilité.

### Middleware

Aucune route FeedbackApp n'est exclue du `matcher` de `proxy.ts` ni traitée comme publique dans `auth.config.ts`
(l'ancienne exclusion de `/feedback` a été retirée le 2026-11-27). Le flux mot de passe oublié est inchangé.

### Module FeedbackApp — Tranche B (fusion Thierry : Admin + User)

La Tranche B (espace Collaborateur "Mes critiques reçues", espace de
modération RH/DG, export CSV) a été fusionnée sans conflit Git, mais a
touché plusieurs zones sensibles d'un coup (`auth.ts`, `permissions.ts`,
les trois toggles de `/admin/roles`). Diagnostic complet fait avant toute
correction, puis une régression corrigée — détail ci-dessous.

**Code mort trouvé et nettoyé** — deux dossiers distincts existaient pour
l'admin FeedbackApp : `frontend/src/app/(dashboard)/admin/feedbacks/` et
`frontend/src/app/(dashboard)/feedback/admin/`. Le second est le vrai
(référencé par `nav.ts`, implémentation complète, gardé côté serveur dans
son `layout.tsx` ET son `page.tsx`, indépendamment l'un de l'autre — même
convention que partout ailleurs : jamais un layout comme seule garde). Le
premier était un mélange : son `page.tsx` est une **redirection
fonctionnelle** vers `/feedback/admin` (préserve les query params — gardée
telle quelle, probable compatibilité descendante pour d'anciens liens,
pas du code mort) ; ses 4 autres fichiers (`AdminFeedbackTable.tsx`,
`FeedbackFilters.tsx`, `ModererFeedbackDialog.tsx`, `actions.ts` — ce
dernier exportait littéralement une fonction nommée `unused()`) étaient
sans ambiguïté du code mort, jamais importés nulle part : supprimés.
Point mineur signalé, non corrigé (hors périmètre) : `MES_FEEDBACKS_ITEM`/
`MODERATION_FEEDBACK_ITEM` (`nav.ts`) sont des exports jamais utilisés,
dupliquant sans risque les items inline de la branche `feedback` réelle.

**Séparation `client-safe.ts`/`feedback-constants.ts` : aucune régression**
— vérifié qu'un vrai `next build` passe intégralement (65 routes, aucune
erreur "Module not found"), et que `feedback-constants.ts` n'a toujours
aucun import Prisma. Les ajouts de Thierry (`getUserFeedbacks`,
`getAdminFeedbacks`, `getFeedbackStats`, `modererFeedback`) vivent tous
dans `feedback.ts` (le fichier Prisma-dépendant), jamais réexportés côté
client.

**Permissions `treso.valider_demande`/`treso.effectuer_reglement`/plafond
de délégation : aucune régression**, vérifié en pratique (pas seulement
par lecture de code, `hasPermission()`/`accorderDelegationAction` n'ont
d'ailleurs pas été touchés par cette fusion) : RH refusé sur
`/treso/finance`, DG et Finance admis (guard OR de
`treso/finance/layout.tsx` intacte) ; Finance délègue
`treso.effectuer_reglement` à un Collaborateur → apparaît dans
`session.permissions` du bénéficiaire mais jamais dans
`session.rolePermissions` → tentative de re-délégation en cascade par ce
même Collaborateur refusée avec le message attendu
(`verifierEligibiliteDonneur`, `delegations/actions.ts`, inchangé).

**Écrans Tranche B** — `getUserFeedbacks(userId)` filtre strictement `recipientId: userId` ; `/feedback/admin` et
`/api/feedback/export` sont gardés côté serveur (307/403/401), jamais par un masquage seul. La pseudonymisation du
destinataire ne vaut plus que pour les comptes sans `feedback.voir_details` (voir « Quatre règles »).

### Régression `ensureFeedbackPermissions()` — réattribution automatique à chaque process

**Trouvée** : `ensureFeedbackPermissions()` (`backend/src/feedback.ts`,
ajoutée en Tranche B) faisait un `upsert` avec `update: {}` sur
`RolePermission` pour RH, DG **et Admin**, appelée SANS CONDITION à
l'intérieur de `getSession()` — donc à chaque page/Server Action
authentifiée, y compris au tout premier appel suivant chaque redémarrage
de process serveur (le singleton en mémoire `feedbackPermissionsSyncPromise`
ne protégeait que des appels répétés PENDANT la vie d'un même process, pas
entre deux démarrages). Conséquence directe, **constatée empiriquement** :
un Admin qui révoque `feedback.moderer` d'un rôle via `/admin/roles` voit
ce choix silencieusement annulé dès le redémarrage/redéploiement suivant,
par la simple connexion d'un utilisateur quelconque sans aucun rapport —
et "Admin" n'a jamais été autorisé à recevoir cette permission
automatiquement (seuls RH/DG l'ont été, décision explicite antérieure).
Un second point d'appel identique existait aussi dans
`admin/roles/page.tsx` (même fonction, même singleton partagé).

**Corrigé** — séparation stricte entre "garantir que la permission existe"
(sûr, automatique, jamais destructeur) et "décider qui la possède" (doit
rester un choix fait une seule fois, puis librement modifiable) :

- **`ensureFeedbackModuleAndPermission()`** (renommée, `feedback.ts`) —
  ne fait plus qu'`upsert` le Module `feedback` et la Permission
  `feedback.moderer` eux-mêmes, **plus aucun `RolePermission` créé ou
  modifié ici**. Reste sûre à appeler à chaque process (utile en dev après
  un `git pull` sans reseed) : n'écrase jamais un choix Admin, puisqu'elle
  ne touche plus jamais l'attribution. Appelée depuis `getSession()`
  (`frontend/src/lib/auth.ts`) et `admin/roles/page.tsx`, les deux mêmes
  points qu'avant.
- **Attribution initiale à RH/DG : migration de rattrapage ponctuelle**
  (`20260918000000_feedback_moderer_role_permission_rattrapage`), même
  esprit que les rattrapages `estAdmin`/`peutEtreBeneficiaireDelegation`/
  `peutRecevoirFeedback` déjà documentés — s'exécute UNE SEULE FOIS pour
  la durée de vie d'une base (garanti par `_prisma_migrations`, jamais
  rejouée à un redémarrage suivant), donc n'écrase jamais une décision
  Admin ultérieure. Idempotente de bout en bout
  (`ON CONFLICT DO NOTHING`) : crée le Module/la Permission s'ils
  n'existent pas encore, attribue `feedback.moderer` à RH et DG s'ils ne
  l'ont pas déjà, et **retire explicitement cette permission du rôle
  "Admin"** si l'ancien mécanisme l'y avait déjà silencieusement placée
  sur cette base (jamais un choix Admin délibéré — case jamais cochée à la
  main pour son propre rôle, uniquement l'effet du bug) ; sans effet sur
  une base neuve, où `seed.ts` fait déjà tout correctement seul (RH+DG,
  jamais Admin).

**Vérifications, redémarrage de process réel (pas seulement rechargement
de page)** :
- Admin révoque `feedback.moderer` de RH via `/admin/roles` (vraie
  requête réseau, protocole Server Action réel) → **reste révoqué après 3
  redémarrages complets du serveur successifs**, chacun suivi d'une
  connexion réelle d'un compte sans rapport (Finance) qui déclenche
  `getSession()`, et d'un chargement de `/admin/roles` (l'autre point
  d'appel) — confirmé en base à chaque fois : RH absent de la liste des
  rôles attribués tant que non re-coché manuellement.
- **Admin n'a jamais `feedback.moderer` après ces 3 redémarrages** —
  confirmé, aucune réapparition automatique.
- **Environnement neuf** : base de test jetable créée localement,
  `prisma migrate deploy` (36 migrations, y compris la nouvelle) puis
  `seed.ts` exécutés from scratch, sans aucune intervention manuelle →
  RH et DG ont `feedback.moderer`, Admin non — vérifié directement en
  base sur cette base jetable, puis supprimée.
- État final de la base de dev partagée : RH et DG ont `feedback.moderer`
  (restauré à l'identique de l'état voulu après les tests de révocation),
  Admin ne l'a plus.

### Piège rencontré — `client-safe.ts` et un re-export nommé

`backend/src/client-safe.ts` doit rester importable par un Client
Component sans jamais entraîner Prisma/`pg` dans le bundle navigateur
(voir "Monorepo backend/frontend"). Un premier essai faisait
`export { FEEDBACK_CONTENT_MIN, FEEDBACK_CONTENT_MAX } from "./feedback"`
— un re-export **nommé** (pas `export *`), en pensant que ça évitait le
problème. **Constaté en pratique que non** : `next dev` échouait avec
`Module not found: Can't resolve 'dns'` (`pg` → `dns`), car même un
re-export nommé force le bundler à évaluer le module source en entier, et
`feedback.ts` importe `./prisma` en tête de fichier pour ses fonctions de
lecture (`getFeedbackRecipients`, et à l'époque `getPublicFeedbacks`, supprimée depuis). **Solution** :
les constantes/validations sans aucune dépendance Prisma
(`FEEDBACK_CONTENT_MIN`/`MAX`, `FEEDBACK_BANNED_WORDS`,
`containsBannedContent`, `containsUrl`) vivent maintenant dans
`backend/src/feedback-constants.ts`, un fichier qui n'importe jamais
`./prisma` — `feedback.ts` les réexporte (`export *`) pour le code
backend, `client-safe.ts` importe directement `feedback-constants.ts`,
jamais `feedback.ts`. Seule protection fiable constatée : isoler
physiquement dans un fichier séparé tout ce qui doit rester sûr pour le
navigateur, pas une forme d'export particulière.

### FeedbackApp — notation structurée (refonte majeure)

Refonte confirmée par le maître de stage : la soumission en texte libre
est **entièrement retirée** au profit d'un questionnaire structuré
(étoiles, curseurs, choix multiples) — plus aucun champ où l'utilisateur
tape du texte. Le `content` final (toujours 20-500 caractères, colonne et
contrainte inchangées) est **généré côté serveur** à partir des réponses,
jamais saisi : élimine tout risque d'identification par style d'écriture,
et empêche structurellement qu'un client malveillant (rejeu réseau direct)
n'injecte un texte arbitraire — `soumettreFeedbackAction` ne lit d'ailleurs
plus jamais de champ `content` dans `formData`.

**Modèle de données** (migration `20260918010000_feedback_structured_ratings`) :

- **`FeedbackType`** (`COLLABORATION` | `CONDITIONS_TRAVAIL`) —
  `Feedback.type`, `@default(COLLABORATION)` pour que les lignes
  existantes restent valides sans migration de données destructrice.
  Détermine la VISIBILITÉ (voir plus bas), orthogonal à `FeedbackSource`
  (qui reste "qui a soumis", jamais mélangé avec "quel type d'avis").
- **`Feedback.recipientId`** devenu nullable (`String?`) — obligatoire
  pour `COLLABORATION`, toujours `null` pour `CONDITIONS_TRAVAIL` (avis
  sur l'entreprise en général, aucun destinataire). Revalidé côté serveur
  selon `type` à chaque écriture (`createFeedback`, `feedback.ts`), jamais
  une simple convention. Effet de bord à noter : la relation passe donc en
  `onDelete: SetNull` (comportement par défaut de Prisma pour une relation
  optionnelle) — supprimer un `User` ayant reçu des avis ne bloque plus au
  niveau base, ses `Feedback.recipientId` deviennent `null` ; hors
  périmètre de cette tâche, `supprimerUtilisateurAction` n'a pas été
  auditée pour ce cas précis.
- **`Feedback.ratings`** (`Json?`) — réponses brutes structurées (clé de
  question → note ou code de choix), en complément de `content`, pour des
  statistiques agrégées futures. RÈGLE ABSOLUE inchangée : ces clés/valeurs
  ne portent jamais, même indirectement, de donnée permettant de
  reconstituer l'auteur — uniquement des notes/choix sur des questions
  FIXES, jamais un identifiant, une IP, un texte libre.
- Aucun changement à `submittedAt` (`@db.Date`).

**Questions et structure** (`backend/src/feedback-questions.ts`, fichier
PUR sans dépendance Prisma — mêmes règles que `feedback-constants.ts`,
importe seulement le type `FeedbackType` généré, sûr par construction) —
libellés reproduits au mot près depuis les maquettes fournies :

- **Onglet "Collaboration entre collègues"** (`COLLABORATION_QUESTIONS`,
  pas d'étapes) : 6 questions à 5 étoiles (qualité du travail,
  communication, esprit d'équipe, ambiance, disponibilité, respect des
  délais) + 1 note globale sur une échelle 1-10.
- **Onglet "Conditions de travail"** (`CONDITIONS_TRAVAIL_STEPS`, 4
  étapes avec indicateur de progression) : Environnement de travail (2
  choix + 1 curseur 1-5), Management (2 choix + 1 curseur), Motivation &
  ambiance (1 curseur + 2 choix), Satisfaction globale (1 curseur + 1
  choix) — 11 questions au total.
- **Toutes les questions d'un type sont obligatoires** (`validateFeedbackRatings`)
  — formulaire fermé, jamais de soumission partielle : simplifie la
  génération du commentaire (aucun cas de réponse manquante à gérer en
  dehors d'un rejet explicite).

**⚠️ Génération du commentaire — CONTENU PROVISOIRE, à valider par le
maître de stage avant mise en production** (`generateFeedbackComment`,
`backend/src/feedback-questions.ts`) :

- Pour chaque question à étoiles/curseur (1-5) : note ≥4 → phrase positive
  pré-écrite spécifique à la question ; note = 3 → phrase neutre ; note
  ≤2 → phrase constructive (jamais punitive). Note globale 1-10
  (collaboration) : ≥8 positif, 5-7 correct, ≤4 point d'attention.
  Questions à choix : chaque option a sa propre phrase pré-écrite.
- **Sélection des phrases assemblées** : chaque réponse reçoit un poids de
  significativité (écart à la valeur médiane pour une échelle, position
  extrême vs. centrale pour un choix) ; les 3 réponses les plus
  significatives sont assemblées par défaut (ajusté entre 2 et 4 phrases
  pour respecter strictement 20-500 caractères), jamais une liste à puces
  — un paragraphe naturel. Ordre déterministe (à poids égal, l'ordre des
  questions fait foi) : mêmes notes → même texte, utile pour la
  validation.
- Toutes les phrases sont neutres et professionnelles, y compris pour les
  notes basses — objectif constructif, jamais agressif ni punitif.
- **Exemples générés, à faire valider** (voir aussi le résumé de la
  tâche) :
  - Collaboration, notes hautes : *"La qualité du travail réalisé avec ce
    collaborateur est jugée très satisfaisante. Cette personne communique
    de manière claire et efficace. Cette personne contribue positivement
    à l'ambiance de travail."* (201 caractères)
  - Conditions de travail, réponses négatives : *"Les outils nécessaires
    pour bien travailler font défaut. La charge de travail est jugée
    excessive. L'environnement de travail pourrait être amélioré."* (149
    caractères)
  - Conditions de travail, mélange réaliste : *"Un sentiment d'écoute est
    ressenti lors de l'expression d'une préoccupation. SIM Assurances
    serait recommandée comme lieu de travail. Les outils disponibles pour
    travailler ne couvrent que partiellement les besoins."* (215
    caractères)
- Vérifié sur 6 combinaisons de notes (hautes/basses/mélange × les deux
  types) : toujours entre 149 et 215 caractères en pratique, largement
  dans les bornes 20-500 (garanti par construction avec les phrases
  actuelles ; filets de sécurité en fin de fonction — troncature ou ajout
  d'une phrase de secours — jamais déclenchés en pratique, gardés par
  défense en profondeur).

**Visibilité par `type`** (règles en vigueur : voir « Quatre règles » en tête du module) : un avis `COLLABORATION` est lu
par son destinataire et par la modération ; un avis `CONDITIONS_TRAVAIL` n'est lu qu'avec `feedback.voir_details`. Aucun
avis n'est public.

### `feedback.moderer` accordé à Admin — décision délibérée (pas l'incident précédent)

**Confirmé par le maître de stage le 17/09/2026** (à corriger si la date
réelle diffère) : contrairement à l'incident précédent (réattribution
AUTOMATIQUE à chaque redémarrage de process, corrigée — voir plus haut),
cette fois Admin reçoit `feedback.moderer` par un **choix produit
explicite et documenté**, appliqué UNE SEULE FOIS :

- Migration ponctuelle dédiée
  (`20260918010001_feedback_moderer_admin_rattrapage`, `INSERT ... ON
  CONFLICT DO NOTHING`) pour les bases existantes.
- `seed.ts` : `[roleAdmin.id]: ["feedback.moderer"]` — **exception
  délibérée** à l'invariant documenté "le rôle Admin n'a aucune
  `RolePermission` explicite" (voir "estAdmin — accès à la console
  /admin" plus bas). Seule exception à ce jour : ne pas y ajouter d'autres
  permissions `treso.*`/`pointage.*` sans une décision tout aussi
  explicite et sourcée.
- Reste ensuite **librement modifiable** par un Admin via `/admin/roles`,
  comme n'importe quel autre rôle — jamais réinitialisé automatiquement
  (le mécanisme runtime qui faisait ça a été retiré, voir "Régression
  `ensureFeedbackPermissions()`" plus haut).
- L'Admin accède à `/feedback/admin` mais n'y voit que les avis « Collaboration », destinataires pseudonymisés (il n'a pas
  `feedback.voir_details`).

### FeedbackApp — refonte visuelle de la soumission

Refonte du RENDU de la page de soumission (structure/contenu des
questions inchangés au mot près) — objectif un résultat soigné et
professionnel, pas une copie du visuel basique des maquettes de
référence. Skill `frontend-design` (`/mnt/skills/public/frontend-design/
SKILL.md`) demandée en préalable : **chemin inexistant sur cet
environnement** (convention de conteneur Unix, absente de cette
installation Windows/VSCode) — appliqué à la place les principes déjà
établis et documentés dans ce projet (`FinanceActionCard.tsx`,
`BrandBackdrop.tsx`, palette/ombres/animations de `globals.css`), signalé
explicitement plutôt que silencieusement ignoré.

**IA** : une seule page `/feedback` (hero, réassurance, formulaire à deux onglets, liens « Mes critiques reçues » et
« Modération » selon les droits) ; `/feedback/nouveau` y redirige (ancre `#soumettre-un-feedback`). La page et ses
composants vivent dans `frontend/src/app/(dashboard)/feedback/`, à côté de `admin/` et `mes-retours/`.

**Traitement visuel par écran** :

- **Hero** (`FeedbackHero`, `feedback/page.tsx`) — dégradé confiné au
  bandeau lui-même (`.feedback-hero-bg`, `globals.css` : radial + linéaire
  dans les bleus de marque), jamais le fond de la page entière (voir
  `BrandBackdrop.tsx` : "premier essai [dégradé bleu pleine page] refusé
  explicitement" — un dégradé contenu à un bandeau reste une application
  bien plus étroite que ce refus documenté, principe général "jamais un
  aplat dominant en fond de PAGE" respecté). Texture de marque : le
  triangle du pictogramme (`BRAND_ICON_PATHS`, déjà utilisé par
  `BrandBackdrop`/`Sidebar`) en grand format, très pâle, coin haut-droit —
  jamais un nouveau motif décoratif inventé. Titre en deux tons (blanc +
  bleu clair de marque), hiérarchie typographique marquée (`text-3xl
  font-black` → corps `text-sm`).
- **3 cartes de réassurance** (`ReassuranceCard`) — même pattern que
  `FinanceActionCard.tsx` : badge d'icône teinté (`bg-{tone}-bg text-{tone}`),
  jamais un emoji brut. Anonyme (`lock`, primary), Constructif
  (`trending-up`, success), Sécurisé (`shield-check`, info). Survol :
  élévation + translation verticale légère (`.card-shadow-hover`,
  `motion-safe:hover:-translate-y-0.5`), identique au reste du portail.
- **Étoiles** (`StarRating.tsx`) — icône `star` (nouvelle, `icons.tsx`,
  géométrie Lucide standard) pleine/vide selon l'état, `hover:scale-[1.15]`
  + `active:scale-95`, et un "pop" rejoué à CHAQUE clic (`key={value}` sur
  l'icône, force un remontage qui rejoue `.animate-select-pop`) — jamais
  une icône statique. Valeur courante affichée à droite (`3/5`).
- **Curseur** (`RatingSlider.tsx`) — piste qui se remplit progressivement :
  un `<input type="range">` nu n'offre aucun moyen Tailwind générique de
  colorer uniquement la portion "remplie" (thumb/track sont des
  pseudo-éléments distincts par navigateur) — la portion remplie est donc
  un dégradé CSS calculé en `%` et posé en `style` inline
  (`.feedback-slider` dans `globals.css` ne fixe que l'apparence du
  thumb). Libellé qualitatif ("Peu"/"Moyennement"/"Tout à fait") et valeur
  numérique dans un badge circulaire au-dessus, jamais seulement le
  chiffre nu.
- **Choix multiples** (`ChoiceButtons.tsx`) — sélectionné = fond plein
  `bg-primary` + icône `circle-check` + ombre portée colorée, jamais une
  simple bordure fine ; nouveau contrôle testé sur ce point précis (une
  V1 utilisant `check-circle`, un tracé outline avec un chemin ouvert,
  rendait mal en `fill="currentColor"` — corrigé en `circle-check`, dont
  le cercle est un `<circle>` fermé, réellement adapté au remplissage).
- **Échelle 1-10** (`NumberScale.tsx`) — dégradé rouge → orange → vert
  (interpolation RVB sur les tokens sémantiques `danger`/`warning`/
  `success` déjà existants, jamais des couleurs hors charte) appliqué à la
  case SÉLECTIONNÉE uniquement : repère universel de type NPS, appliqué à
  ce seul contrôle — le reste de l'interface FeedbackApp garde
  exclusivement la palette bleue SIM Assurances.
- **Assistant "Conditions de travail"** (`Stepper`, `FeedbackForm.tsx`) —
  cercles numérotés avec 3 états visuellement distincts (à venir : fond
  neutre ; actif : fond primaire + halo `box-shadow` ; complété : fond
  primaire + icône `circle-check`), ligne de connexion qui se remplit
  (transition `width`, 500ms) plutôt qu'un simple changement de couleur
  instantané. Titre d'étape masqué sous `sm:` (place limitée en mobile),
  toujours visible en libellé texte au-dessus ("Étape X/4 — Titre").
- **Transitions onglet/étape** — fondu + léger glissement horizontal
  (`.animate-step-in`, `globals.css`), rejoué via `key={tab}`/`key={ctStep}`
  sur le conteneur de contenu (force un remontage à chaque changement) —
  jamais un changement de contenu instantané. Distinct de
  `.animate-fade-in-up` (glissement VERTICAL, pensé pour une apparition
  ponctuelle de carte) : un mouvement horizontal évoque ici une
  progression dans une séquence.
- **Confirmation de soumission** (`ConfirmationPanel`) — grand cercle vert
  qui s'anime en expansion douce (`.animate-confirm-ring`), jamais
  seulement le toast `useActionFeedback` (conservé en plus, pas en
  remplacement). Piège React évité : la bascule automatique de tab/reset
  après un délai (`setTimeout`) est déclenchée en dérivant l'état PENDANT
  le rendu (`if (state !== lastHandledState) { ...; setConfirmationTab(tab) }`
  — le pattern React officiel "adjusting state when a value changes"),
  jamais par un `setState` synchrone dans le corps d'un `useEffect` (le
  linter du projet le signale explicitement comme provoquant des rendus en
  cascade) — seul le `setTimeout` (asynchrone) à l'intérieur de l'effet
  appelle `setState`. Après une `COLLABORATION` réussie : réinitialise le
  formulaire et bascule vers l'onglet "Conditions de travail". Après une
  `CONDITIONS_TRAVAIL` réussie : réinitialise l'assistant (retour à
  l'étape 1). Dans les deux cas `router.refresh()` relit les avis déjà
  donnés aujourd'hui — jamais un rechargement brut.

## Module « Encaissements, taxes » (en conception, V2)

> **Cahier des charges de référence : V2.6** — [docs/cahier-des-charges-encaissements-v2.md](docs/cahier-des-charges-encaissements-v2.md)
> (reçue le 2026-09-28 ; fait foi face à la maquette [docs/Maquette_registre_paiements.html](docs/Maquette_registre_paiements.html)).
> **Conception de référence** : [docs/encaissements-conception.md](docs/encaissements-conception.md) (arbitrages datés,
> permissions, modèle de données, calculs, imports, ambiguïtés et statut, découpage en commits). Raisonnement et écarts :
> [docs/encaissements-analyse-impact-v2.md](docs/encaissements-analyse-impact-v2.md). Le cahier V1 et les réponses du
> 28/09 sont **remplacés** ([docs/archive/](docs/archive/)). Toute évolution de la conception se fait dans le même commit
> que le code qui l'applique.

Remplace le classeur Excel de suivi des paiements (colonnes A à AH). **Pas un outil comptable** : ni écritures, ni
clôture ; l'application calcule ce qui est dû, les paiements sortants se font hors application puis sont cochés « payés ».
Contrats **uniquement issus du fichier de production** (jamais créés à l'écran) ; encaissements par **trois voies** :
fichier de production (paiements « à confirmer »), saisie à l'écran, relevé mobile money ou bancaire. **Seul un
encaissement confirmé compte**, ses montants sont **figés à la confirmation**. Tout se suit **par branche**.

**En place** : moteur de calcul pur **V2** (`backend/src/encCalcul.ts`, vitest : prorata, exigibilité §5.3 avec « Régularisation »
et reprise, partage des accessoires, contre-passation, trop-perçu en alerte) ; **permissions V2** — 3 profils validés,
9 permissions `enc.*` (Équipe technique, Finance, Consultation ; `enc.mettre_en_service` à part, module technique, DG
seul) posées par une **migration corrective** (`20260928150000_encaissements_permissions_v2`, jamais en modifiant la
migration 3a déjà poussée), qui retire les 17 permissions et les rôles « Gestionnaire »/« Responsable » du V1, avec un
garde-fou qui arrête toute la migration si l'un de ces deux rôles porte encore un compte ; séquences atomiques, audit
`EncAudit` immuable par trigger, paramètres (§5.1, adaptés à la V2 — voir ci-dessous), pièces jointes `EncPieceJointe` ;
**référentiels et paramètres V2** (commit du 2026-09-30, `20260930000000_encaissements_parametres_v2`, conception §5.2) —
branches (`EncBranche`, liste paramétrée par la Finance, P1 provisoire), bénéficiaire des honoraires daté
(`EncBeneficiaireHonoraires`), partenaires et partage des accessoires (`EncPartenaire`), taux de contrôle facultatifs
(`EncTauxControle`) — schéma, contrôle applicatif (`backend/src/encReferentiels.ts`) et Server Actions
(`frontend/src/app/(dashboard)/encaissements/parametres/actions.ts`) SANS écran, le F9 arrivant au Lot 3.

**Paramètres V2 (2026-09-30, conception §5.1/§5.2)** : `taxe.delai_exigibilite_mois` retirée d'`EncParametre` (N+1
fixe, CDC V2.6 §5.3) ; `accessoires.part_partenaire_defaut` ajoutée (0–1, type `"taux"` nouveau dans
`encParametres.ts`, branchée sur `choisirTauxAccessoires` via `tauxAccessoiresDefaut`) ; `taxe.jour_limite_reversement`
désormais bornée 1–28 aussi en base (`CHECK`, en plus du contrôle applicatif déjà existant). Bénéficiaire des
honoraires : NOVELIA posée une seule fois par la migration (`creeParId` nul, seul cas), date de début au **2000-01-01**
comme repère « depuis toujours » (`ENC_BENEFICIAIRE_HONORAIRES_INITIAL`, `encReferentiels.ts`) — **TRANCHÉ 2026-09-30**
(V2-A13, conception §10.1) : le client a confirmé que NOVELIA est bénéficiaire des honoraires depuis toujours, cette
date est donc retenue définitivement, plus une valeur provisoire à remplacer. `EncTauxControle` porte un
`@@unique([produitCode, partenaireId])` qui
n'empêche que le doublon EXACT (la sémantique NULL de Postgres ne bloque jamais deux lignes « produit seul » ou
« partenaire seul » par ailleurs identiques) — l'écran F9 (Lot 3) devra vérifier ce cas lui-même.

**Diagnostic du blocage `plpgsql` local, et vérification refaite sur un vrai PostgreSQL** — l'échec initial
(`ERROR: could not load library "C:/Program Files/PostgreSQL/18/lib/plpgsql.dll" : unknown error 4551`) est
**`ERROR_SYSTEM_INTEGRITY_POLICY_VIOLATION`** (Smart App Control / contrôle d'application Windows), pas un bug de
code — confirmé en le reproduisant avec un simple `DO $$ BEGIN PERFORM 1; END $$;` sans aucun rapport avec ce module.
**Volontairement non touché** (la sécurité Windows de la machine ne relève pas de ce projet). Un nouveau conteneur
Docker jetable **`postgres:16`** (même version majeure que la production, voir `docker-compose.raw.yml`, `--rm`, port
5433) a servi à vérifier réellement cette migration, sans dépendre de l'installation locale :
- Toutes les migrations, depuis zéro, sans seed, appliquées avec succès — y compris `20260927142216_encaissements_socle_technique`
  (la seule autre migration du projet à utiliser `plpgsql`, `enc_interdire()`) et la nouvelle `20260930000000`.
- Les 4 tables existent ; `taxe.delai_exigibilite_mois` absente, `accessoires.part_partenaire_defaut` présente à `0` ;
  NOVELIA présente (`creeParId` nul, `dateDebut` 2000-01-01).
- Le `CHECK` 1–28 refuse `0` et `29`, accepte `1` et `28` (testé par écriture directe sur `EncParametre`).
- Le trigger d'immuabilité d'`EncAudit` (posé par 3b) fonctionne réellement sur ce Postgres 16 : `UPDATE` refusé
  (`ENC_IMMUABLE`), `DELETE` encore accepté (normal, mise en service pas encore active).
- **Rejeu de la migration (idempotence)** : le fichier complet, rejoué une seconde fois, échoue au premier
  `CREATE TABLE` (« relation "EncBranche" already exists ») — **comportement normal, pas un défaut** : cette
  migration crée des tables, exactement comme `20260927142216_encaissements_socle_technique` (revérifié : le même
  rejeu échoue de la même façon, « relation "EncMiseEnService" already exists ») et comme toute migration additive du
  projet, jamais conçue pour être rejouée (protégée par `_prisma_migrations`, pas par de l'idempotence SQL). Le seul
  bloc à vocation idempotente, celui des « Ajouts manuels » (`DELETE`/`INSERT ... ON CONFLICT DO NOTHING`), rejoué
  seul, échoue lui aussi dès le premier `ALTER TABLE ADD CONSTRAINT` (Postgres n'a pas de `ADD CONSTRAINT IF NOT
  EXISTS`) — attendu et sans précédent contraire dans le projet : les migrations correctives déjà idempotentes
  (`20260928150000_encaissements_permissions_v2`) ne posent jamais de contrainte, seulement des lignes. Le `DELETE`
  et les deux `INSERT ... ON CONFLICT DO NOTHING`, pris isolément, restent bien idempotents.
- Conteneur supprimé après vérification (`docker stop`, `--rm`).

**La base de dev locale `sim_portail` n'est plus touchée** (retesté avec le même `DO $$ ... $$` minimal, sans aucune
écriture : fonctionne, ainsi que sur une nouvelle base locale jetable) — le blocage semble avoir été ponctuel (Smart
App Control bloque puis autorise après une vérification de réputation en arrière-plan, cohérent avec ce qui a été
observé). **La Trésorerie n'a jamais utilisé `plpgsql`** : recherche exhaustive (`LANGUAGE plpgsql`/`CREATE
FUNCTION`/`CREATE TRIGGER` dans toutes les migrations du projet) ne trouve qu'un seul fichier concerné,
`20260927142216_encaissements_socle_technique` (Encaissements uniquement) — aucun risque pour le reste du portail,
même pendant que le blocage local était actif.

**Décisions du 2026-09-28 (détail : conception §1)** :
- **Arrondi** : calcul et stockage au centime (règle du moteur : AD = Z − AB − AC, reliquat exact au soldant), affichage à l'unité FCFA.
- **PaiementID** : à la **reprise**, ceux du classeur deviennent nos numéros `PAI` (séquence remontée au maximum repris) ; pour les **fichiers mensuels**, le PaiementID du fichier va dans un **champ séparé** (anti-doublon) et chaque encaissement reçoit **notre** numéro `PAI-AAAA` (année de saisie) ; l'export écrit notre numéro en colonne B.
- **Avenant** : confirmés figés, suivants sur les nouveaux montants, reliquat sur les nouveaux totaux, alerte trop-perçu si la nouvelle prime est inférieure à l'encaissé.
- **Exigibilité, parts d'accessoires et bénéficiaire des honoraires calculés et figés dès le Lot 1** ; écrans aux Lots 2 et 3.
- **Reprise initiale** (CDC F1.5), **Finance seule** (`enc.importer_production` et `enc.marquer_paye`) : prise en compte = date de paiement ; bascule par nature sur la colonne A (taxes au 30/09/2026 — date reposée au client —, autres natures sans bascule) ; le paramétrage des accessoires et des honoraires doit la précéder.
- **Relevés** : négatifs et paiements < 100 FCFA ignorés pour le rapprochement mais **comptés dans les frais des opérateurs**.
- Fichiers importés conservés comme preuve (données clients) : **relevés téléchargeables par la Finance seulement**, **fichiers de production par la Finance et l'équipe technique** (jamais la Consultation). Remise à zéro avant production conservée.
- **Permissions V2 : 9, validées** (conception §4). Provisoires : liste des branches paramétrée par la Finance ; « taxe payée » non cochable avant exigibilité pour les actions de l'utilisateur (la reprise en est exclue).

**Données clients** : les relevés bancaires et mobile money (et tout extrait du classeur) ne vont **jamais** dans le dépôt,
ni dans `docs/`, ni dans des tests. Dossier local `C:\Projets\donnees-sensibles\`, **hors du dépôt** (la ligne
`/donnees-sensibles/` du `.gitignore` reste par précaution) ; tests sur des relevés synthétiques. Lecture `.xls`/`.xlsx`/`.csv` : **SheetJS CE 0.20.3 vendue** (`backend/vendor/xlsx-0.20.3.tgz`, dépendance
`file:`, empreinte vérifiée — voir "Lot 1 — F1" ci-dessous) ; le paquet npm `xlsx` 0.18.5 n'est plus maintenu et porte
des failles connues ; ExcelJS reste l'outil d'écriture des exports.

**Toujours valables (2026-09-26)** : module autonome (préfixe `Enc`, clé `encaissements`, routes `/encaissements`) ;
hors purge globale, avec sa propre remise à zéro (`enc.mettre_en_service`, DG seul, espace système) ; audit immuable
(limite : connexion en superutilisateur, le CDC demande un compte applicatif aux droits limités et une conservation de 10
ans) ; `EncPieceJointe` séparée de `PieceJointe` ; taux et parts en fraction `Decimal(7,6)` ; montants `Decimal(14,2)`,
jamais en `number`.

### Lot 1 — F1 : import mensuel du fichier de production (hors reprise F1.5)

Découpage validé le 2026-09-30 en **4 commits** (plutôt qu'un seul "Lecture de tableurs et règles d'import" — voir
conception §11) : **4a** lecture pure du fichier, **4b** règles F1 pures (doublon/avenant/écarts), **4c** application
en base (transaction), **4d** écran. F1.5 (reprise initiale) reste un commit séparé, plus tard, une fois V2-A27b/
V2-A27d/V2-A1c répondues par le client — rien dans ces 4 commits ne construit la reprise.

**Décisions du 2026-09-30** (détail et raisonnement : conception §1, arbitrages D12-D15) :
- **V2-A12 (doublon), PROVISOIRE** : « déjà présent » compare avec TOUS les encaissements existants (y compris
  « non reçus ») ; « doublon possible » (±1 FCFA, ±7 jours) compare seulement avec confirmés + à confirmer.
- **V2-A10 tranché** : paiement incomplet sur police nouvelle → contrat créé, paiement signalé « à compléter ».
- **V2-A14 tranché** : ligne annulée d'un fichier Finance → rejetée entièrement (ni contrat ni paiement) ; fichier
  Équipe technique → contrat importé normalement, signalement « annulation non appliquée — en attente L4 ».
- **V2-A28 tranché** : date de paiement future sur une ligne de fichier → contrat importé, paiement NON créé,
  signalé « à compléter » (même règle que la saisie manuelle, §8.1).
- Route de dépôt du fichier : **dédiée** au module (`.xls`/`.xlsx`/`.csv`, gardée par `enc.importer_production`),
  jamais un élargissement de la route commune Trésorerie (tous ses utilisateurs pourraient sinon déposer des
  tableurs) — prévue au commit 4c.
- Transaction d'import (4c) : le timeout par défaut de `$transaction` (5 s) ne tiendra pas 5 000 lignes — timeout
  explicite et/ou insertions par lots, à mesurer réellement sur une base Docker.

#### Commit 4a — Lecture du fichier de production (fait, 2026-09-30)

- **`backend/src/encImportLecture.ts`** (nouveau) — seule fonction d'entrée `lireTableur(buffer) →
  { lignes, brancheColonnePresente, nbLignesVidesIgnorees }` (§8.4). Colonnes A à AH (34, position fixe) lues par
  POSITION, en-têtes contrôlés (symboles ▲/✦ de la maquette ignorés à la comparaison) ; colonne « Branche »
  optionnelle reconnue par son en-tête, à n'importe quelle position (CDC §7.1) ; colonnes calculées ignorées
  (N, Q, R, AA à AH — y compris "Observations", AF : le cahier ne fait aucune exception sur cette plage, jamais
  repris tel quel depuis le fichier) ; montants (S, T, U, V, W, X, Z — **mêmes noms que `MontantsContrat`,
  `encCalcul.ts`**, jamais une nomenclature parallèle) arrondis au centime en passant par une chaîne (jamais le
  flottant brut, qui peut porter un résidu binaire) ; `normaliserMode` = portage direct de `normMode`
  (`Maquette_registre_paiements.html`). Limites : 10 Mo, 20 000 lignes (aucune valeur précise dans le cahier
  au-delà de l'objectif « 5 000 lignes < 2 min »).
- **Permissif à dessein** : seuls des problèmes STRUCTURELS (en-têtes incorrects, fichier vide/illisible, trop
  volumineux, trop de lignes) lèvent `EncImportLectureError` — un champ absent/illisible sur une ligne (police,
  dates, montants, paiement) devient `null`, jamais une exception qui ferait échouer tout le fichier : une ligne
  incomplète est une décision du commit 4b (règles F1, cas « à compléter »), pas une erreur de lecture.
- **Piège trouvé et corrigé avant la mise en service** : `sheetRows: LIGNES_MAX + 1` passé à `XLSX.read` tronque
  SILENCIEUSEMENT toute ligne au-delà de la limite AVANT que le contrôle `donnees.length > LIGNES_MAX` ne puisse
  jamais la voir — un fichier de 20 001 lignes ne levait donc AUCUNE erreur (import partiel silencieux, l'inverse du
  comportement voulu). Corrigé en demandant `LIGNES_MAX + 2` lignes à SheetJS (marge d'une ligne, jamais un plafond
  réellement illimité) : le contrôle explicite voit alors bien le dépassement. Trouvé par un vrai test (20 001 lignes
  minimales, sous la limite de taille pour isoler cette limite précise de celle des 10 Mo), pas par relecture de code.
- **`backend/vendor/xlsx-0.20.3.tgz`** — téléchargé depuis `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`,
  vérifié (nom/version/auteur dans son `package.json` interne), empreinte SHA-256
  `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`. `backend/package.json` :
  `"xlsx": "file:./vendor/xlsx-0.20.3.tgz"` — `package-lock.json` confirme `resolved: "file:backend/vendor/
  xlsx-0.20.3.tgz"` (jamais le registre npm).
- **`Dockerfile` corrigé** — les stages `deps` et `prod-deps` copient sélectivement les `package.json` AVANT `npm
  ci`/`npm ci --omit=dev` ; sans `backend/vendor/` copié au même moment, l'un et l'autre échoueraient (la dépendance
  `file:` est résolue par npm relativement à `backend/package.json`, absent son dossier vendu à cet instant du
  build). Un `COPY backend/vendor ./backend/vendor` ajouté juste avant chaque `npm ci` des deux stages. **Vérifié
  par un vrai `docker build` de l'image complète** (`docker build -t sim-portail-encimport-test .`) : les 4 stages
  (`deps`, `builder`, `prod-deps`, `runner`) passent avec succès, `npm ci`/`npm ci --omit=dev` incluses (auraient
  échoué immédiatement sans le correctif), `npm run build` (Next.js, 65 routes) compris — **exit code 0**. Seul
  avertissement Docker, préexistant et sans rapport (`AUTH_SECRET` en `ENV`, déjà documenté dans le Dockerfile comme
  un placeholder de build jamais utilisé au runtime). Image de test supprimée après vérification (`docker rmi`).
- **Découverte, bloquante pour le commit 4b (V2-A14)** : aucune colonne du fichier n'est identifiée pour signaler
  qu'une ligne est annulée — le CDC (§3.1) renvoie à F8 (Lot 4) sans nommer de colonne, et les 34 en-têtes de la
  maquette n'en contiennent aucune. `encImportLecture.ts` ne lit donc, à dessein, aucun indicateur d'annulation ; la
  règle D14 ne pourra être codée qu'une fois cette colonne identifiée (conception §1, 2026-09-30).
- Tests : `backend/src/encImportLecture.test.ts`, 29 cas — fixtures `.xlsx` générées EN MÉMOIRE par SheetJS
  lui-même (jamais un fichier réel ni même un `.xlsx` versionné dans le dépôt), en-têtes valides/invalides/nombre de
  colonnes incorrect, colonne Branche présente/absente/casse, colonnes calculées jamais reprises, arrondi au
  centime, ligne de paiement incomplète (permissive), numéro de police manquant (permissif), ligne entièrement
  vide ignorée, `numeroLigne` correct, les 3 limites structurelles (taille/lignes/illisible), `normaliserMode` sur
  tous les cas de la maquette.
- `vitest` (122/122 tests backend), `tsc --noEmit` et `eslint` passent sans erreur.

#### Commit 4b — Règles F1 (fait, 2026-09-30)

- **`backend/src/encImportRegles.ts`** (nouveau, PUR) — `analyserLigne(ligne, contexte, options)` décide, pour une
  ligne déjà lue (4a) : contrat à créer/mettre à jour (toujours renseigné sauf rejet V2-A14), avenant (`PRIME_MODIFIEE`
  si S/T/U/V/W/X ont changé), paiement à créer ou non, et les signalements du tableau F1.4 + incohérence T+U+V≠S +
  écart de taux de contrôle + branche inconnue. Aucun accès base : le contexte (contrat existant, ses encaissements,
  taux de contrôle attendus, branches connues, tolérances, date du jour) est fourni par l'appelant — rien n'est lu ni
  deviné en interne.
- **V2-A14 (annulation)** : implémenté en POINT D'EXTENSION SEULEMENT (`LigneAAnalyser.indicateurAnnulation?`,
  jamais peuplé par `encImportLecture.ts` aujourd'hui — aucune colonne connue, question posée au client : en-têtes
  envisagés « Statut/Date/Motif/Type annulation »). La règle elle-même (Finance → `LIGNE_ANNULEE_REJETEE`, rejet
  entier ; Équipe technique → contrat+paiement importés normalement + `ANNULATION_EN_ATTENTE_L4`, **valeur d'enum
  nouvelle**, absente du sketch d'origine) est codée et testée avec une ligne construite à la main.
- **Écart de taux de contrôle (V2-A20)** : bases reprises de la maquette (seule formule disponible : taxe = V/(T+U),
  commission = W/T, honoraires = X/T) ; **accessoires = U/T** (base implicite reprise du V1) — **PROVISOIRE, à
  confirmer par le client** (correction du 2026-09-30 : d'abord non implémenté faute de formule, puis ajouté sur
  cette base par défaut). Tolérance toujours fournie par l'appelant, jamais un défaut deviné.
- **Deux corrections post-revue successives (2026-09-30) — référence manquante** : un premier essai classait une
  référence manquante dans « à compléter » (paiement non créé), par analogie avec CDC §3.2 (« référence obligatoire
  pour tout nouvel encaissement »). **Corrigé (1)** : le tableau F1.4 ne cite que date/mode/montant pour le cas
  « manquant » — l'exigence de référence du §3.2 vise la SAISIE À L'ÉCRAN, pas le fichier. Une ligne sans référence
  est donc ajoutée à confirmer (signalement À TRAITER `REFERENCE_MANQUANTE`, **valeur d'enum nouvelle**). Un
  deuxième essai sautait alors le contrôle « doublon possible » (fuzzy, ±1 FCFA/±7 jours) pour ces lignes, en pensant
  à tort que le groupe 3 du rapprochement (CDC F5) en avait seul la charge. **Corrigé (2)** : l'ORDRE voulu est
  déjà présent → doublon possible → à compléter → puis, SEULEMENT si la ligne est ajoutée, `REFERENCE_MANQUANTE`
  (ou `REF_WAVE_NON_CONFORME`) s'ajoute au signalement `AJOUTE`, jamais à sa place — une ligne sans référence qui
  ressemble à un encaissement existant reste donc un doublon possible, non ajoutée.
- Recette : cas 9.2 (paiement fichier technique) et 9.3 (doublon Wave 400 FCFA/3 jours) reproduits exactement ; les
  6 cas du tableau F1.4 ; référence manquante SANS doublon détecté (ajoutée, signalée) ET référence manquante AVEC
  un doublon détecté (non ajoutée, « doublon possible », pas « référence manquante ») ; avenant ; incohérence
  T+U+V≠S (dans/hors tolérance) ; écart de taux (commission ET accessoires) ; date future (V2-A28, y compris la
  date du jour elle-même acceptée) ; branche inconnue (avec/sans liste fournie) ; les deux branches de V2-A14 +
  confirmation qu'aucun vrai résultat de lecture ne déclenche jamais cette règle aujourd'hui.
- Tests : `backend/src/encImportRegles.test.ts`, 32 cas. `vitest` (154/154 tests backend), `tsc --noEmit` et
  `eslint` passent sans erreur (backend et frontend) ; `next build` (65 routes) inchangé.

#### Commit 4c — Application en base (fait, 2026-09-30)

- **Modèles** `EncContrat`, `EncEncaissement` (statut `A_CONFIRMER`/`CONFIRME`/`NON_RECU`, champs figés à la
  confirmation laissés `null`), `EncImport`, `EncSignalement` (enum `EncAnalyseSignalement`, 13 valeurs = celles de
  4b) — migration additive `20260930140000_encaissements_import_production`. `EncSignalement.numPolice` nullable (ligne
  sans police). 6 nouvelles relations vers `User` → `supprimerUtilisateurAction` compte désormais aussi imports,
  encaissements (saisis/confirmés/non reçus) et signalements traités.
- **`backend/src/encImportApplication.ts`** — `appliquerImportProduction(tx, lignes, params)`, toujours dans la
  transaction de l'appelant : refuse l'import ENTIER si une branche est inconnue (avant toute écriture), crée
  `EncImport` (`VALIDE` d'emblée, pas d'aperçu en F1), puis par ligne : verrou `pg_advisory_xact_lock` sur la police,
  résolution en LECTURE SEULE d'un partenaire déjà existant (`trouverPartenaireIdExistant`) et des taux de contrôle
  attendus (`resoudreTauxControleAttendus` — voir plus bas), `analyserLigne` (4b) avec ce contexte réel, contrat créé
  ou remis à jour (jamais `partAccessoiresPartenaire`), partenaire absent créé automatiquement (verrou dédié,
  `creeParId` = auteur de l'import), encaissement `A_CONFIRMER` avec NOTRE numéro PAI, signalements ; un audit
  `import_production` final. `toleranceIncoherenceFcfa` reçu en chaîne (`MontantEntree`) : le frontend n'a jamais à
  importer `encCalcul.ts` (toujours non réexporté).
- **Taux de contrôle câblés dès ce commit** (correction avant commit, 2026-09-30 — les tables/actions du commit 3a
  existaient déjà, restées non branchées à l'import dans un premier essai) : `resoudreTauxControleAttendus` cherche
  une ligne `EncTauxControle` par spécificité décroissante (produit+partenaire exact > partenaire seul > produit
  seul) ; sans ligne correspondante, `analyserLigne` saute le contrôle (comportement 4b inchangé, zéro signalement).
- **Écart comparé en MONTANT, pas en pourcentage** (second correctif avant commit, 2026-09-30) : un premier essai
  comparait deux fractions avec une tolérance en points (2 points) — signalé comme insuffisant (2 points auraient
  laissé passer 20 % de commission attendue contre 18 % réels, plusieurs dizaines de FCFA d'écart réel). Corrigé :
  montant attendu = taux paramétré × base (T+U pour la taxe, T pour commission/honoraires/accessoires), comparé au
  montant réel du fichier (V/W/X/U), tolérance = `toleranceIncoherenceFcfa` (LA MÊME que l'incohérence T+U+V≠S,
  `controle.tolerance_fcfa`, CDC V1 §3.8, 1 FCFA par défaut) — jamais une seconde tolérance dédiée. Plus de garde
  `T > 0` nécessaire (aucune division). Aucun `EncParametre` ni écran F9 ne fixe encore la base « accessoires = U/T »
  elle-même (V2-A20 toujours partiellement ouverte), à confirmer par le client.
- **Dépôt** : route DÉDIÉE `POST /api/encaissements/import/upload` (`.xls`/`.xlsx`/`.csv`, 10 Mo,
  `enc.importer_production`) ; la route commune Trésorerie est inchangée. `lib/encaissements/pieceJointe.ts` accepte
  désormais ces trois extensions. **Téléchargement** (`/api/encaissements/pieces-jointes/[id]`) : `enc.importer_production`
  pour le fichier d'un import `PRODUCTION` (D6, Finance + Technique), `enc.consulter` pour le reste.
- **Action serveur** `importerProductionAction` (`encaissements/import/actions.ts`, sans écran — 4d) : revérifie
  `enc.importer_production`, lit le fichier déposé, exige une branche par défaut si le fichier n'a pas de colonne
  « Branche », enregistre la pièce jointe et applique l'import dans UNE transaction (timeout **300 s**, `maxWait` 10 s).
  **Origine de l'import (V2-A14) — corrigée avant commit** : déduite de `enc.annuler_contrat` (exclusive à l'Équipe
  technique), jamais de `enc.marquer_paye` (un premier essai s'y était trompé — même résultat ici par coïncidence,
  mais la mauvaise permission conceptuellement) ni d'un nom de rôle : la règle du CDC est « l'annulation est réservée
  à qui peut annuler ».
- **Vérifié sur PostgreSQL 16 (Docker, migrations depuis zéro, sans seed), fichier synthétique anonymisé généré par
  script, 7 scénarios** : 5 000 lignes importées en **45-54 s** selon les passages → 5 000 contrats, 5 000 paiements
  à confirmer, 20 partenaires, 0 à traiter ; **réimport du même fichier** (~33-39 s) → 0 contrat créé, 5 000 mis à
  jour, 0 paiement, 5 000 « déjà présent » ; **branche inconnue** → refusé, aucune ligne écrite (pas même
  `EncImport`) ; **concurrence réelle, 3 variantes** — même police/paiements différents → 1 seul contrat (1 création
  + 1 mise à jour) ; même police/même paiement AVEC PaiementID → 1 seul encaissement, l'autre « déjà présent » ; même
  police/même paiement SANS PaiementID (clé date+montant) → même garantie, confirmant que le verrou de police couvre
  aussi le contrôle anti-doublon, pas seulement la création du contrat ; **taux de contrôle** — sans ligne
  `EncTauxControle`, 0 signalement ; une ligne posée pour le produit (commission attendue 50 %) → `ECART_TAUX`
  détaillant un écart de **447,55 FCFA** (montant attendu 699,30 FCFA contre 251,75 FCFA réels), jamais un pourcentage
  seul, sur les imports SUIVANTS uniquement (jamais rétroactif sur les 5 000 lignes déjà importées avant le
  paramétrage). Conteneur, script et bases jetables supprimés (3 passages Docker au total pour ce commit, un par
  correctif). Piège de test noté : `EncImport.fichierId` est unique — chaque import doit avoir sa propre pièce
  jointe (c'est le cas en usage réel : chaque dépôt reçoit un nouvel UUID).
- Tests : `backend/src/encImportApplication.test.ts` (6 cas) + 2 nouveaux cas dans `encImportRegles.test.ts` (écart
  détecté en montant même dans l'ancienne tolérance en points ; silence dans la tolérance de 1 FCFA). `vitest`
  (162/162 backend).

#### Commit 4d — Écran d'import (fait, 2026-10-02, dernier commit du F1, aucune migration)

- **`/encaissements/import`** (`enc.consulter`) : formulaire `ImportProductionForm` visible seulement avec
  `enc.importer_production` (revérifiée par chaque action) — dépôt via la route dédiée, puis
  `inspecterFichierProductionAction` (lecture seule : nombre de lignes, colonne « Branche » présente ?) ; la branche
  n'est demandée QUE si le fichier n'en porte pas (branches ACTIVES), et sans aucune branche un message renvoie vers
  la gestion des branches. Pendant l'import : bouton désactivé (pas de double envoi) et message d'attente (~1 min pour
  5 000 lignes) ; au succès, redirection vers le rapport. Historique des 50 derniers imports (`HistoriqueImportsTable`).
- **Rapport `/encaissements/import/[id]`** : chiffres clés en haut (`StatCard` partagé, inchangé), lignes rejetées
  avec motif (ligne annulée rejetée ou sans numéro de police), puis signalements À TRAITER et POUR INFO (compteurs
  par type complets ; détail plafonné à 500/200 lignes pour rester lisible et léger). Lien de téléchargement du
  fichier pour `enc.importer_production` seulement (même règle que la route, D6).
- **`/encaissements/branches`** (`enc.parametrer`) : liste, ajout, désactivation/réactivation — réutilise
  `creerBrancheAction`/`toggleBrancheActiveAction` (3a, `EncAudit` déjà tracé). Seul morceau du F9 livré.
- Libellés en clair (`components/encaissements/libelles.ts`) : modes (« Chèque », « Orange Money »…), types de
  signalement, montants à l'unité FCFA, dates formatées côté serveur (fuseau Africa/Abidjan, pas d'écart
  d'hydratation). Accès depuis l'accueil `/encaissements` (cartes) — navigation globale et composants partagés intacts.
- **Vérifié (Playwright, `next start` sur PostgreSQL 16 jetable, fichiers anonymisés générés par script)** : 29/29
  contrôles — Finance (sans branche → message ; crée une branche → proposée ; import → rapport 20 contrats/20
  paiements), Équipe technique (fichier avec colonne Branche, aucun choix demandé, rapport), réimport (0 créé, 20 mis
  à jour, 20 « déjà présent »), Consultation (ni dépôt ni bouton, historique et rapport lisibles, pas de
  téléchargement, route de dépôt 403, action appelée directement refusée, branches inaccessibles) ; 0 erreur
  JavaScript en console. Base, serveur, fichiers déposés, script et Playwright supprimés après.

#### Commit 4e — Retouches de l'écran d'import (2026-10-02, aucune migration)

- Historique : nom réel de la ou des branches suivi de « (colonne du fichier) » quand elles viennent du fichier.
  **`EncImport.branchesFichier`** (`Json?`, codes triés sans doublon, migration additive
  `20261002090000_encaissements_import_branches_fichier`) enregistre au moment de l'import les codes lus dans la
  colonne « Branche » (`null` si la branche a été choisie à l'écran). La reconstitution depuis les signalements et
  les contrats créés n'est plus qu'un **repli** pour les imports antérieurs (colonne vide) — fragile seule : un
  réimport sans création ni signalement y perdait sa branche. Vérifié sur PostgreSQL 16 jetable (migrations depuis
  zéro, aucun écart schéma/base, import réel → `["AUTO","SANTE"]`), puis appliqué sur la base de dev.
- Tableaux de signalements : numéro de police jamais coupé (`whitespace-nowrap`).
- Détail « doublon possible » : mention « Ajouter quand même » retirée tant que le bouton n'existe pas (il viendra
  avec la fiche police et les actions sur signalements : Ajouter quand même, Ouvrir la police, Marquer traité). Les
  signalements déjà enregistrés gardent leur ancien texte (jamais réécrits).

#### Commit 5a — Recherche et fiche police (F2) (fait, 2026-10-02, aucune migration)

- **Recherche** (`backend/src/encRecherche.ts`, `rechercherContratIds`) : n° de police, client (nom ou identifiant),
  partenaire, produit (libellé ou code), branche (code ou libellé), référence d'un paiement du contrat ; plusieurs mots
  (ET entre les mots, OU entre les champs, 6 mots au plus), jokers `%`/`_` cherchés tels quels. **Option C**
  (décision du 2026-10-02, sans extension PostgreSQL) : les deux côtés normalisés de la même façon, en JavaScript pour
  la saisie, avec `lower()`/`translate()` pour les colonnes (accents français, apostrophes et tirets ignorés).
- **Chemin rapide sans migration** : une saisie qui ressemble à un n° de police ou à une référence de paiement
  (`ressembleIdentifiant` : un seul mot, au moins 3 caractères dont un chiffre) passe d'abord par les index
  existants (`numPolice` unique, `EncEncaissement.reference`) — égalité (saisie telle quelle, majuscules,
  minuscules), puis préfixe insensible à la casse (`upper(...) LIKE`, sans `translate()` ; la collation de la base,
  `en_US.utf8`, empêche l'index de servir au préfixe). Le balayage `translate()` n'a lieu que si rien n'est trouvé,
  et pour les noms. Un n° de police exact masque donc les contrats qui ne contiendraient ce texte que dans un nom.
- **Temps mesurés** (PostgreSQL 16 jetable, données synthétiques générées en SQL, pire de 3 passages à chaud) :

  | Recherche | 50 000 contrats / 100 000 paiements | 150 000 / 300 000 (3 ans) |
  |---|---|---|
  | N° de police exact (toute casse) | 3 ms | 2 ms |
  | Référence de paiement exacte (toute casse) | 1 ms | 1 ms |
  | Préfixe de police / de référence | 50 / 46 ms | 77 / 86 ms |
  | Nom « nguessan » | 252 ms | 483 ms |
  | Partenaire | 280 ms | 1 158 ms |
  | Identifiant non trouvé (repli sur le balayage) | 770 ms | 1 994 ms |
  | Trois mots | 983 ms | 2 403 ms |
  | Aucun résultat | 1 107 ms | 2 140 ms |

  **Le balayage dépasse 1 s dès 50 000 contrats sur ces données** (une première mesure à 691 ms utilisait des noms et
  références plus courts) et atteint 2,4 s à 150 000. **Tâche avant mise en service** (conception §11, ligne 12a) :
  option B, colonne de recherche normalisée et indexée, à faire tant qu'il n'y a pas de données réelles. Essai
  écarté : un texte normalisé unique par contrat (références agrégées) était plus lent.
- **Situation** (`backend/src/encSituation.ts`, `calculerSituationContrat`) : encaissé = somme des Z **confirmés**,
  reste dû = prime TTC − encaissé ; négatif → « Trop-perçu », jamais un reste dû négatif.
- **Barre de recherche** (`components/encaissements/RechercheContrats.tsx`) montée dans
  `(dashboard)/encaissements/layout.tsx` uniquement (jamais l'en-tête global) : 8 suggestions (police, client,
  partenaire, branche, reste dû) via `suggererContratsAction` (`enc.consulter`), délai 250 ms, garde contre les
  réponses dans le désordre, flèches/Entrée/Échap. Entrée ouvre la suggestion choisie (ou l'unique suggestion), sinon
  la page de résultats `/encaissements/recherche?q=` (50 premiers par n° de police). Le survol choisit une suggestion
  (comportement de liste standard).
- **Fiche police** `/encaissements/contrats/[id]` (lecture seule, `enc.consulter`) : prime TTC, encaissé, reste dû ou
  trop-perçu, barre des versements (confirmé / à confirmer, ce dernier jamais compté), informations du contrat avec
  liens vers les imports qui l'ont créé et mis à jour, montants du fichier (S à X), paiements (n° PAI, date, mode,
  référence, montant, source, statut, saisi/confirmé le), signalements de la police (par contrat **ou** par n° de
  police : une ligne rejetée n'a pas de contrat ; 200 plus récents). `SignalementsTable` et `paiementLisible`
  déplacés dans `components/encaissements/` (partagés avec le rapport d'import).
- Vérifié : vitest (`encRecherche`, `encSituation`), Playwright sur PostgreSQL 16 jetable avec le fichier de test
  anonymisé importé par l'écran réel (22 contrôles : accents/apostrophes/tirets, plusieurs mots, référence de paiement,
  Entrée/clic/Échap, page de résultats, fiche, trop-perçu, accès Finance/Technique/Consultation, refus sans
  `enc.consulter`, aucune erreur console, pas de défilement horizontal à 390 px).

#### Commit 5a-bis — Recherche par début de mot (option B, 2026-10-04, migration additive)

Remplace le balayage `translate()` du 5a, trop lent à 150 000 contrats (2,4 s). Décisions D20-D22 (conception).
**Le commit 5a poussé (`6be7697`) ne contenait que le déplacement de `SignalementsTable`** (la commande `git add`
citait l'ancien chemin du fichier déplacé, refusé par git, ce qui a annulé tout l'ajout) : les fichiers du 5a sont
livrés avec ce commit.

- **`EncContratMot`** (`contratId`, `mot`, clé primaire composée, suppression en cascade avec le contrat) : mots
  normalisés du n° de police, du client (nom, ID), du partenaire (nom enregistré), du produit, de la branche et des
  références de paiement, **plus les parties d'un mot composé** (« N'Guessan » → nguessan, n, guessan ; « POL-0031337 »
  → pol0031337, pol, 0031337). `motsIndexes` (TypeScript) et le remplissage SQL de la migration appliquent les mêmes
  règles (0 écart sur 150 000 contrats comparés).
- **Colonne `mot` en collation « C »** (posée par la migration, non modélisée par Prisma) + btree ordinaire : sert
  `LIKE 'x%'` malgré la collation `en_US.utf8` de la base. Choisie au lieu de `text_pattern_ops`, que Prisma 7 ne
  déclare qu'en `raw` et voit comme un écart permanent (`migrate dev` recréerait l'index à chaque migration) ;
  avec la collation, `migrate diff` ne voit aucune différence (vérifié).
- **Recherche** (`rechercherContratIds`) : n° de police ou référence EXACTS d'abord par les index existants (le
  contrat exact seul) ; sinon chaque mot saisi doit commencer au moins un mot du contrat — un `EXISTS` par mot (un
  `INTERSECT` d'ensembles prenait 245 ms sur « courtage 7 », mot présent dans tous les contrats). **Limite assumée :
  un fragment au milieu d'un mot (« uessan ») ne trouve rien.**
- **Entretien** : `indexerMotsContrat` dans la transaction de l'import, à chaque contrat écrit (sauf réimport sans
  changement des champs indexés ni nouveau paiement). **Tout futur point qui crée un contrat ou un paiement avec
  référence (F3, 5c, relevés) doit l'appeler.**
- **Migration `20261004090000_encaissements_recherche_mots`** : table, index, clé étrangère, remplissage des contrats
  existants (SQL pur, idempotent ; rejoué : `INSERT 0 0`). Durée du remplissage : 23 s pour 50 000 contrats, 87 s
  pour 150 000 (3,5 millions de mots, 586 Mo avec index). Sans effet en production (aucun contrat avant la mise en
  service). **À appliquer sur la base de dev** (`prisma migrate deploy`) : sans la table, la recherche échoue.
- **Temps mesurés** (PostgreSQL 16 jetable, données synthétiques, pire de 3 passages à chaud, code final) :

  | Recherche | 50 000 contrats | 150 000 contrats |
  |---|---|---|
  | N° de police exact (toute casse) | 3 ms | 3 ms |
  | Préfixe / partie numérique du n° de police | 4 / 4 ms | 4 / 3 ms |
  | Référence exacte (toute casse) / préfixe | 3 / 3 ms | 1 / 3 ms |
  | Identifiant inexistant / identifiant client | 2 / 3 ms | 3 / 3 ms |
  | Nom « nguessan » / partie « guessan » | 5 / 4 ms | 4 / 4 ms |
  | Milieu de mot « uessan » (0 résultat, voulu) | 10 ms | 1 ms |
  | Trois mots (0 / 1 contrat) | 3 / 2 ms | 1 / 2 ms |
  | Partenaire « courtage 7 » | 3 ms | 2 ms |
  | Aucun résultat / un caractère | 1 / 2 ms | 1 / 1 ms |

- **Coût à l'import** (5 000 lignes, sur la base à 150 000 contrats) : nouvel import 64,4 s avec l'index contre 61,0 s
  sans (≈ 5 %) ; réimport sans changement 41,8 s (le saut évite toute réécriture).


#### Commit 5b — Onglet « À vérifier » (2026-10-04, aucune migration)

- **`/encaissements/a-verifier`** (`enc.consulter`) : signalements À TRAITER (`statut`) de tous les imports, plus
  anciens d'abord, 50 par page, filtres branche et type en GET (types proposés avec leur nombre). « Ouvrir la police » :
  la fiche, ou la recherche par n° de police pour une ligne rejetée (aucun contrat). Compteur sur l'accueil du module.
- **« Marquer traité »** (`marquerSignalementTraite`, `backend/src/encSignalements.ts` ; action
  `marquerSignalementTraiteAction`, `enc.confirmer_paiement` revérifiée) : `statut` → `TRAITE`, `traiteParId`,
  `traiteAt`, `resolution` = « Marqué traité » ou « Marqué traité — commentaire » (facultatif, 500 caractères), audit
  `EncAudit` `marquer_traite` dans la même transaction. Mise à jour conditionnelle (`updateMany` sur `statut =
  A_TRAITER`) : refusée si le signalement n'est plus à traiter ; deux traitements simultanés → un seul réussit.
  Équipe technique et Consultation : aucun bouton, action refusée si appelée directement.
- Colonne **« État »** (À traiter / Pour information / Traité par … le … (résolution)) sur les signalements de la fiche
  police et du rapport d'import (`SignalementsTable`, prop `afficherEtat` ; `etatSignalement` dans `libelles.ts`).
- Rien ici ne crée de contrat ni de paiement : l'index des mots (D22) n'est pas concerné. « Ajouter quand même » (5c)
  devra appeler `indexerMotsContrat`.
- **Vérifié** : vitest (5 cas `encSignalements`) ; Playwright sur PostgreSQL 16 jetable (fichier anonymisé importé
  par l'écran, 60 signalements synthétiques ajoutés pour la pagination), 15 contrôles : compteur 66 puis 65, pages
  50 + 16, filtre par type, marquer traité avec commentaire, second traitement refusé, état sur la fiche et le
  rapport, Technique et Consultation en lecture (aucun bouton, action rejouée refusée), 0 erreur console ; audit en
  base (1 ligne, commentaire en motif) ; deux traitements simultanés sur PostgreSQL → 1 réussi, 1 refusé, 1 audit.
- **Piège d'environnement** : arrêter la tâche qui a lancé `next start` ne tue pas le processus node (un serveur du
  5a occupait encore le port 3100). Après un test, arrêter le processus par son numéro.

#### Commit 5c — « Ajouter quand même » (2026-10-05, aucune migration)

- **Import** : `paiementIndique` (JSON du signalement) conserve désormais aussi `paiementIdFichier` et `numeroLigne`.
- **`ajouterPaiementQuandMeme`** (`backend/src/encSignalements.ts` ; action `ajouterQuandMemeAction`,
  `enc.confirmer_paiement` revérifiée) sur un signalement « doublon possible » À TRAITER : verrou par police (le même
  que l'import), relecture du statut, création du paiement « à confirmer » depuis `paiementIndique` (`source
  FICHIER`, notre numéro PAI, PaiementID du fichier et n° de ligne s'ils existent, `importId` d'origine, `saisiParId`
  = qui ajoute), signalement → TRAITÉ (`resolution` « Ajouté quand même — PAI-… », `encaissementCreeId`), mots de la
  référence ajoutés à l'index (`ajouterMotsContrat`, D22), deux audits. Refusé si plus À TRAITER, paiement indiqué
  incomplet, ou paiement déjà enregistré (`chercherDejaPresent`, désormais exportée par `encImportRegles.ts`, même
  règle que l'import). Anciens signalements sans PaiementID/n° de ligne : ajoutables (D19).
- **Écran** : bouton « Ajouter quand même » (confirmation en deux temps) sur les lignes « doublon possible » de
  l'onglet « À vérifier », Finance seulement.
- **Vérifié** : vitest (4 cas d'ajout + 1 cas d'import sur `paiementIndique`) ; Playwright sur PostgreSQL 16 jetable
  (fichier anonymisé importé par l'écran ; doublon TEST-0004, référence « OM-4402 » distincte du paiement existant),
  11 contrôles : « OM-4402 » introuvable avant puis trouvé après (référence exacte, et « om44 » par l'index des mots),
  deux clics simultanés → 1 paiement créé et 1 refus, fiche police (2 paiements, signalement « Ajouté quand même »),
  second ajout rejoué refusé, Technique et Consultation sans bouton et refusées en appel direct, 0 erreur console ; en
  base : 1 paiement (PaiementID FX-0005, ligne 5, à confirmer), mot « om4402 » indexé, 2 audits ; **réimport du même
  fichier** : la ligne revient « déjà présent », aucun nouveau doublon ni paiement.

#### Bloc F3/F4/F5 — plan 6-0 à 6f (validé le 2026-10-06, D25-D37 de la conception)

Remplace les commits 7 à 10 du §11 (saisie, paiement multiple, confirmation, relevés) ; la reprise F1.5 reste après ;
la correction et la contre-passation (F3.5, cas 9.9) sont hors bloc. Détail de chaque commit et de ses tests : conception
§11. Ordre : **6-0** index de `EncSignalement` ; **6a** moteur de confirmation `confirmerEncaissement` (backend seul,
seule fonction pour toutes les voies : verrou par police, rang de prise en compte, montants figés, exigibilité §5.3,
part d'accessoires, bénéficiaire des honoraires, trop-perçu renvoyé, `EncAudit`) ; **6b** F5 ligne par ligne et par
lot ; **6c** F3 saisie depuis la fiche police ; **6d** F4 un paiement pour plusieurs contrats ; **6e** lecture et
rapprochement des relevés (pur) ; **6f** import des relevés, écran des 4 groupes, frais des opérateurs (migration
`EncReleve`, `EncReleveLigne`, `EncFraisOperateur`, `EncPreferenceUtilisateur` — jamais une colonne sur `User`).

Décisions du 2026-10-06 :
- **V2-A2** : ordre RÉEL de confirmation (dernier rang + 1) ; « Finalement reçu » = nouvelle prise en compte à sa date.
- **V2-A6** : règle provisoire du moteur maintenue (excédent non ventilé).
- **V2-A11** : « Ajouter quand même » reste « à confirmer ».
- **Trop-perçu** : exclu des lots et de la confirmation automatique, décision ligne par ligne.
- **V2-A21** : l'écran du relevé suit la branche choisie (F5.1). **V2-A22** : groupe 4 affiché et exporté en 6f,
  bouton avec F6. **V2-A26** : ligne de relevé d'un « non reçu » montrée à part, avec « Finalement reçu ».
- **V2-A23, PROVISOIRE** : frais dédoublonnés par identifiant de transaction (le CDC dit « remplacer » ; à confirmer).
- **V2-A25, PROVISOIRE** : un paiement saisi au NET est confirmé au BRUT du relevé (sinon un reste dû de quelques FCFA
  resterait pour toujours), avec trace dans `EncAudit` et sur la fiche (montant saisi, montant corrigé, relevé, ligne).
- **Cas 9.10** : relevé réel `C:\Projets\donnees-sensibles\Releve_Wave_aout_2026_2809.xls`, lecture locale seulement,
  **jamais copié dans le dépôt**, seuls les totaux sont rapportés (attendu : 110 paiements, brut 397 900, frais 3 977,
  net 393 923).
- **F3.5** : une correction = contre-passation + nouvel encaissement, jamais une modification silencieuse.

#### Commit 6-0 — Index de `EncSignalement` (2026-10-08, migration additive)

`@@index([statut, creeAt])` (onglet « À vérifier », plus anciens d'abord) et `@@index([numPolice])` (fiche police,
signalements d'une ligne rejetée sans contrat) — migration `20261009130000_encaissements_index_signalements`
(`CREATE INDEX IF NOT EXISTS`, rejouée sans effet). Mesures sur PostgreSQL 16 jetable (150 000 contrats, 300 000
signalements dont 60 000 à traiter, pire de 3 passages à chaud) :

| Requête | Avant | Après |
|---|---|---|
| « À vérifier », page 1 / page 100 | 19 / 17 ms | 5 / 4 ms |
| « À vérifier » filtré par branche | 19 ms | 0,5 ms |
| Fiche police (contrat OU n° de police) / son compteur | 17 / 19 ms | 1,3 / 0,3 ms |
| Compteur de l'accueil (60 000 lignes comptées) | 7 à 12 ms | 10 à 17 ms (inchangé) |

Plans vérifiés : index `(statut, creeAt)` avec tri incrémental sur `id` ; fiche police en deux balayages d'index
(`contratId`, `numPolice`). Aucun écart schéma/base (`migrate diff` vide).

#### Commit 6a — Moteur de confirmation (2026-10-08, backend seul, aucune migration)

`backend/src/encConfirmation.ts` : **`confirmerEncaissement(db, { encaissementId, userId, maintenant, reprise?,
accepterTropPercu?, datePriseEnCompte? })`**, SEULE fonction qui confirme un encaissement, pour toutes les voies (F5 « Reçu » et « Finalement
reçu », F3, F4, relevé) — aucun autre code n'écrit les montants figés. Toujours dans la transaction de l'appelant :
- verrou par police de l'import (`police:<numPolice>`), puis relecture du statut (`A_CONFIRMER` ou `NON_RECU`) ;
- **garde-fou** : date de prise en compte TOUJOURS le jour de l'action (`maintenant`) ; une date fournie par l'appelant
  n'est qu'un contrôle et est refusée si elle diffère (ni passée ni future). Seule exception, le mode **`reprise`**
  explicite (F1.5) : prise en compte = date de paiement réelle, jamais de « Régularisation », audit
  `confirmation_reprise` ; rang = dernier rang confirmé du contrat + 1 (D27) ;
- montants figés par `figerEncaissement` sur le cumul des confirmés (contre-passations comprises) : AA, AB, AC, AD,
  commission, honoraires, reliquat exact au soldant ; exigibilité §5.3 (mois, date limite au jour paramétré,
  « Régularisation ») ; part d'accessoires police > partenaire > défaut ; bénéficiaire des honoraires en vigueur à la
  date de prise en compte (`beneficiaireHonorairesId`) ;
- **trop-perçu** : renvoie `TROP_PERCU_A_CONFIRMER` (excédent, restant dû) SANS RIEN ÉCRIRE ; confirmé seulement avec
  `accepterTropPercu`, motif tracé dans l'audit (D30 : jamais en lot ni en confirmation automatique ; excédent non
  ventilé, D28) ;
- écriture conditionnée au statut lu (`updateMany`), audit `confirmation` ou `finalement_recu` (rang, montants figés,
  part d'accessoires et sa source, exigibilité, bénéficiaire, trop-perçu), mois de rattachement = prise en compte.
Cœur pur `calculerConfirmation` (et `confirmerSuccessivement` pour enchaîner des versements) : testé sans base.
- **Vérifié** : vitest — 9.1 au centime (AA, AB, AD, commission, honoraires, mois), 9.4 (AB et AD des 3
  polices, octobre), 9.8 (67,60 × 3 puis reliquat 608,39 en octobre, total 811,19), les 5 lignes du tableau §5.3 et un
  jour limite paramétré, 9.5 partie calcul (AD 13 519,81, novembre, avant le 20/11, « Régularisation »), 9.6 (parts
  d'accessoires), bénéficiaire selon la prise en compte, rang, trop-perçu, « Finalement reçu », refus, garde-fou de la date (passée,
  future refusées ; reprise à la date de paiement sans « Régularisation », autre date refusée en reprise) — 19 tests. PostgreSQL 16
  jetable : deux confirmations simultanées de la même police → rangs 1 et 2 dans l'ordre réel, montants cohérents
  avec cet ordre (total des taxes 101,40) ; le même encaissement confirmé deux fois en même temps → un seul passe.
- **Pas encore branché** : aucun écran ni action ne l'appelle avant 6b (F5) et 6c (F3).

#### Commit 6b — Confirmation F5 ligne par ligne et par lot (2026-10-08, aucune migration)

- **`/encaissements/a-confirmer`** (« Confirmation des paiements »), **réservé à `enc.confirmer_paiement`** (page,
  actions et export ; Équipe technique et Consultation redirigées, actions refusées même rejouées directement, export
  403). Carte avec compteur sur l'accueil du module (Finance seulement). Paiements « à confirmer » ou « non reçus »,
  plus anciens d'abord, 50 par page ; filtres GET période de paiement, mode, partenaire, branche, recherche (même
  recherche que la barre du module) — `lib/encaissements/filtresAConfirmer.ts`, partagé avec l'export ; nombre et total
  affichés. Reste dû actuel de la police affiché, badge « Trop-perçu possible » quand le montant le dépasse.
- **Ligne** : « Reçu » (ou « Finalement reçu » sur un non reçu) → `confirmerEncaissement` (6a) ; un trop-perçu ouvre
  une demande d'accord explicite sous la ligne, rien n'est écrit avant. « Non reçu » : motif obligatoire (3 caractères),
  `marquerNonRecu` (`backend/src/encConfirmationLot.ts` : sous le verrou de police, seulement depuis « à confirmer »,
  statut NON_RECU + motif + auteur + date, audit `non_recu`, rien ne compte).
- **Lot** : cases, case d'en-tête, barre de sélection (nombre, total), confirmation avant d'appliquer ; « Reçu » ou
  « Non reçu » (même motif pour tous). `confirmerEnLot` / `marquerNonRecuEnLot` : une transaction PAR paiement (un
  paiement déjà traité par un lot simultané est compté « déjà traité », les autres continuent), 200 paiements au plus ;
  **trop-perçu écarté du lot** (D30), signalé pour une confirmation ligne par ligne.
- **Export Excel des « non reçus »** (`GET /api/encaissements/non-recus/export`, filtres de l'écran) : paiement, police,
  client, partenaire, branche, date, mode, référence, montant, source, motif, auteur et date du marquage.
- **Fiche police** : colonnes figées des paiements confirmés (rang, reste après, prime nette, accessoires, taxe,
  commission, honoraires), mois d'exigibilité et date limite, badge « Régularisation » avec dates de paiement et de
  prise en compte ; motif d'un non reçu.
- **Vérifié** : vitest (6 tests : cas 9.2 côté serveur, non reçu, lots avec trop-perçu écarté et déjà-traité refusé,
  limites) ; Playwright 28/28 sur PostgreSQL 16 jetable, fichier synthétique importé par l'écran réel (enc-finance@,
  enc-technique@, enc-consultation@) : 9.2 de bout en bout (à confirmer sans taxe → « Reçu » : AA 1 000, AB 466,20,
  AD 33,80, fiche à jour), non reçu + export + « Finalement reçu », lot de 4 dont un trop-perçu écarté puis confirmé
  explicitement (AA −500), deux lots simultanés (chaque paiement confirmé une seule fois), accès refusés. Mobile non
  vérifié (tableau en défilement horizontal sous la largeur du contenu).

#### Commit 6c — Saisie d'un versement depuis la fiche police (F3, 2026-10-08, aucune migration)

- **« Ajouter un versement »** sur la fiche police (`AjouterVersement.tsx`), réservé à `enc.saisir_encaissement`
  (bouton absent sinon, action `saisirVersementAction` revérifiée côté serveur) : date (aujourd'hui par défaut),
  mode, référence, montant (le reste dû est proposé). Enregistré ET confirmé dans la même transaction.
- **`saisirEncaissement`** (`backend/src/encSaisie.ts`) : sous le verrou de police, crée l'encaissement (`source
  SAISIE`, notre numéro PAI, audit `saisie`) puis le confirme par `confirmerEncaissement` (6a, D26) ; référence ajoutée
  à l'index des mots (D22).
- **Contrôles §8.1** (`controlerSaisie`, purs, erreurs par champ) : date, mode, référence et montant obligatoires ;
  date de paiement jamais dans le futur (le jour même accepté) ; montant > 0, deux décimales au plus ; Wave : `T_`
  suivi d'au moins 10 lettres ou chiffres (`estIdentifiantWave`, la même règle que l'import).
- **Alertes à confirmer explicitement, rien n'est écrit avant** (ni numéro consommé) : référence déjà utilisée dans un
  autre paiement (« Enregistrer quand même », motif tracé dans l'audit) ; trop-perçu (« Confirmer le trop-perçu »,
  D30). Un champ modifié après une alerte annule l'accord donné.
- **Vérifié** : vitest (9 tests : contrôles, 9.8 saisi à l'écran avec rangs et taxes, alertes sans écriture puis
  acceptées) ; Playwright 19/19 sur PostgreSQL 16 jetable (reste dû proposé ; 9.8 à l'écran : 67,60 ×3 puis 608,39,
  reste dû 0, « Régularisation » pour une saisie tardive ; Wave refusé puis accepté ; date future refusée ; référence
  déjà utilisée ; trop-perçu ; référence cherchable ; Technique et Consultation sans bouton et refusées même en appel
  direct ; formulaire sans défilement horizontal à 768 px).
- **À faire avant la mise en service — tablette** (CDC §8.2 : « utilisable sur tablette ») : les tableaux larges du
  module défilent encore horizontalement en largeur étroite — liste « Confirmation des paiements » (6b) et tableau des
  paiements de la fiche police (colonnes figées ajoutées en 6b), visible à 768 px. Le formulaire de saisie (6c), lui,
  tient à 768 px. À traiter dans un commit dédié (cartes empilées ou colonnes réduites sous la largeur d'une tablette).

## Module « Gestion Compta » (en conception, lot GC-0, 2026-10-22)

Troisième grand module métier, tiré du cahier `SIM-XX-XX` v1.0 (production, encaissements par relevé, rattachement, créances, TCA,
rémunération des partenaires, clôture, comptabilité Odoo en lot 2). Documents : [docs/PLAN_GESTION_COMPTA.md](docs/PLAN_GESTION_COMPTA.md)
(plan GC-0 à GC-12, risques, recette), [docs/compta-conception.md](docs/compta-conception.md) (arbitrages, modèle, permissions, règles),
[docs/maquettes-compta.html](docs/maquettes-compta.html), [docs/compta-questions-rfcrh.md](docs/compta-questions-rfcrh.md). **État (2026-10-27) : lots GC-0, GC-1a à GC-1f, GC-2a à GC-2e faits ; GC-3 commencé (3a schéma, 3b contrôles de saisie, 3c application en base, 3e moteur d'échéancier, 3f écran Production, 3h anomalies, 3i écran Paramètres ; GC-4 commencé : 4a schéma des encaissements, 4b lecture des relevés, 4c reconnaissance, 4d import en base, 4e écran Encaissements)**. **Navigation (2026-10-27)** : le module n'a plus de page d'accueil, ses rubriques sont dans la barre latérale (`frontend/src/components/layout/navCompta.ts`, source unique ; rubrique sans écran = « Bientôt »), `/compta` redirige vers `/compta/referentiels`, `e2e/compta-gc1d.mjs` adapté (95 contrôles). **GC-3a** : migration `20261101160000_compta_production` (`CptContrat`, `CptActe` — ajout seul —, `CptEcheance`, `CptImport` — empreinte et fichier uniques —, `CptAnomalie`, contraintes `CHECK`, triggers de suppression après mise en service), **appliquée sur les bases jetables, pas sur la base de dev** ; vérification : étape 9 de `e2e/compta-gc1a-schema.sh` (52 contrôles, `e2e/compta-gc3a-production.sql`). **GC-3e (moteur)** : `backend/src/cptEcheancier.ts` pur (somme des échéances = prime au centime, reliquat sur la dernière, T12 = 12 × 506 486 ; états à venir / due / en retard / payée ; reste dû), 17 tests. **GC-3b** : `backend/src/cptProduction.ts` pur (21 champs internes du bordereau, lecture typée d'une ligne, contrôles — bloquants : police, produit, dates, prime TTC ; alertes : partenaire inconnu, TTC ≠ HT + accessoires + taxe, tarif, mode incohérent avec la référence (T2), référence déjà utilisée (T4), ligne en double, mois clôturé ; prime offerte en information ; à la SAISIE la référence manquante / déjà utilisée / mode incohérent deviennent bloquants ; paiement groupé = même PaiementID — et comparaison avec l'import précédent : nouvelles, modifiées, absentes), 27 tests ; helpers de dates suffixés `Cpt` (collision avec `congesCalcul`). **GC-3c (application en base)** : `backend/src/cptImportProduction.ts` (`appliquerImportProductionCpt`, nom suffixé car Encaissements exporte déjà `appliquerImportProduction`) applique un fichier lu et contrôlé dans la transaction de l'appelant — un fichier ne s'importe qu'une fois (empreinte SHA-256), verrou `pg_advisory_xact_lock` par police en une seule requête (polices triées), ligne bloquante = anomalie `CptAnomalie` sans écriture, police inconnue = contrat + acte d'origine + échéancier + client (créé au besoin, « Client non renseigné » sinon) + index de recherche `CONTRAT` (`textesIndexContratCpt`), **police connue jamais réécrite** (écart = anomalie `CONTRAT_DIFFERENT_DU_FICHIER`, acte nouveau = `ACTE_A_TRAITER` pour 3d, doublon exact = inchangé), un acte autre qu'affaire nouvelle / renouvellement sur police inconnue est rejeté (`ACTE_SANS_CONTRAT`), échéancier impossible (fractionnement libre, par exemple) = contrat créé + anomalie `ECHEANCIER_NON_GENERE`, anomalies et audit écrits par lots de 1 000, bilan sur `CptImport.bilan`. Server Action `compta/production/actions.ts` (`importerProductionCptAction`, `cpt.importer_production`, relit le fichier et recontrôle l'empreinte, format PRODUCTION par défaut ou choisi, transaction de 300 s) — **sans écran avant 3f**. Vérification : étape 10 de `e2e/compta-gc1a-schema.sh` (`e2e/compta-gc3c-import.ts`, 35 contrôles sur base fraîche : neuf lignes aux cas variés, recherche, rejeu refusé sans trace, deux imports simultanés d'une même police ; `COMPTA_PERF=1` mesure l'import : **10 000 lignes en 82 s** le 2026-11-09, base Docker postgres:16, soit 10 000 contrats, 46 674 échéances, 3 000 clients — sous les 2 minutes visées ; ≈ 8 ms par ligne, donc un fichier de 100 000 lignes dépasserait le délai de transaction de 300 s : à découper ou à optimiser (insertions par lots) avant d'en accepter de si gros). **GC-3f (écran Production)** : rubrique « Production » de la barre latérale **disponible** (`/compta/production`, `navCompta.ts` : visible pour `cpt.importer_production` ou `cpt.saisir_contrat`, page lisible par tout compte `cpt.consulter`). La page montre trois indicateurs, le **formulaire d'import** (`ImportProductionCptForm`, seulement avec `cpt.importer_production` ; dépôt par `POST /api/compta/import/upload` PUIS second clic « Lancer l'import » → `importerProductionCptAction`, bilan affiché), la liste des contrats (50 récents, **recherche par mots** `?q=` sur l'index `CONTRAT` : police, client, apporteur, produit, référence), les **anomalies à traiter** (50 plus récentes) et l'historique des imports. Libellés et formats propres au module : `frontend/src/components/compta/libellesProduction.ts`. **Format d'import PRODUCTION par défaut** : migration `20261101170000_compta_format_production_defaut` (un en-tête par champ interne = libellé de `CHAMPS_PRODUCTION_CPT`, dates en texte JJ/MM/AAAA) — sans elle l'action répond « aucun format par défaut », puisque l'écran de paramétrage des formats n'existe pas encore ; `formatProductionParDefautCpt()` est la source, `cptFormatProductionDefaut.test.ts` échoue si le JSON de la migration diverge. **Piège évité** : `CONTRAT` est une entité de `CptMot` ; `rechercherCpt` gagne l'option `entites` et la page des référentiels l'utilise (`CLIENT`, `PARTENAIRE`, `PRODUIT`), sinon des milliers de contrats occuperaient les 500 places du résultat et feraient disparaître partenaires et produits. Vérification : `e2e/compta-gc3f.mjs` (25 contrôles, base neuve : format par défaut posé, import d'un CSV par l'écran réel — 2 contrats, 13 échéances, 1 ligne rejetée —, recherche, rejeu refusé, lecture seule + route de dépôt 403, mobile 390 px, aucune erreur JS) et `compta-gc1d.mjs` adapté (97 contrôles). **Migrations `20261101150000`, `…160000` et `…170000` non appliquées sur la base de dev** (`prisma migrate deploy` quand l'utilisateur le décide). **GC-3h (traitement des anomalies)** : `backend/src/cptAnomalies.ts` (`traiterAnomalieCpt` / `traiterAnomaliesCpt`, 200 au plus par appel) marque des `CptAnomalie` « traitées » — traitant, date, conclusion facultative de 500 caractères (« Marquée traitée » à défaut), audit `CptAudit` `traitement` — **sans rien corriger dans les données** ; mise à jour conditionnée au statut (`updateMany`) : deux traitements simultanés, un seul passe, la seconde personne reçoit « déjà traitée ». Server Action `traiterAnomaliesCptAction` (`compta/production/actions.ts`), **droit = `cpt.importer_production` OU `cpt.saisir_contrat`** (aucune permission nouvelle, donc aucune migration de rôles), revérifié côté serveur ; cases, commentaire et bouton `AnomaliesProduction` visibles seulement pour ces comptes (Direction en lecture seule : liste sans cases). Une anomalie traitée ne revient jamais « à traiter ». Tests : `cptAnomalies.test.ts` (9) et 10 contrôles ajoutés à `e2e/compta-gc3f.mjs` (35 au total). **GC-3g (mesures à 10 ans, 2026-11-09)** : `e2e/compta-gc3g-explain.sh` (Docker jetable, 150 000 contrats sur 10 ans, 600 000 échéances, 300 000 anomalies dont 60 000 à traiter, 900 000 mots d'index) chronomètre par `EXPLAIN ANALYZE` chaque requête de `/compta/production`, seuil 300 ms : **la plus lente fait 18 ms** (50 contrats récents, tri sur `creeAt` SANS index : tri partiel de 150 000 lignes), compteurs 5 à 6 ms, anomalies à traiter 0,07 ms (index `statut, creeAt`), recherche par mots 0,07 à 0,25 ms, contrats trouvés 7 ms, échéances en retard 15 ms. **Aucun index ajouté** ; le tri sur `creeAt` croît linéairement avec le nombre de contrats : à indexer si la table atteint le million. **GC-3i (écran Paramètres, 2026-11-09)** : rubrique « Paramètres » de la barre latérale **disponible** (`/compta/parametres`, visible pour `cpt.parametrer`, page lisible par tout compte `cpt.consulter`). Elle liste les formats d'import (type, ligne d'en-têtes, nombre de colonnes, défaut, actif) et, pour qui a `cpt.parametrer`, permet de **créer un format de bordereau de production à partir d'un fichier d'exemple** : dépôt par `POST /api/compta/import/upload` (garde élargie à `cpt.parametrer` ; un fichier d'exemple n'importe aucun contrat), lecture des en-têtes à la ligne choisie (1 à 50), association de chaque colonne à un champ du bordereau **suggérée** (`proposerFormatProduction` : accents, ponctuation, synonymes ; un champ n'est proposé qu'une fois) et toujours modifiable, **ordre des dates jamais deviné** quand les valeurs sont ambiguës (`devinerFormatDate`, `FORMATS_DATE_CPT`), contrôles avant enregistrement (champs obligatoires, doublons, dates sans ordre, nom de 3 à 80 caractères). Moteur pur `backend/src/cptFormatApercu.ts` (`apercuTableurCpt`, `construireDefinitionProduction`, qui délègue à `validerDefinitionFormat` ; `lireClasseur` de `cptImportLecture.ts` exporté), Server Actions `compta/parametres/actions.ts` (`apercuFormatProductionAction`, `creerFormatProductionAction` — le premier format actif devient le défaut —, `definirFormatParDefautAction`, `basculerFormatActifAction` — **le format par défaut ne se désactive pas** —), `cpt.parametrer` revérifié à chaque action, verrou `cpt:format:<type>`, audit `creation_format` / `format_par_defaut` / `desactivation_format` / `reactivation_format`. Un format créé sert réellement : une fois désigné par défaut, l'écran Production l'utilise (prouvé par l'e2e). **Formats de relevé créés à l'écran (2026-12-14, cahier §« Imports » : formats paramétrables pour les relevés ET les bordereaux)** : second bloc « Nouveau format de relevé » sur `/compta/parametres` (`cpt.parametrer`), même démarche que la production (type de relevé, fichier d'exemple, ligne d'en-têtes, association colonne → champ suggérée puis corrigeable, ordre des dates jamais deviné, nom, défaut). Moteur pur dans `cptFormatApercu.ts` : `proposerFormatReleve` (synonymes `SYNONYMES_RELEVE`, **provisoires, aucun vrai relevé fourni, Q6**) et `construireDefinitionReleve` (champs de `CHAMPS_RELEVE_CPT`, puis `verifierFormatReleveCpt` : référence, date et un montant — colonne signée ou crédit/débit — indispensables) ; la logique d'association est partagée avec la production (`proposerAssociations`, `construireDefinition`, comportement de production inchangé). Actions `apercuFormatReleveAction` et `creerFormatReleveAction(type, entree)` (même verrou par type, même audit `creation_format`, premier format d'un type = défaut) ; le composant `NouveauFormatProduction` sert aux deux via la prop `typesReleve`. Le modèle proposé provisoire (`creerFormatReleveProposeAction`) reste pour démarrer sans fichier. Tests : `cptFormatApercuReleve.test.ts` (4) ; `compta-gc3i.mjs` non relancé. **Restent** : modifier un format sur place (on en crée un nouveau puis on le désigne par défaut), bordereaux des partenaires (GC-9d). Tests : `cptFormatApercu.test.ts` (19) ; vérification : `e2e/compta-gc3i.mjs` (25 contrôles, base neuve requise : suggestions, blocage tant qu'incomplet, création, défaut, désactivation, import avec le format créé — dates `03/04/2027` lues JJ/MM/AAAA —, 403 pour la Direction, mobile 390 px, aucune erreur JS) et `compta-gc1d.mjs` adapté (98 contrôles). Piège de test : `getByText("Par défaut")` correspond aussi au bouton « Définir par défaut » (sous-chaîne) — utiliser `{ exact: true }`. **GC-4a (schéma des encaissements, 2026-11-09)** : migration `20261101180000_compta_encaissements` (**non appliquée sur la base de dev**), 3 enums (`CptTypeFlux` : ENCAISSEMENT, VIREMENT_INTERNE_ENTRANT / SORTANT, REMBOURSEMENT, TEST, FRAIS, AUTRE_DEBIT — le sens vient du type, `montant` est toujours positif ; `CptStatutEncaissement` : A_RATTACHER, SOLDE, SANS_OBJET ; `CptStatutCheque`) et 4 tables : `CptEncaissement` (identifiant métier `CPE-AAAA-NNNNNN`, **unique (compte, référence du relevé)** = RG-04, frais, payeur, téléphone, référence client, session `cos-…`, reste à rattacher, **`montantPasUnePrime` + motif** — ajout par rapport à la conception, nécessaire au cas T1 : 4 500 payés = 2 500 rattachés + 2 000 « pas une prime » ; invariant du moteur GC-5 : Σ rattachements validés + pas une prime + reste = montant), `CptReleve` (un par import, plusieurs par mois possibles), `CptTransfertInterne` (une ligne sortante et une entrante, chacune une seule fois), `CptCheque` (l'encaissement n'existe qu'à la remise en banque ; **les espèces n'ont pas de table** : un reçu de caisse est un encaissement du compte CAISSE). `CptRattachement` reste au lot GC-5a. Contraintes en base : montants positifs et reste + pas une prime ≤ montant, **statut ⇔ type** (seul un crédit attend un rattachement), motif obligatoire pour une part « pas une prime » (RG-03), relevé et rang vont ensemble, chèque reçu = sans date de remise ni encaissement. Triggers : **les champs qui décrivent une ligne d'encaissement ne changent jamais** (seuls statut, reste, pas une prime, motif, pièce et date Odoo évoluent), relevé et virement jamais modifiés, suppression et TRUNCATE interdits après la mise en service. Câblages W7 (4 entrées de classement) et W8 (3 relations `creeParId` comptées à la suppression d'un compte). Vérification : étape 11 de `e2e/compta-gc1a-schema.sh` (`e2e/compta-gc4a-encaissements.sql`, **64 contrôles** sur base fraîche, `migrate diff` vide), `tsc` backend et frontend propres. **GC-4b (lecture des relevés, 2026-11-09)** : `backend/src/cptReleve.ts` pur, indépendant d'`enc*` (réexporté par `index.ts`, jamais par `backend/client`). **13 champs internes** (`CHAMPS_RELEVE_CPT` : référence et date obligatoires, montant signé OU crédit/débit, frais, net, type chez l'opérateur, payeur, téléphone, référence client, libellé, session) ; `verifierFormatReleveCpt` (toutes les erreurs d'un coup : référence, date, montant sans colonne, champ inconnu, type incohérent) ; `lireReleveCpt` = `lireTableurSelonFormat` + `ligneReleveDepuisValeurs` (montant en centimes signés, frais toujours positifs, **un débit écrit en positif ou en négatif donne le même montant**, référence en majuscules sans espaces, téléphone réduit aux chiffres) ; contrôles `controlerLotReleve` — **bloquants** : référence, date ou montant manquant, **référence répétée dans le fichier (la première occurrence reste importable)** ; **alertes** : montant nul, frais supérieurs au montant, net ≠ brut − frais (crédits seulement, tolérance 1 FCFA), date future, date hors du mois du relevé ; `moisCouvertsReleve` / `moisPrincipalReleve` / `totauxReleve` (crédits, débits, frais). **⚠️ `formatReleveProposeCpt` : formats PROVISOIRES** pour les 5 types (Wave Business, Wave hors Business, banque, microfinance, PeyaPay), bâtis sur les colonnes décrites par le plan et non sur un vrai relevé (**question Q6 ouverte : aucun échantillon fourni**) ; **volontairement non posés en base** (pas de migration : un faux format « par défaut » en production serait pire qu'aucun) — ils serviront de modèle à l'écran de paramétrage (4e), la Finance enregistre le format réel. Tests : `cptReleve.test.ts` (36 + indépendance), relevé Wave synthétique lu de bout en bout (crédit, remboursement, transaction test), relevé bancaire à débit/crédit, date `03/04/2026` lue selon l'ordre déclaré. **GC-4c (reconnaissance, 2026-11-09)** : `backend/src/cptReconnaissance.ts` pur (indépendant d'`enc*` ; **`DecisionLigneReleveCpt`** suffixé : `DecisionLigne` existe déjà dans les exports d'Encaissements). `reconnaitreLignesReleve(lignes, contexte)` classe chaque ligne complète (`enLigneComplete`) — priorité : **déjà importée** (référence connue pour CE compte = RG-04, jamais recréée : un relevé importé deux fois ne crée rien) > **transaction test** (mot entier « test » dans le type ou le payeur) > **remboursement** (`refund` / `rembours…`, reconnu pour un **débit** ; un remboursement REÇU reste un crédit avec l'alerte `REMBOURSEMENT_RECU`, à classer « pas une prime ») > **frais** (débit seulement) > **virement interne** > crédit (ENCAISSEMENT) ou débit (AUTRE_DEBIT) ordinaire. **Appariement prudent** : contrepartie = ligne d'un AUTRE compte, de sens opposé, même montant (tolérance 0 par défaut), à ≤ 3 jours (réglable) ; reconnu seulement si **une seule** contrepartie est la plus proche en date ET qu'aucune autre ligne du relevé ne la réclame ; sinon alerte `VIREMENT_AMBIGU` et la ligne reste ordinaire (un humain tranche : se tromper ferait disparaître une prime ou compter deux fois le même argent). `bilanReconnaissance` (par type, virements appariés, alertes). Tests : `cptReconnaissance.test.ts` (27). **Ajustement du schéma 4a** (migration `…180000` corrigée, non appliquée ailleurs que sur bases jetables) : le relevé BNI arrive APRÈS celui de Wave, donc la ligne Wave déjà en base doit pouvoir devenir virement — le trigger autorise désormais **quatre passages seulement, le sens conservé** (ENCAISSEMENT ↔ VIREMENT_INTERNE_ENTRANT, AUTRE_DEBIT ↔ VIREMENT_INTERNE_SORTANT) ; un virement ne devient jamais test, remboursement ou frais ; SQL étendu à **72 contrôles**. **Piège trouvé par l'e2e** : une première règle « un des deux côtés est un virement » laissait un virement devenir une transaction test. **GC-4d (application en base, 2026-11-09)** : `backend/src/cptImportReleve.ts` (`appliquerImportReleveCpt`, nom suffixé comme `appliquerImportProductionCpt`), dans la transaction de l'appelant, **sans écran ni Server Action avant 4e**. **Un verrou global** `pg_advisory_xact_lock(hashtext('cpt:releves'))` pris EN PREMIER sérialise les imports de relevés (l'appariement lit les lignes des AUTRES comptes : deux imports simultanés, Wave et BNI, ne doivent pas se disputer la même contrepartie) ; un fichier ne s'importe qu'une fois (empreinte) ; le compte doit exister, être actif et du **bon type** (`TYPE_COMPTE_PAR_TYPE_RELEVE` : un relevé Wave ne va pas dans un compte bancaire) ; le mois du relevé est celui indiqué ou le plus chargé. Chaîne : contrôle du lot (4b) → lignes bloquées **ou datées d'un mois clôturé (`PERIODE_CLOTUREE`)** écartées en anomalies → références déjà connues du compte et contreparties libres des autres comptes (même montant, ±3 jours ; un crédit déjà entamé n'est plus une contrepartie) → reconnaissance (4c) → **numéros `CPE-AAAA-NNNNNN` réservés par bloc** (`reserverNumerosCpt` ajouté à `cptSequence.ts` : une instruction par année de la date de valeur, dans l'ordre du fichier) → `CptReleve` + encaissements en `createMany` (ids générés, `statut` A_RATTACHER avec reste = montant pour un crédit, SANS_OBJET sinon) → **pour un virement apparié : la ligne de l'autre compte passe en virement interne (mise à jour conditionnée à son état, sinon l'import échoue) et le `CptTransfertInterne` est créé** → anomalies par lots (rejets, alertes du contrôle et de la reconnaissance, cellules illisibles) → audit (création de chaque encaissement, `reconnaissance_virement`, `import_releve`) → bilan sur `CptImport`. **`CptReleve.nbLignes` / `totalCredits` = les lignes CRÉÉES par cet import** (pas celles déjà importées) : la somme des relevés d'un mois égale la somme de ses encaissements, base du contrôle mensuel (4e). **Limite pour GC-5** : les propositions de rattachement encore ouvertes sur une ligne qui devient virement devront être annulées par le moteur de rattachement. **Vérifié** : étape 12 de `e2e/compta-gc1a-schema.sh` (`e2e/compta-gc4d-import.ts`, **40 contrôles** sur base fraîche : relevé Wave aux cas variés, même fichier refusé sans rien laisser — numéro de séquence compris —, relevé réexporté avec recouvrement (T9), virement Wave → BNI de bout en bout, compte du mauvais type, mois clôturé, deux imports simultanés (un seul réussit), numérotation par année, trigger d'immuabilité) ; **`COMPTA_PERF=1` : relevé bancaire de 10 000 lignes 4,9 s + relevé Wave de 10 000 débits avec 10 000 virements à apparier 21,9 s = 26,8 s** (objectif : moins de 2 minutes). **GC-4e (écran Encaissements, 2026-11-09)** : rubrique « Encaissements » de la barre latérale **disponible** (`/compta/encaissements`, visible pour `cpt.importer_releves`, `cpt.identifier_encaissement` ou `cpt.classer_pas_une_prime` ; page lisible par tout compte `cpt.consulter`). Contenu : trois indicateurs (à rattacher, relevés importés, **écarts de contrôle mensuel**), **formulaire d'import** (`ImportReleveCptForm`, `cpt.importer_releves` seulement ; le compte est choisi AVANT et **son type détermine le type de relevé** donc le format — `TYPE_RELEVE_PAR_TYPE_COMPTE` / `TYPE_RELEVE_PAR_TYPE_COMPTE` inverse ; la caisse n'est pas proposée : les espèces se saisissent ; dépôt par `POST /api/compta/import/upload` PUIS second clic), **contrôle mensuel par compte** (crédits du relevé = primes rattachées + à rattacher + autres crédits « pas une prime » + virements internes reçus, badge « Concorde » ou écart), liste des encaissements **filtrable par compte, statut et nature** (50 par page), anomalies de relevé à traiter, historique des relevés. Actions `compta/encaissements/actions.ts` : `importerReleveCptAction(compteId, pieceJointeId)` (relit le fichier, contrôle l'empreinte, **format par défaut du type** sinon message « Aucun format par défaut… (Paramètres > Formats de relevé) », limites lues dans les paramètres, transaction de 300 s) et `traiterAnomaliesReleveCptAction` (`importer_releves` OU `identifier_encaissement`). **Moteur du contrôle** : `cptControleReleves.ts` pur + `cptControleRelevesDb.ts` (lecture seule ; un encaissement est rattaché à un mois par SON relevé, pas par sa date de valeur). **Correction de 4d** : `CptReleve.totalCredits` **exclut les transactions test** (le sens d'une ligne test n'est pas conservé et ce n'est jamais de l'argent reçu) — sans cela le contrôle ne pouvait pas être exact. **Paramètres** : section « Formats de relevé » (`FormatsRelevesProposes`, `creerFormatReleveProposeAction`, `cpt.parametrer`) : un bouton par type SANS format crée le **modèle proposé (provisoire)** comme format par défaut, audit `creation_format` avec `source: modele_propose`, jamais en écrasant un format existant. **Page Production** : ses anomalies sont désormais limitées aux imports `PRODUCTION` (celles des relevés vivent dans Encaissements). **Piège d'environnement rencontré** : des serveurs `next start` d'un lot précédent, restés sur le port 3100, répondaient avec l'ancien build (404 sur la nouvelle route) alors que `base-jetable.sh` annonçait « Serveur prêt » — arrêter les processus `node` par leur numéro avant de relancer. **Vérifié** : `e2e/compta-gc4e.mjs` (**32 contrôles** Playwright sur base neuve : sans format l'import dit pourquoi, formats proposés créés par le RFCRH, import Wave puis BNI par l'écran réel avec virement reconnu, contrôle « Concorde » par compte, filtres, même fichier refusé, anomalie traitée par le commercial et absente de « Production », Direction en lecture seule, routes de dépôt 403, mobile 390 px, aucune erreur JS), `compta-gc1d` (101), `compta-gc3f` (35), `compta-gc3i` (25), script de schéma (GC-4d 40/40, perf 10 000 lignes + 10 000 virements : 5,1 s + 20,7 s), 384 tests `cpt*`. **GC-5 (rattachement, 2026-11-10)** : **5a** moteur pur `backend/src/cptRapprochement.ts` (les 5 méthodes — référence exacte, référence incomplète, montant et date, groupe d'un partenaire, probable —, niveaux preuve / déduction / à confirmer, **contrats indexés une fois** : 10 000 encaissements × 50 000 contrats en 42 s dans un cas volontairement hostile, 1 000 × 5 000 en 0,2 s ; un encaissement résolu par sa référence ne « concurrence » pas un autre pour la méthode 3 ; transitions `transitionRattachementCpt`, plafonds `refusSommesValidationCpt`, `resteARattacherCpt`), 26 tests. **5b** migration `20261101190000_compta_rattachements` (`CptRattachement`, 3 enums ; contraintes : motif de rejet, reçu obligatoire à la confirmation, **le compte qui valide n'est jamais celui qui a confirmé**, un seul rattachement vivant par couple encaissement / échéance ; triggers : seul un ENCAISSEMENT se rattache, champs de la proposition immuables, statut qui n'avance que dans un sens, **plafonds Σ validés ≤ encaissement et ≤ montant dû vérifiés sous verrou en base**, suppression interdite après la mise en service) — étape 13 de `compta-gc1a-schema.sh` (`e2e/compta-gc5b-rattachements.sql`, 39 contrôles, `migrate diff` vide). **5c** couche base `backend/src/cptRattachement.ts` (lancer le rapprochement, confirmer, valider, rejeter, identifier à la main, classer « pas une prime » ; ordre de verrouillage fixe encaissements puis échéances, mises à jour conditionnées au statut, **avancement recalculé depuis les sommes** jamais incrémenté, groupes traités d'un bloc) — étape 14 (`e2e/compta-gc5c-rattachements.ts`, 40 contrôles dont deux cas de concurrence : une seule validation passe). **5d** écran `/compta/rattachements` (Server Actions revérifiant chaque permission : le Commercial confirme et identifie, le RFCRH valide, rejette et classe « pas une prime » ; trois composants clients ; rubrique active dans `navCompta.ts`) : `tsc`, `eslint` et `next build` propres, **script Playwright `e2e/compta-gc5d.mjs` écrit mais non exécuté à ce moment-là (exécuté depuis, 28/28 au lot GC-11)** (Docker Desktop ne redémarrait plus ce jour-là : à lancer avec `next build` puis `bash e2e/base-jetable.sh`). **5g (2026-11-30)** aide au rattachement sans référence à l'écran : bouton « Suggestions » sur chaque encaissement sans proposition (`SuggestionsRattachement.tsx`), `chargerSuggestionsRattachementCpt` / `choisirSuggestionRattachementCpt` (`cptRattachement.ts`, calcul `aideRattachementCpt` inchangé ; échéances **en cours** = 3 plus anciennes ouvertes d'un contrat `EN_COURS`, une suggestion par contrat, 10 affichées) ; retenir une suggestion crée une **proposition** `MANUELLE` à l'état `PROPOSE`, à confirmer avec le reçu puis à valider (jamais `VALIDE`), sous le verrou du rapprochement ; mêmes permissions que l'identification manuelle (`identifier_encaissement` ET `confirmer_rattachement`) ; aucune migration ; la garde des chèques C-67 s'y applique (échéance couverte jamais suggérée à une ligne de banque, choix forgé refusé, confirmation et validation refusées si le chèque arrive après) ; registre C-70 à C-72, questions Q40 à Q42 (provisoire) ; vérification `e2e/compta-gc5g.mjs` (base neuve). **Limites** : la signature manuscrite des validations (D5) n'est pas branchée ; le reçu est une référence saisie (la pièce jointe est prévue au schéma, pas à l'écran) ; la migration `…190000` n'est pas appliquée sur la base de développement. Détail des lots GC-2 : (**GC-2e** : onglet « Correspondances Odoo » de `/compta/referentiels` (tiers, compte, journal des partenaires, clients, produits et comptes d'encaissement, fiches à compléter d'abord, filtre, compteurs sur les fiches actives), moteur pur `backend/src/cptCorrespondancesOdoo.ts`, Server Action `modifierCorrespondanceOdooAction` (`cpt.parametrer`, audit `correspondance_odoo`, réindexation), aucune migration ; vérification : `e2e/compta-gc2e.mjs`, 46 contrôles, base neuve requise ; `compta-gc2c.mjs` attend désormais sept onglets) (**GC-2d** : recherche par début de mot sur les partenaires, clients et produits — table `CptMot` (collation « C » + btree, sans extension), `backend/src/cptRecherche.ts`, champ « Recherche rapide » et compteurs d'onglets sur `/compta/referentiels?q=` ; index écrit avec chaque fiche ; migration `20261101150000_compta_recherche_mots` **non encore appliquée sur la base de dev** (`prisma migrate deploy` quand l'utilisateur le décide) ; pire recherche 174 ms pour 150 000 clients ; vérification : `e2e/compta-gc2d.mjs` (35 contrôles, base neuve requise), `e2e/compta-gc2d-mots.ts` et étape 8 de `compta-gc1a-schema.sh`) (**GC-2c** : écran `/compta/referentiels`, six onglets, Server Actions `compta/referentiels/actions.ts` — droits C-16 provisoires revérifiés à chaque action, verrou `pg_advisory_xact_lock` pour taux et conventions, audit `CptAudit`, jamais de suppression, code de produit immuable ; rubrique « Référentiels » disponible sur `/compta` ; vérification : `e2e/compta-gc2c.mjs`, **79 contrôles** dont le refus serveur par rejeu de Server Action avec la session d'un autre rôle — `compta-gc1d.mjs` adapté, 83 contrôles ; ce script écrit en base : le rejouer exige une base neuve via `base-jetable.sh`) (**GC-2** : schéma des référentiels `CptPartenaire` / `CptClient` / `CptProduit` / `CptTauxTca` / `CptCompte` / `CptConvention` — taux jamais modifié, convention dont seule `dateFin` change, unicité `NULLS NOT DISTINCT` déclarée dans `schema.prisma` sous le même nom que l'index de la migration — et moteur pur `backend/src/cptReferentiels.ts` ; **recherche par mots (2d) à faire** ; vérification : étape 7 de `e2e/compta-gc1a-schema.sh`, 31 contrôles sur base fraîche) (socle de données, moteurs `cpt*.ts`, module/permissions/rôles/seed, navigation : branche de menu, carte d'accueil du portail, `/compta` gardé par `cpt.consulter` avec ses rubriques « Bientôt disponible » ; aucun autre écran). Vérifications : `bash e2e/compta-gc1a-schema.sh` et `bash e2e/compta-gc1c-roles.sh` (Docker, base jetable), `e2e/compta-gc1d.mjs` (77 contrôles, `next build` + `bash e2e/base-jetable.sh`, Playwright installé sans l'enregistrer ; avec Chrome installé : `E2E_CHROMIUM="C:/Program Files/Google/Chrome/Application/chrome.exe"`). **GC-1e** : `supprimerUtilisateurAction` compte les 5 relations `Cpt*` vers `User` (W8) ; trois tâches planifiées **vides** `COMPTA_CONTROLE_HEBDO` (lundi 07:30), `COMPTA_RELANCES` (lundi à vendredi 08:00), `COMPTA_RAPPEL_TCA` (les 10 et 17 du mois, 08:00) enregistrées dans le planificateur (W9, `frontend/src/lib/taches/compta.ts`) — **un planificateur actif les exécute dès son premier passage** : celui qui les remplira (GC-6/8/9) doit d'abord vérifier que le module est mis en service ; vérifications : `e2e/compta-gc1e.mjs` (même démarche que GC-1d). **GC-1f** : table `CptFormatImport` (index unique partiel « un format par défaut par type »), moteurs purs `cptFormatImport.ts` / `cptImportLecture.ts` (colonnes retrouvées **par en-tête**, dates ambiguës jamais devinées, type de fichier déduit du **contenu**) / `cptExportCsv.ts`, `frontend/src/lib/compta/pieceJointe.ts` et `exportFlux.ts`, routes `POST /api/compta/import/upload` et `GET /api/compta/export/essai` ; **plafond d'un dépôt = 10 Mo (décision du 2026-10-26)** : Next tronque le corps au-delà (`experimental.proxyClientMaxBodySize` de `next.config.ts`, non touché), donc la borne de `import.limite_taille_mo` est ramenée à 10 ; `normaliserEnteteCpt` provisoire ; vérifications : `e2e/compta-gc1f.mjs` (44 contrôles, 100 000 lignes exportées en CSV en 0,6 s et en Excel en 5,7 s) et étape 6 de `e2e/compta-gc1a-schema.sh`. Migrations `20261101090000` à `…140000` **appliquées sur la base de dev le 2026-10-26** (`migrate deploy` a aussi rattrapé 7 migrations antérieures, de `20261024090000` à `20261030090000` ; `migrate diff` vide).

- **Clé `compta`, préfixe de tables `Cpt`, permissions `cpt.*`, route `/compta`, lots `GC-n`** ; libellé affiché « Gestion Compta ».
- **RÈGLE D'INDÉPENDANCE (décision du 2026-10-22)** : ne jamais modifier le comportement de ce qui existe déjà (Trésorerie, Pointage, Congés,
  FeedbackApp, Encaissements). Le code métier utile est **copié** dans des fichiers `cpt*` (jamais importé depuis `enc*` ou `treso*`), même
  s'il est identique ; l'infrastructure générique (`getSession`, `prisma`, `notify`, `executerTache`, `avecSignature`, `@/components/ui`, `InputMontant`)
  est utilisée telle quelle. Seuls des **ajouts** sont permis dans les fichiers partagés (liste W1 à W11, `compta-conception.md` §3) : schéma, migrations,
  seed, `nav.ts`, `layout.tsx`, `page.tsx` d'accueil, classement de réinitialisation, `supprimerUtilisateurAction`, registre du planificateur.
- **Rattachement en deux étapes (décision du 2026-10-22)** : le commercial **confirme** avec le reçu (`cpt.confirmer_rattachement`, obligatoire pour les
  niveaux déduction et probable et pour toute identification manuelle), puis le RFCRH **valide** (`cpt.valider_rattachement`, signée). Seul un rattachement
  `VALIDE` rend la prime payée (RG-01). Le RFCRH ne porte pas la permission de confirmer.
- **Trop-versé (C-42, Q26, provisoire)** : annuler un règlement demande un choix explicite ; « versement fait » crée dans la même transaction une créance (`CptTropVerse`, migration `20261202090000`), récupérée par un virement classé « pas une prime » **en le liant** (écran Rattachements, lecture C-36 en plus) ou réimputée sur le net payable du jour (`cpt.regler_partenaire`, jamais l'auteur du règlement). Reste calculé ; **aucune retenue** ; tables en ajout seul, jamais supprimées ligne par ligne (`TRUNCATE` avant la mise en service). **Toute lecture du payé compte les réimputations** (`chargerLignesEnregistreesCpt`, `cpt_verifier_ligne_remuneration`). Moteur `cptTropVerse.ts` / `cptTropVerseDb.ts` ; étape 22 de `compta-gc1a-schema.sh`, partie 9v de `compta-gc9.mjs`.
- **Relevé reproductible (C-43, provisoire)** : si la fin de période est passée, le relevé est calculé à cette date (`chargerRemunerationPartenaireCpt(…, aLaDate)`, `contratALaDateCpt`). Les dates d'abandon (`CptEcheance.abandonneeLe`, `CptContrat.abandonneLe`, migration `20261203090000`) sont posées **par la base** au changement de statut ; avant la migration elles sont inconnues et l'abandon vaut pour toutes les périodes.
- **Alertes d'écart (C-44, provisoire)** : « Marquer traitée » (`cpt.gerer_conventions` + lecture C-36, motif, définitif, migration `20261204090000`) ; tolérance `remuneration.tolerance_ecart_fcfa` réglable sur `/compta/parametres` (`modifierParametreCpt`, `cpt.parametrer`) ; les alertes couvertes par la tolérance sortent de « à traiter » sans être effacées.
- **GC-4f — chèques et espèces (2026-11-30, C-60 à C-66 provisoires, Q35 à Q39)** : un chèque reçu ou un reçu d'espèces crée **tout de suite** un encaissement à rattacher sur un compte de type `CAISSE` (date de valeur = réception ; remplace la règle GC-4a « à la remise »), identité (compte, `CHQ-`/`ESP-` + numéro). La **remise en banque / dépôt** (`CptRemise`) écrit un **débit de caisse** que le crédit du relevé de la banque vient apparier par la reconnaissance des virements de GC-4c (aucun second mécanisme), aussi dans l'ordre inverse, sinon rapprochement à la main : la prime n'est comptée qu'une fois. **Deux règles à ne pas casser dans `cptImportReleve.ts`** : un encaissement d'un compte `CAISSE` n'est jamais une contrepartie de virement ; le débit d'une remise ne s'apparie qu'au relevé de sa banque. Droits : `cpt.importer_releves` (saisie, remise), `cpt.classer_pas_une_prime` (impayé), aucune permission nouvelle. Impayé : seulement un chèque remis, neutralisé « pas une prime » ; **refusé** s'il porte un rattachement (validé : rien n'est défait, Q35) ou une avance de taxe. Remise non retrouvée au-delà de `remise.delai_alerte_jours` (7) : contrôle hebdomadaire. Migration `20261211090000_compta_cheques_especes` (non appliquée sur la base de dev) ; `cptCaisse.ts` / `cptCaisseDb.ts` ; `e2e/compta-gc4f.mjs` et étape 23 de `compta-gc1a-schema.sh`. GC-11 : vider `CptRemiseLigne` et `CptRemise` avant les encaissements. **Chèque : le relevé fait foi (Q39, réponse provisoire)** : étape 1 dès la réception, **VALIDE seulement si la remise est retrouvée sur un relevé importé** (serveur, trigger `cpt_rattachement_valide_cheque`, bouton grisé) ; espèces : **même règle depuis C-98** (GC-10, migration `20261215090000`). **Double comptage (C-67)** : `refusLignesCouvertesCpt` — un crédit de banque qui peut être celui d'un chèque non retrouvé ne se propose, confirme, identifie ni valide sur l'échéance que ce chèque couvre ; trou restant pour les espèces et les autres échéances.
- **GC-3d — actes (2026-12-01, C-50 à C-59 provisoires sauf la date de référence, Q30 à Q34 et Q43)** : les actes d'un bordereau sont appliqués au contrat (`cptActes.ts`, `cptActesDb.ts` ; migrations `20261210090000_compta_actes` et `20261210100000_compta_actes_attente`, non appliquées sur la base de dev) : échéancier modifié par ajout, échéance encaissée jamais touchée, un même acte jamais deux fois, acte incohérent ou sur une police inconnue en anomalie (un renouvellement sur police inconnue crée le contrat, comportement antérieur). **Date de référence = date d'effet** (C-58, décision de l'utilisateur) : un retrait ou une annulation à effet futur attend (`CptActeAttente`, appliqué à l'import de production ou par la tâche des relances) ; il n'apparaît pas dans l'historique avant application et aucun écran ne l'annule. L'abandon est daté dans les colonnes de C-43. **Comportements existants modifiés (C-59)** : « la plus ancienne échéance » se lit sur la date prévue puis le rang ; une échéance abandonnée ne se confirme plus ; « déclaré payé non prouvé » compte les primes d'actes déclarées payées (`CptActe.declarePaye`). Effets sur la rémunération, y compris les périodes antérieures après résiliation (C-55, à confirmer, Q43). Chèques et rattachements en attente inchangés et signalés (C-57). **Aucun crédit de taxe après une ristourne** (C-56, Q34) ; Q9 (taux de ristourne) reste ouverte. Contrôles : `e2e/compta-gc3d-actes.ts` (étape 24 de `compta-gc1a-schema.sh`), `e2e/compta-gc3d.mjs`. Performance à 10 000 lignes non mesurée depuis ce lot.
- **R1 tranché (2026-11-27, C-41)** : **Gestion Compta fait foi pour la TCA, les honoraires et la rémunération des partenaires.** Les écrans de taxe et de rémunération portent une phrase courte qui le dit (`AvertissementTaxe` / `AvertissementHonoraires`, attribut `data-reference-compta`), plus aucun avertissement. **Tâche séparée à faire dans Encaissements** : rendre ses calculs de taxe et d'honoraires indicatifs ou les retirer (aucun fichier `enc*` touché par Gestion Compta).
- **Écart bordereau / conventions et période du relevé (C-39, C-40, 2026-11-27, provisoires)** : migration `20261201090000_compta_ecarts_remuneration` ; montants de commission et de gestion enregistrés à la création du contrat, comparés au dû du moteur (`cptEcartRemuneration.ts`, `cptEcartRemunerationDb.ts`, tolérance `remuneration.tolerance_ecart_fcfa`), alerte `CptAlerteControle` `ECART_REMUNERATION` listée sur `/compta/controle` (lecture C-36 seulement). Relevé par période (`du` / `au` / `periode=tout`, trimestre civil par défaut), solde = reste dû avec ouverture et clôture, un seul calcul (`cptReleveRemuneration.ts`). **Renouvellement sous le même numéro de police** : depuis GC-3d, la convention est choisie période par période (C-55).
- **Règlements de partenaires (C-37, C-38, 2026-11-27, provisoires)** : plus aucune avance volontaire (un règlement au-delà du net payable est toujours refusé ; `montantAvance` ne reste que sur les anciennes lignes). Une erreur se corrige par une **annulation tracée** (`CptAnnulationRemuneration`, migration `20261130090000`, ajout seul, jamais supprimée) : moteur pur `cptAnnulationRemuneration.ts` (même raison de blocage à l'écran et au serveur), écriture `cptAnnulationRemunerationDb.ts` sous le verrou `cpt:remuneration:<partenaire>`. **Toute lecture du payé doit écarter les opérations annulées** (`chargerLignesEnregistreesCpt`, fonction SQL `cpt_verifier_ligne_remuneration`). Jamais l'auteur ; la Direction (`cpt.trancher_litige`) peut annuler. Versement réellement parti à tort : non traité (Q26).
- **Lecture de la rémunération réservée (C-36, 2026-11-27, provisoire)** : permission `cpt.consulter_remuneration` (RFCRH, Direction, DG ; migration `20261129090000_compta_consulter_remuneration`, par permission sœur). Toute page, export, PDF ou action qui montre commissions, accessoires reversés, honoraires, conventions ou règlements de partenaires passe par `peutVoirRemunerationCpt` (`frontend/src/lib/compta/droitsRemuneration.ts` : consulter ET consulter_remuneration) ; l'onglet Conventions des référentiels aussi. Aucune permission d'écriture ne l'implique. Le Comptable n'y a plus accès (Q25, à revoir avec GC-10).
- **GC-CORR corr-b — trop-versé (C-80, C-81, provisoires, Q45, Q46)** : une récupération reste datée du classement ; la date de valeur du virement est affichée (fiche, relevé écran / exports / PDF, écran de liaison). À la liaison, le payeur (à défaut le libellé) est comparé au nom du partenaire (`controlePayeurTropVerseCpt`, règle `memeNomCpt`) : avertissement, jamais un blocage.
- **GC-CORR corr-c — actes (C-82, provisoire, Q47)** : la référence et la date de paiement déclarées sur la ligne d'un acte (appliqué ou en attente) sont enregistrées en ajout seul (migration `20261213090000_compta_corrections`) ; « référence déjà utilisée » (`indexerReferencesUtiliseesCpt`) et « déclaré payé sans encaissement » (`declarationAProuverCpt`, âge et référence) en tiennent compte. Pas le rapprochement automatique.
- **GC-CORR corr-e — annulation d'un rattachement validé (C-83 à C-86, provisoires, Q48 à Q50)** : ajout seul (`CptAnnulationRattachement`, migration `20261213100000_compta_annulation_rattachement`), permission `cpt.annuler_rattachement` (Direction ; **retirée au DG, C-96** ; jamais le validateur ni le confirmateur, serveur et base). **Tout calcul qui lit des rattachements doit passer par `RATTACHEMENT_VALIDE_CPT` ou `RATTACHEMENT_VIVANT_CPT`** (`cptRattachementActif.ts`). Échéance rouverte, montant à rattacher, rémunération en baisse (avance si versée), relevé passé inchangé ; **aucune ligne de taxe touchée** : « à régulariser », aucune avance sur cet argent. Le couple annulé peut être rattaché de nouveau par une personne (C-95, modifie C-86 : circuit complet, mention dans la justification ; le moteur ne le repropose pas ; unicité en base par le trigger `cpt_rattachement_couple_unique`, migration `20261214090000`) ; `cpt_rattachement_garde` ignore les annulés dans ses plafonds. `cptAnnulationRattachement.ts` / `cptAnnulationRattachementDb.ts` ; écran `/compta/rattachements` (`RattachementsValides.tsx`) ; GC-11 : `TRUNCATE` avec les rattachements.
- **GC-10 10a — anomalies (C-98 à C-101, provisoires, Q52 à Q55)** : rubrique « Anomalies » (`/compta/anomalies`, export `/api/compta/export/anomalies`) ; détections dans `cptDetection.ts` / `cptDetectionDb.ts`, **chacune sur la fonction de son module** (ne jamais recalculer ailleurs) ; traitement des détections `CptTraitementAnomalie` (ajout seul, clé du fait), droit `cpt.traiter_anomalie` (RFCRH, migration `20261215090000_compta_anomalies`) ; **espèces validables seulement une fois le dépôt retrouvé** (C-98, comme les chèques). `e2e/compta-gc10a.mjs`, mesure `compta-gc10a-mesure.ts`. **Performance (C-102, C-103, migration `20261215110000`)** : paires candidates de doubles comptages inscrites par la base (`CptPaireDoublon`), contrats sans encaissement en une requête groupée dont l'identité avec le filtre du contrôle hebdomadaire est testée (`compta-gc10a-identite.ts`) ; 0,38 s à 100 000 encaissements ; **volume à 10 ans non mesuré (disque plein)** ; ne jamais prendre un verrou consultatif PAR LIGNE dans un trigger.
- **GC-10 10b — clôture mensuelle (C-104 à C-112, provisoires, Q56 à Q63 ; vérifié le 2026-12-03 : étapes 12 et 26 de `compta-gc1a-schema.sh`, `e2e/compta-gc10b.mjs` 49/49 sur base neuve ; les autres scripts e2e ne sont pas relancés avant GC-11)** : rubrique « Clôture du mois » (`/compta/cloture`, `cpt.cloturer_periode`) ; règles pures `cptCloture.ts`, base `cptClotureDb.ts` (contrôles lus dans les fonctions de chaque module) ; **tout mois antérieur ou égal au dernier mois clôturé est fermé**, par le trigger `cpt_periode_verrou` (migration `20261215100000_compta_cloture`) et par l'application. **Aucune ligne de relevé n'est perdue** : enregistrée à la date du jour avec `dateOrigine` ; **toute reconnaissance lit `dateReconnaissanceCpt` / `dansLaFenetreReconnaissanceCpt`** (SQL : `COALESCE("dateOrigine","dateValeur")`). Mois d'imputation de la taxe : `dernierMoisFermeTaxeCpt`. Retrait et annulation à effet dans une période fermée : `planifierActeEnPeriodeOuverteCpt` (`dateEffetOrigine`). **Toute nouvelle table de faits datés doit recevoir le trigger.** GC-11 : vider `CptTacheCloture` et `CptPrimeAcquise` avant les périodes. Sous Windows, si les ports 55497 / 55498 sont réservés par le système, lancer avec `E2E_PG_PORT` / `COMPTA_PG_PORT` et `E2E_DATABASE_URL`.
- **GC-10 10c — tableaux de bord (C-113 à C-115, provisoires, Q64, Q65)** : `/compta/tableaux-de-bord` (rubrique « Tableaux de bord », en tête de barre) ; cartes choisies côté serveur par `cartesVisiblesCpt` (rémunération seulement avec C-36) ; calculs `cptPilotage.ts` (pur), lectures `cptPilotageDb.ts` (**chaque chiffre vient de la fonction de son module ; un total sur période manquant s'ajoute là et nulle part ailleurs**) ; graphiques `components/compta/BarresCpt.tsx` (SVG sans `<title>`). `e2e/compta-gc10c.mjs` 32/32 et `compta-gc1d.mjs` 101/101 ; volume non mesuré (GC-11).
- **GC-10 10d — exports (C-116, provisoire, Q66)** : route unique `/api/compta/export/listes/[liste]` (registre `frontend/src/lib/compta/listesExport.ts` : droit de l'écran, colonnes, lignes lues par lots) ; **les filtres d'une liste sont définis une seule fois** (`backend/src/cptListes.ts`) et lus par l'écran ET l'export ; **toute nouvelle liste ajoute son entrée au registre et un `LiensExportCpt`** ; anomalies en flux (`parcourirAnomaliesCpt`) ; écran `/compta/odoo` « non comptabilisés ». Inventaire dans `docs/compta-conception.md`. `e2e/compta-gc10d.mjs` 79/79, `gc10a` 52/52, `gc1d` 101/101. **Reste pour GC-11** : régression complète (tous les scripts, dont `gc4e`, `gc4f`, `gc5d`, `gc7`, `gc8`, `gc9`, non relancés après GC-10 10b à 10d), mesures de volume (dont T11).
- **GC-11 11e — remise à zéro et mise en service (C-117, C-118, provisoires, Q67, Q68)** : `backend/src/cptMiseEnService.ts`, écran `/compta/mise-en-service` (`cpt.mettre_en_service` lue sur le RÔLE), sauvegarde `GET /api/compta/mise-en-service/sauvegarde`. Une seule opération à usage unique : `TRUNCATE` des tables de faits (sans `CASCADE`) puis `CptMiseEnService`. Référentiels, formats et paramètres jamais vidés. **Toute nouvelle table `Cpt*` doit être classée dans `TABLES_REMISE_A_ZERO_CPT` ou `TABLES_CONSERVEES_CPT`** (`cptMiseEnService.test.ts` échoue sinon). Jamais exécutée ailleurs que sur base jetable (`e2e/compta-gc11e.mjs`). Aucune migration.
- **GC-11 11c — vérification avant mise en service (C-119, C-120, provisoires, Q69, Q70)** : `/compta/mise-en-service/verification` (lecture seule, `cpt.mettre_en_service`), calcul pur `cptVerificationService.ts`. Constate sans bloquer. **Toute question ajoutée à `docs/compta-questions-rfcrh.md` s'ajoute à `QUESTIONS_RFCRH_OUVERTES_CPT`** (ou aux répondues), sinon le test échoue.
- **GC-11 11d — documentation (C-121, Q71)** : procédure dans `docs/mise-en-production.md` § 11, guide `docs/compta-guide-utilisateur.md` (une page par profil). **Ordre imposé : mise en service, puis reprise des données, puis première clôture.** Reste à faire (hors lot) : reprise 11a — qui devra empêcher les relances sur l'historique repris —, recette T1 à T13, mesures (T11), bordereaux (9d), format Odoo, signature D5. Vérifications du lot : vitest, tsc, eslint, `next build`, `e2e/compta-gc11e.mjs`, `compta-gc4e.mjs`, `compta-gc5d.mjs` (les autres scripts non relancés ; `compta-gc1d.mjs` : rubrique « Mise en service » ajoutée à l'attendu du DG, non relancé).
- **GC-10 10-0 (suites de GC-CORR)** : couple annulé rattachable (C-95), DG sans annulation (C-96), avertissement « taxe à régulariser » à la déclaration d'un mois, sans blocage (C-97, `taxeARegulariserDuMoisCpt`).
- **GC-CORR corr-f — chèque impayé déjà validé (C-87, provisoire)** : le refus reste et dit de faire d'abord annuler le rattachement ; après annulation de tous les rattachements validés, l'impayé passe par le chemin existant. Deux gestes séparés (annulation : Direction ; impayé : `cpt.classer_pas_une_prime`), aucun bouton ne fait les deux.
- **GC-CORR corr-g — écran mobile du commercial (C-88, C-89, Q51)** : recherche du contrat par client / partenaire / produit / police dans l'identification ; « Contrat introuvable » = anomalie `CptAnomalie` `CONTRAT_A_CREER` (`cptContratAbsent.ts`), au contrôle hebdomadaire et dans les anomalies de « Production », sans notification ni création. **Tout nouveau tableau d'un écran ouvert au commercial doit être enveloppé dans `TableCartesCpt`** (cartes sous 768 px). Vérification de bout en bout du lot GC-CORR : `e2e/compta-corr.mjs` (base neuve requise).
- **Le DG est un superviseur (réponse Q4, 2026-10-23)** : le rôle qui porte `systeme.reinitialiser` reçoit, par permission sœur, `cpt.consulter`, `cpt.trancher_litige` et `cpt.mettre_en_service` — jamais une permission de saisie ou de décision comptable.
- **GC-6 — contrôle hebdomadaire (2026-11-24, terminé : 6a, 6b, 6c)** : écran `/compta/controle` (rubrique « Contrôle hebdomadaire », `cpt.consulter`, lecture seule) ; moteur pur `backend/src/cptSuiviHebdo.ts`, accès base `cptSuiviHebdoDb.ts` (les deux filtres `where` des listes servent aussi aux compteurs : aucun second calcul). **6a fait** : « encaissements sans contrat » = crédits `A_RATTACHER` (statut du rapprochement, non recalculé) ; « contrats déclarés payés sans encaissement » = `declarePaye`, non annulé, sans rattachement proposé/confirmé/validé ; âge en jours du calendrier depuis la date de valeur / la date de paiement déclarée (à défaut l'import) ; filtres GET période, compte (encaissements), partenaire et branche (contrats) ; pagination à 50 ; registre C-17 (provisoire). **6b fait** : tâches `COMPTA_RELANCES` (relance 7 j → commercial / production, alerte 30 j → RFCRH, escalade 60 j → direction ; seuils `CptParametre`) et `COMPTA_CONTROLE_HEBDO` (résumé du lundi, une fois par semaine) remplies ; migration `20261124090000_compta_alertes_controle` (`CptAlerteControle` : un palier se RÉSERVE avant tout envoi, unique par objet + identifiant + palier) ; notifications groupées (une par destinataire et palier), catégorie `SYSTEME`. **Palier sans destinataire** : réservé (jamais renvoyé), compté en erreur et tracé au journal technique (`COMPTA_PALIER_SANS_DESTINATAIRE`, sans donnée personnelle). **Règle du premier passage (C-18)** : module non mis en service = rien ; premier passage après la mise en service = arriéré réservé SANS envoi (marqueur `compta.relances_initiales`) ; une ligne ne reçoit que le palier le plus élevé franchi. Écart plan / code : `COMPTA_CONTROLE_HEBDO` était rangée en GC-9 dans le commentaire de `compta.ts`, le plan la met en GC-6. **6c fait** : cinq indicateurs en tête de `/compta/controle`, globaux, calculés par les MÊMES filtres `where` que les listes ; « taxe payée d'avance non encore imputée » **non calculée** (carte « Disponible au lot GC-8 ») ; « écart technique / réel depuis le 1er janvier » en **définition provisoire** (registre C-19, question Q17) : prime TTC des contrats déclarés payés en une fois (comptant) moins les rattachements validés sur ces contrats. Vérification : `e2e/compta-gc6.mjs` (41) et `compta-gc6b.mjs` (24) (base neuve requise), `compta-gc6b-relances.ts` (étape 15 de `compta-gc1a-schema.sh`). **Écart relevé** : `compta-gc1d.mjs` attendait « Rattachements » en « Bientôt » alors qu'il est un lien depuis GC-5d ; corrigé. Autre défaut de test corrigé : `compta-gc3a-production.sql` faisait `TRUNCATE "CptEcheance"` sans `CASCADE` (Postgres refuse avant le trigger, « referenced in a foreign key constraint »), ce qui arrêtait `compta-gc1a-schema.sh` à l'étape 9 — les étapes suivantes (GC-4, GC-5, GC-6b) n'étaient donc plus atteintes.
- **GC-7 — Clients et créances (2026-11-24)**. **7a fiche client — fait** : moteur pur `backend/src/cptCreances.ts` (tranches 0–30 / 31–90 / 91–180 / plus de 180, `syntheseContratCreanceCpt` : prime émise, encaissé prouvé = `CptEcheance.montantRegle` (tenu par `cptRattachement.ts` à la validation, RG-01), reste dû, reste échu / en retard, « déclaré payé non prouvé » = le reste dû d'un contrat que la production dit payé (inclus dans le reste dû, jamais en plus), ancienneté depuis la **date prévue** de la plus ancienne échéance impayée et échue (C-5) ; une échéance qui tombe aujourd'hui est échue (ancienneté 0) mais pas en retard ; 9 tests dont T7 et T12), chargement en lecture seule `cptFicheClientDb.ts` (`chargerFicheClientCpt`, `listerClientsCpt` par l'index de mots `CptMot`/`rechercherCpt`, aucun second calcul), écrans `/compta/clients` (recherche par début de mot, 50 par page) et `/compta/clients/[id]` (identité, totaux, contrats et échéances avec leur état, paiements PROUVÉS = rattachements `VALIDE` avec canal, référence, date, montant ; rattachements proposés ou confirmés à part « en attente de validation » ; sommes « pas une prime » avec motif ; accès `cpt.consulter`, lecture seule), rubrique « Clients » de la barre latérale, liens vers la fiche depuis `/compta/controle` et `/compta/production`. Les relances et échanges de la fiche arrivent avec 7d. **7b état des créances — fait** : `cptCreances.ts` (débiteur C-20 : client du contrat, ou partenaire apporteur marqué `estClient` qui paie pour ses clients ; `regrouperParDebiteurCpt`, `repartitionParTrancheCpt`, filtres GET `lireFiltresCreancesCpt`), `cptCreancesDb.ts` (`chargerEtatCreancesCpt` sur les contrats ayant un reste dû, calculés en mémoire ; `listerEcheancesProchesCpt` / `parcourirEcheancesProchesCpt` : échéances ouvertes en retard ou dues d'ici 7 jours), écran `/compta/creances` (rubrique « Créances et relances », `cpt.consulter`, tranches, détail contrat par contrat, « relance proposée » = signalement sans envoi, 50 par page) et `GET /api/compta/export/creances?vue=debiteurs|echeances&format=csv|xlsx` en flux (mêmes filtres que l'écran). **Pas de filtre « commercial »** : aucun commercial n'est rattaché aux contrats (Q18). Registre C-20. **7c relevé client PDF — fait** : `GET /api/compta/clients/[id]/releve` (401 sans session, 403 sans `cpt.consulter`, 404 client inconnu), gabarit `lib/compta/RelevePdfClient.tsx` propre au module (échéances, paiements validés, reste dû, ancienneté, aux couleurs du portail) ; **réutilisé : seulement l'infrastructure générique de `lib/pdf`** (`colors.ts`, `registerFonts.ts` pour la police embarquée, `format.ts` pour l'espace des milliers), jamais un document ni une règle d'un autre module ; lien « Relevé PDF » sur la fiche. **7d relances et promesses (Q10 option A, provisoire, AUCUN envoi) — fait** : migration `20261125090000_compta_relances_promesses` (`CptRelance` en ajout seul avec `origine` MANUELLE / AUTOMATIQUE pour un envoi futur, `CptPromesse`, triggers), `cptRelances.ts` (validation, `etatAffichePromesseCpt`, `relanceProposeeAvecPromessesCpt`), `cptRelancesClientDb.ts`, actions `enregistrerRelanceCptAction` / `evaluerPromessesCptAction` (`cpt.relancer` revérifiée). Règle C-21 : promesse TENUE dès que l'encaissé prouvé de la fenêtre [création, date promise] atteint le montant, NON TENUE le lendemain de la date promise sinon ; **état AFFICHÉ calculé à chaque affichage** par la seule fonction pure `etatAffichePromesseCpt` (fenêtre de preuve `prouvePourPromesseCpt`, chargement `cptPromessesDb.ts`), utilisée par la fiche, l'état des créances et la prévision, jamais le statut enregistré ; une promesse échue jamais évaluée s'affiche « non tenue » ; le statut enregistré n'est que la trace d'une évaluation faite par une personne (audit `evaluation_promesse`, pas de tâche planifiée faute d'auteur) ; « relance proposée » = échéance en retard sans promesse en cours. Classement de réinitialisation et blocage de suppression de compte mis à jour. **7e prévision d'encaissements — fait** : `cptPrevision.ts` pur (13 semaines ou 9 mois ; prévu = montants dus des échéances de la période, reste à encaisser, encaissé = rattachements validés par date de valeur, promesses en cours jamais ajoutées au prévu), `cptPrevisionDb.ts` (trois requêtes groupées par jour), écran `/compta/previsions` (rubrique « Prévision d'encaissements », `cpt.consulter`, lecture seule). Registre C-22. `e2e/compta-gc7.mjs` (base neuve requise ; T7 et T12 chiffrés).
- **GC-8 — Taxe sur les contrats (TCA), en cours (2026-11-26)**. **8a schéma — fait** : migration `20261126090000_compta_taxe` (`CptLigneTaxe` ajout seul avec origines AVANCE / RATTACHEMENT / IMPUTATION, `CptDeclarationTca` `CPD-AAAA-NN` un mois = une déclaration, `CptCreditTaxe`, quittance sur la déclaration ; triggers : **une ligne déclarée est verrouillée** (UPDATE et DELETE refusés ; seule l'affectation à une déclaration est permise), montants d'une déclaration figés, paiement une seule fois, crédit récupéré une fois ; index uniques : une ligne RATTACHEMENT et une IMPUTATION par rattachement, une AVANCE par encaissement). Classement de réinitialisation et blocage de suppression de compte mis à jour. Registre C-23 (conception). Aucun lien, aucun import d'`enc*` (R1 tranché depuis : voir C-41). Vérification : étape 16 de `e2e/compta-gc1a-schema.sh` (`e2e/compta-gc8a-taxe.sql`, 28 contrôles, `migrate diff` vide). `compta-gc5b-rattachements.sql` : le TRUNCATE de `CptRattachement` se fait désormais `CASCADE` (la nouvelle clé étrangère de `CptLigneTaxe` fait échouer un TRUNCATE simple avant le trigger).
  **8b moteur — fait** : `backend/src/cptTaxe.ts` pur (taxe contenue arrondie à l'unité, taux applicable, cinq cas, prorata et reliquat exact, avance et imputation, mois de la ligne ; 26 tests dont le tableau des cinq taux 169 / 37 / 96 / 278 / 0, T1, T3, T5) et `cptTaxeDb.ts` (`appliquerTaxeRattachementsCpt`, appelée par `validerRattachementsCpt` dans la même transaction, `taxerEncaissementCpt` pour l'avance, `rattraperTaxesManquantesCpt`). Registre C-24. Vérification : `e2e/compta-gc8b-taxe.ts` (étape 17 de `compta-gc1a-schema.sh`, 15 contrôles : T1, T3, T5 — 101 non redemandée —, reliquat 725, idempotence, taux manquant puis rattrapage, mois déjà déclaré). Piège : `pg_advisory_xact_lock` s'appelle par `$executeRaw`, `$queryRaw` ne sait pas lire son résultat `void`.
  **8c calcul du mois — fait** : `calculerMoisTcaCpt` (pur, 11 tests dont le report d'un trop-payé sur le mois suivant), `chargerCalculMoisCpt` / `listerTauxManquantsCpt` (lecture seule), écran `/compta/tca` (rubrique « Taxe sur les contrats d'assurance » de la barre latérale, accessible à tout compte `cpt.consulter`) : mention « Gestion Compta est la référence » en tête de chaque écran de taxe (`AvertissementTaxe`, C-41), calcul du mois, liste « taux manquant » (aucune taxe devinée ; la déclaration d'un mois est refusée tant qu'elle n'est pas vide), « Recalculer les taxes manquantes », avance de taxe sur un encaissement (par produit ou par numéro de police). Registre C-25. Vérification : `e2e/compta-gc8.mjs` partie 8c (T1, T3, T5 par le vrai moteur ; à payer 1 009 recoupé par SQL ; taux saisi puis recalcul ; refus serveur par rejeu sans permission ; 390 px). Le script se lance avec `E2E_PARTIES=8c` (chaque partie suppose les précédentes, sur base neuve).
  **8d déclaration, quittance, verrouillage — fait** : `declarerMoisTcaCpt` / `enregistrerPaiementTcaCpt` (`cptTaxeDb.ts`, sous le verrou `cpt:tca`), Server Actions `declarerMoisTcaAction` (`cpt.declarer_tca`) et `enregistrerPaiementTcaAction` (`cpt.payer_tca`), formulaire de paiement et de quittance sur `/compta/tca`. **Signature manuscrite NON branchée** (D5, décision du 2026-11-25) : tout est tracé dans `CptAudit`. Registre C-26. Vérification : e2e partie 8d (déclaration CPD-2026-01 = somme des lignes, lignes verrouillées — UPDATE SQL refusé —, quittance, crédit de 13 reporté : mars à payer 101 − 13 = 88, deux déclarations simultanées d'avril : une seule passe, rejeu direct sans permission refusé).
  **8e état par taux — fait** : `etatParTauxCpt` (pur, 4 tests), `chargerEtatParTauxCpt`, écran `/compta/tca/etat` (un tableau par taux : primes et accessoires hors taxe, base, impôt ; primes remboursées « à compléter (Q15) » ; crédits à part) et export `GET /api/compta/export/tca?mois=AAAA-MM&format=csv|xlsx`. Registre C-27. Vérification : e2e partie 8e (chaque taux recoupé par un GROUP BY SQL, export 200/401/403/400, 390 px).
  **8f suivi et rappels — fait** : `ligneSuiviTaxeCpt` / `chargerSuiviTaxeCpt` (pur 5 tests + trois requêtes groupées), écran `/compta/tca/suivi` (émise, exigible, payée d'avance et imputée, déclarée, payée par contrat et par mois), carte « taxe payée d'avance non encore imputée » **calculée** sur `/compta/controle` (`chargerAvancesNonImputeesCpt`), tâche `COMPTA_RAPPEL_TCA` remplie (`cptRappelTca.ts` pur 5 tests, `cptRappelTcaDb.ts`, `executerComptaRappelTca`). Registre C-28. **GC-8 terminé** ; reste ouvert : Q7 (taux SECURPRO saisi sur le contrat, jamais deviné), Q15 (primes remboursées), D5 (signature manuscrite non branchée). Vérification : e2e parties 8f (suivi, carte à 68 puis 0 après imputation, correction au premier mois ouvert) et `e2e/compta-gc8f-rappel.ts` à horloge simulée (étape 18 de `compta-gc1a-schema.sh` : module hors service, premier passage sans envoi, deux exécutions simultanées un seul rappel, rattrapage, payer, mois payé, jour limite paramétré).
- **GC-9 — Rémunération des partenaires, SANS 9d (en cours, 2026-11-26)** : les bordereaux des partenaires (formats inconnus) ne sont ni créés ni importés, T8 non traité. **9a schéma — fait** : migration `20261128090000_compta_remuneration` — `CptLigneRemuneration` (contrat, échéance, bénéficiaire, nature, convention, dû ; exigible / payable / payé **jamais stockés**), `CptDecisionModeRemuneration`, `CptReglementPartenaire` (`CPR-…`) + `CptAffectationReglement`, `CptCompensation` + `CptAffectationCompensation` ; **rien ne se modifie** (correction = nouvelle écriture ; seule la pièce Odoo vide se renseigne une fois) ; contrôles DIFFÉRÉS en base (Σ affectations = montant, compensation équilibrée, payé d'une ligne entre 0 et son dû, même partenaire et nature). Vérification : étape 19 de `compta-gc1a-schema.sh` (38 contrôles). Registre C-29, C-30.
  **9b moteur — fait** : `backend/src/cptRemuneration.ts` pur (18 tests, T6 et T6 ter) ; conventions par `conventionEnVigueurCpt` (date d'effet du contrat ; commission / accessoires sans apporteur = contrats du partenaire seulement ; honoraires = tout contrat) ; dû arrondi à l'unité, reliquat sur la dernière échéance ; payable au prorata de `montantRegle` ; prime abandonnée (annulée, résiliée) → à régulariser ; décision « en une fois / au prorata » ; lignes figées au premier règlement ; soldes par nature jamais compensés. Registre C-31 (Q20).
  **9c honoraires — fait** : `cptHonoraires.ts` (ventilation de l'exigible « sur primes encaissées / non encaissées », à régulariser, reste dû et ancienneté par `cptCreances.ts`) et `cptRemunerationDb.ts` (chargement en lecture seule d'un partenaire, 4ᵉ solde = créance s'il est client, montants de compensation lus **avec leur signe**) ; T6 bis (5 tests + étape 20 de `compta-gc1a-schema.sh`, 10 contrôles). Registre C-32 (Q21).
  **9e règlements — fait** : écrans `/compta/partenaires` (quatre soldes) et `/compta/partenaires/[id]` (soldes, honoraires, détail par échéance, nouveau règlement, décision « en une fois / au prorata », historique), mention de référence (honoraires, C-41) et « Bordereaux des partenaires : en attente des modèles de fichiers » ; rubrique « Partenaires » visible de tout compte `cpt.consulter`. Règle : **au-delà du payable, refusé**, sauf avance explicite avec motif dans la limite du reste dû ; jamais au-delà. Verrou `cpt:remuneration:<partenaire>`, `CPR-…`, lignes figées en bloc, audit, signature non branchée, aucune annulation de règlement. Actions `cpt.regler_partenaire`. `e2e/compta-gc9.mjs` (partie 9e, 33 contrôles). Registre C-33 (Q22).
  **9f compensation — fait** : `cptCompensation.ts` / `cptCompensationDb.ts`, action `cpt.compenser` : l'**avance** d'une nature est imputée sur le **net à verser** d'une autre (montant ≤ les deux, motif ≥ 10), jamais automatique, **jamais la créance** (RG-01) ; même verrou que les règlements ; audit, signature non branchée. `compta-gc9.mjs` partie 9f (16 contrôles). Registre C-34 (Q23).
  **9g relevés — fait (2026-11-27)** : `cptReleveRemuneration.ts` (un seul objet pour l'écran `/compta/partenaires/[id]/releve`, l'export `/api/compta/export/remuneration` et le PDF `/api/compta/partenaires/[id]/releve`, gabarit du relevé client avec la même infrastructure `lib/pdf`) ; mouvements dans l'ordre de saisie, leur somme = payé. `compta-gc9.mjs` complet : **64 contrôles** (PDF relu par `pdftotext`, requis). Registre C-35 (Q24). **GC-9 terminé sauf 9d** (bordereaux, T8) ; points ouverts : alerte d'écart de taux impossible (commission / gestion du bordereau non enregistrées, Q19), compensation avec la créance non gérée (Q23), aucune annulation de règlement ni de compensation (Q22), signature (D5) non branchée, R1.
  **Scripts e2e (corrigés le 2026-11-27)** : ne jamais attendre `networkidle` (le flux temps réel SSE garde une requête ouverte) ; `compta-gc7.mjs` et `compta-gc1d.mjs` attendent un élément précis (titre hydraté par React, redirection puis message, message d'une action). Le KO « 7a. aucun bouton sur la fiche » venait de l'**invitation aux notifications push** (un `<aside>` dans `<main>`, 1,5 s après le chargement), et non du formulaire de relance : le contrôle l'exclut désormais. 101/101 chacun.
- Question ouverte : Q5 (qui occupe chaque profil ; un seul rôle par utilisateur) — les rôles de départ « Compta – … » sont provisoires et se corrigent dans `/admin/roles`.

## Module Congés

La RH a son propre logiciel de congés (décision du 19/10). Le portail sert seulement à **demander** un congé, le **faire valider** (responsable du
service, puis RH) et **ne compter aucune absence** pendant le congé. **Retirés** : soldes, types de congé, date d'embauche, pièces jointes,
permissions de quelques heures (l'ancien module « Permissions d'absence » n'existe plus). Statuts (`StatutDemandeConge`) : `EN_ATTENTE_RESPONSABLE`,
`EN_ATTENTE_RH`, `MODIFICATION_DEMANDEE`, `VALIDEE`, `REJETEE`, `ANNULEE`. Référence `CNG-AAAAMM-NNNN` (`genererReferenceConge`, sous verrou).
Règles pures : `backend/src/circuitConge.ts`, `congesCalcul.ts`, `congesPasse.ts` ; écritures (une transaction, `RefusConge` annule tout) : `congesDb.ts`.

### Règles R1 à R14

- **R1 Nature** : `CONGE` ou `PERMISSION_EXCEPTIONNELLE` (`LIBELLE_NATURE_CONGE`), contrôlée par `preparerConge` (congesDb.ts, aussi pour R2 à R4).
- **R2 Motif** : 3 à 500 caractères, espaces réduits (`nettoyerMotifConge`, `MOTIF_CONGE_MIN` / `_MAX`).
- **R3 Période** : début ≤ fin, **jamais avant aujourd'hui, même pour la RH** (`refusDateDebutPassee`, `MESSAGE_CONGE_DANS_LE_PASSE` partagé avec le
  formulaire), 366 jours au plus (`MAX_JOURS_PERIODE`).
- **R4 Jours ouvrés** : lundi à vendredi hors `JourFerie` (`decompterJours`), affichés seulement (`nbJoursOuvres`) ; période sans jour ouvré refusée.
- **R5 Chevauchement** : refus si une autre demande du salarié est en attente, à modifier ou validée (`controlerChevauchement`,
  `STATUTS_CONGE_OCCUPANT_LA_PERIODE`). Un verrou par salarié (`verrouillerCongeUtilisateur`, clé `conge-utilisateur:<id>`) est pris par la
  soumission, la resoumission, la saisie RH et chaque décision.
- **R6 Circuit** (`resoudreParcoursConge`) : responsable (`Service.responsableId`, sans permission) puis RH (compte actif dont le RÔLE porte
  `conges.valider_rh`). Étape responsable **« non requise »** — demande directement `EN_ATTENTE_RH` — si le demandeur n'a pas de service, son
  service pas de responsable, le responsable est désactivé, ou le demandeur **est** le responsable (`resoudreEtapeResponsable`). Le décideur est
  recalculé à chaque action (`decideurPourStatutConge`) ; si le responsable devient inutilisable en cours d'attente, la RH décide à sa place et
  termine directement (`viaRepli`, historique `accord_par_repli`). Personne ne décide sa propre demande (`refusDecideurConge`).
  **Repli DG (O1)** : si aucun autre compte RH que le demandeur n'existe, le DG (RÔLE `treso.decider_dg`) décide à l'étape RH (`resoudreEtapeRH`) ;
  ni RH ni DG : dépôt refusé (`MESSAGE_AUCUN_DECIDEUR`).
- **R7 Actions d'un décideur** (`transitionConge`) : valider (responsable → `EN_ATTENTE_RH` ; RH ou DG → `VALIDEE`), refuser, demander une
  modification (motif ≥ 3 caractères). Observation RH facultative (500 car.), à l'étape RH seulement (`controlerObservationRH`). Le droit de décider
  se lit sur le RÔLE (`session.rolePermissions`), jamais sur une délégation. Les boutons impossibles restent visibles, grisés avec la raison
  (`actionsPossiblesConge`).
- **R8 Modification** : seul le demandeur renvoie (`/conges/[id]/modifier`, `resoumettreConge`) ; nature, motif et dates sont recontrôlés (R2 à R5), le
  parcours est recalculé, les décisions et l'observation sont effacées (l'historique les garde), les plages sont remplacées (R10).
- **R9 Annulation** (`transitionConge`, motif ≥ 3) : jamais une demande déjà rejetée ou annulée ; le **demandeur** tant que `dateDebut` n'est pas
  atteinte (`MESSAGE_CONGE_COMMENCE` ensuite) ; un compte dont le RÔLE porte `conges.annuler`, **à tout moment** (c'est la RH après le début).
- **R10 Plages** : une `PlageAbsenceAutorisee` (source `CONGE`, 00:00–23:59, `demandeCongeId`) par jour de la période (`creerPlagesConge`),
  `provisoire = true` dès la soumission (saisie RH : définitives), rendues définitives à la validation (`validerPlages`). Une journée couverte
  n'est **jamais** une absence, provisoire ou non (`journeeCouverteParAbsence`, lue par la tâche des absences et « Présence du jour »).
- **R11 Refus tardif** : au **refus** d'une demande dont des plages sont déjà passées (`joursPassesProteges`), le décideur voit la case
  « Compter les jours déjà passés comme absences » (`compterJoursPassesAbsents`, décochée par défaut). **Cochée** : plages passées retirées et une
  `Absence` `A_CONTROLER` créée (`compterJoursPassesAbsents` de congesDb.ts) par jour ouvré passé sans arrivée pointée ni absence existante, à
  partir de `lireDateDebutAbsences`, après le jour d'entrée en vigueur du compte (`jourEntreeEnVigueur`), compte actif. **Décochée** : plages
  passées gardées, jamais comptées absentes. Choix écrit sur la demande (`joursPassesComptesAbsents`) et en historique (`jours_passes`). La demande
  de modification n'offre pas ce choix : ses jours passés restent couverts.
- **R12 Saisie RH** (`saisirCongeRH`, `conges.valider_rh` sur le RÔLE) : congé pour un **autre** salarié actif, `VALIDEE` d'emblée
  (`saisieParRH`, étape responsable non requise, plages définitives), mêmes contrôles R2 à R5 ; le salarié est notifié.
- **R13 Pointage pendant un congé validé** : enregistré normalement, signalé « Pointé pendant un congé » (`pointeEnConge`, `joursPointesEnConge`).
- **R14 Visibilité** (`peutConsulterConge`) : le demandeur, le responsable ACTUEL de son service, les comptes qui portent `conges.valider_rh` ou
  `conges.consulter_tous` (rôle ou délégation). Liste complète et export : `consulter_tous` ou `valider_rh`.

### États d'une journée couverte

`etatPlageConge` (circuitConge.ts) est la **seule** règle d'affichage, jamais le champ `provisoire` seul : plage définitive → « En congé » ;
provisoire d'une demande en attente → « Congé en attente de validation » ; autre provisoire (demande refusée, annulée, à modifier) →
« Non compté absent (demande non validée à temps) ». Plusieurs plages le même jour : la plus forte l'emporte (`etatCongeDuJour`). Affichée dans
« Présence du jour » (onglet « Absence autorisée », `libelleAbsenceAutorisee`), « Mon équipe » (`etatJourMembre`, `equipe.ts`), le reporting
RH et son export (`pointageReporting.ts` : colonnes « Jours de congé », qui ne compte que les jours ouvrés « En congé », et « Pointé pendant un
congé »). L'export `/api/conges/export` donne le statut de la DEMANDE, pas l'état d'une journée.

### Plages retirées : annulation, refus, modification (décision du 20/10, Thierry)

Dans `deciderConge` : **annulation après le début** → plages supprimées **à partir de demain** (`aPartirDe = demain`) ; le jour même et les jours passés
restent couverts (« En congé » si le congé était validé, sinon « Non compté absent »). Annulation avant le début : toutes les plages. **Refus** et
**demande de modification** → plages d'**aujourd'hui** et des jours suivants supprimées (le jour même n'est donc **pas** gardé, contrairement à
l'annulation) ; jours passés gardés, sauf refus avec la case R11 cochée. Resoumission : aujourd'hui et la suite remplacés (`remplacerPlages`).

### Permissions

Quatre `conges.*` (module `conges`, source unique `congesPermissions.ts`, posées par la migration `20261030090000_conges_permissions_absence` ET par
le seed, synchronisation vérifiée par `congesPermissions.test.ts`) : `soumettre`, `valider_rh`, `annuler`, `consulter_tous`.
- **Attribution par permission sœur, jamais par nom de rôle** (le rôle qui porte la sœur reçoit la nouvelle ; seed : `permissionsCongePourCles`) :
  `soumettre` ← `pointage.pointer`, `treso.creer_demande`, `treso.decider_dg` ; `valider_rh` et `annuler` ← `pointage.corriger_pointage` ;
  `consulter_tous` ← `pointage.corriger_pointage`, `pointage.consulter_tous`, `treso.decider_dg` (le DG la reçoit, jamais `valider_rh`).
- **Rôles `estAdmin`** : ils ne reçoivent que `conges.soumettre` (en base de dev l'Admin porte les permissions sœurs : il serait devenu décideur RH et
  aurait supprimé le repli DG) ; `valider_rh`, `annuler`, `consulter_tous` se cochent à la main dans `/admin/roles`. **À vérifier en production avant
  déploiement** : quels comptes portent un rôle `estAdmin` (ils pourront demander un congé).
- **Lues sur le RÔLE** : `conges.valider_rh` (étape RH, saisie RH ; non délégable, `PERMISSIONS_DECISION_NON_DELEGABLES`), `treso.decider_dg` (repli),
  `conges.annuler`. `soumettre` et `consulter_tous` passent par `hasPermission` (rôle + délégations).
- **Responsable de service, sans permission** : désigné par `Service.responsableId`, comme « Mon équipe » ; il accède à « À décider » et au détail des
  demandes de son service. Sans `conges.soumettre`, `/conges` et `/conges/nouvelle` le redirigent vers « À décider ».

### Écrans et routes (`frontend/src/app/(dashboard)/conges/`)

Le layout garde la session (accès : `soumettre`, `valider_rh`, `consulter_tous`, responsable de service ou DG, sinon `/?error=acces_refuse_conges`) ;
chaque page revérifie. Menu « Congés » et compteur « À décider » : `lib/conges/navigation.ts` ; carte dans « Mon équipe ».
- `/conges` « Mes congés » et `/conges/nouvelle` (aperçu des jours ouvrés, `apercuConge`, mêmes contrôles que le dépôt) : `conges.soumettre`.
- `/conges/a-decider` : responsable de service, `valider_rh` ou DG ; chacun ne voit que ce qu'il peut décider **maintenant** (`chargerFileDecisionConges`,
  du plus ancien au plus récent). `/conges/[id]` : frise (`friseConge`), historique, actions ; `/conges/[id]/modifier` : le demandeur.
- `/conges/saisie-rh` : `conges.valider_rh`. `/conges/toutes` : `consulter_tous` ou `valider_rh`, 3 onglets en GET (« En congé aujourd'hui »,
  « À venir » = début dans 30 jours, « Toutes les demandes » : filtres du / au / service / statut / nature, défaut mois en cours et statut Validée,
  50 par page).
- `GET /api/conges/export` : mêmes filtres (`filtresCongesDepuisRecherche`, 400 si invalides, 401, 403), **toutes** les lignes sans pagination,
  13 colonnes (`COLONNES_EXPORT_CONGE`).
- Notifications (`lib/conges/notifier.ts`, catégorie `RH`) : dépôt → décideur de l'étape ; décision → demandeur et étape suivante ; annulation →
  `destinatairesAnnulationConge` (jamais l'auteur) ; saisie RH → le salarié.

### Rappel quotidien

Tâche `RAPPELS_CONGES` (« Rappels des congés en attente », `planificateur.ts`) : lundi à vendredi à 08:30, rattrapée après un arrêt comme les autres ;
exécution `executerRappelsConges` (`frontend/src/lib/taches/rappelsConges.ts`) via `executerTache`. `rappelCongeDu` (congesRappels.ts) : statut
`EN_ATTENTE_*` et dernier rappel (à défaut `etapeDepuis`, remis à zéro à chaque décision) d'au moins 24 h. Destinataires = ceux de l'étape
(`destinatairesEtapeConge`), jamais le demandeur. Priorité (`prioriteRappelConge`) : `IMPORTANT` si le congé commence dans 2 jours ou moins (ou a
commencé), sinon `INFO`. **Réservation** : `updateMany` conditionné au statut et au `dernierRappelAt` lu avant l'envoi, donc jamais deux rappels
pour la même demande, même avec deux exécutions simultanées. Suivi et « Lancer maintenant » : `/admin/journal-technique` (bilan « N rappels, N erreurs »).

### Intégrations

« Présence du jour » (`lib/presenceJour.ts`), « Mon équipe », reporting et export du Pointage, tâche des absences : voir « États d'une journée ».
**Purge du Pointage refusée dès qu'une `DemandeConge` existe**, même rejetée ou annulée (`refusPurgePointageAbsences` : exécution ET sauvegarde,
409), car elle supprimerait toutes les plages. **Suppression de compte** (`supprimerUtilisateurAction`) : compte les 5 relations de `DemandeConge`
vers `User` (demandeur, créateur, approbateur, valideur, annulateur) et affiche le message habituel au lieu d'échouer.

### Vérifications

Cinq scripts, **sur base PostgreSQL jetable seulement**, jamais la base de dev (chacun refuse une base dont le nom ne contient pas `jetable`, `e2e` ou
`conges` ; `conges-rappels.ts` : `jetable` ou `test`) :
`DATABASE_URL=… npx tsx e2e/conges-couche-base.ts` (couche base R3 à R12, repli DG, concurrence) et `e2e/conges-vue-ensemble.ts` (vue d'ensemble,
export) depuis la racine ; `npx tsx ../e2e/conges-pointage.ts` (lundi à jeudi) et `../e2e/conges-rappels.ts` depuis `frontend/` ;
`npm i --no-save playwright`, puis `PLANIFICATEUR_ACTIF=false bash e2e/base-jetable.sh && node e2e/conges-recette.mjs && bash e2e/arreter.sh`, puis
`npm uninstall --no-save playwright`. **Dernière recette** (`conges-recette.mjs`) : **48/48**, trois passages, 20/10/2026, aucune erreur JavaScript.

### Points ouverts

- **O1** : le repli sur le DG (RH seule demandeuse) est provisoire ; une seule condition à retirer, dans `resoudreEtapeRH`.
- **O2** : un responsable de service qui porte aussi `conges.valider_rh` valide les deux étapes d'une demande de son service (seule la propre demande
  est interdite).
- **O3** : la saisie RH n'accepte aucune date de début passée (R3) : un congé déjà commencé ne s'enregistre pas après coup.
- **Fusion faite (lot Q, 2026-10-22)** : la migration est le dossier `20261030090000_conges_permissions_absence` (après toutes les migrations d'Aristide ; sa copie `20261028110000_…`, restée par erreur dans la fusion, est supprimée). Elle contient aussi `ALTER TYPE "TacheNom" ADD VALUE 'RAPPELS_CONGES'`. Contenu rejouable ; jamais déployée en production : plus aucun renommage.

## Socle Portail — Authentification et permissions

### Contrat applicatif

`getSession()` / `hasPermission(session, "cle.permission")` /
`isAdmin(session)` / `getAccessibleModules(session)` — exportés par
`frontend/src/lib/auth.ts` (implémentation réelle dans
`backend/src/permissions.ts`, ré-exportée). **Toujours** vérifier les
permissions par ce contrat, jamais en dupliquant la logique, jamais en
appelant `auth()` directement ailleurs. Toute page/route/action protégée
revérifie la permission **dans son propre code**, jamais seulement via un
layout ou le masquage de l'UI.

- Provider Credentials uniquement, sessions JWT (pas d'adapter Prisma).
- **Retour après connexion (audit open redirect, 2026-10-10)** : UN SEUL point de validation, `cheminRetourConnexion` (`backend/src/cheminRetour.ts`), utilisé par la page de connexion ET le callback `redirect` d'Auth.js (`auth.config.ts`) — jamais de redirection après connexion sans passer par lui. Résultat toujours un chemin interne de la liste `PREFIXES_RETOUR_INTERNES` (sinon « / ») ; résolution `new URL(valeur, origine)` avec l'origine CONFIGURÉE (`AUTH_URL`, `origineSiteConfiguree`), jamais l'en-tête Host / x-forwarded-host ; refus des barres inverses, espaces, caractères de contrôle, identifiants, schémas et formes encodées (3 niveaux) ; `/login` admis seulement pour la déconnexion (option `autoriserConnexion`). `AUTH_URL` doit donc être l'URL publique réelle (sinon le lien absolu posé par le middleware retombe sur l'accueil).
- Email de connexion : nettoyé (`trim()`) et recherché insensible à la
  casse (`mode: "insensitive"`) ; le mot de passe reste sensible à la
  casse.
- **« Se souvenir de moi »** — le cookie brut a toujours un plafond de 30
  jours (`session.maxAge`), seule limite qu'Auth.js v5 permet de fixer
  globalement. La durée réellement appliquée dépend d'un `exp` JWT
  personnalisé (`jwt.encode` custom lisant `token.rememberMe`) : 30 jours
  si coché, 1 jour sinon (décoché par défaut). `rememberMe` n'est jamais
  exposé côté `Session`, uniquement interne au JWT.
- **Déconnexion automatique après inactivité — RETIRÉE le 2026-10-14** (demande du DG, fluidité du pointage ; plan
  `docs/PLAN_FIABILISATION_POINTAGE.md`, phase 1). `InactivityLogout`, `logoutForInactivityAction` et le message
  `?error=inactivite` n'existent plus (un ancien lien qui le porte affiche la page de connexion normalement, sans
  erreur). Il ne reste que les deux durées ci-dessus, **glissantes** (le middleware ré-encode le jeton à chaque page :
  1 jour sans la case, 30 jours avec, comptés depuis la DERNIÈRE page visitée) — prouvé par `e2e/session-glissante.mjs`,
  qui lit l'`exp` dans le jeton déchiffré. **Limite connue** : sur un poste partagé, l'utilisateur doit décocher la case
  et se déconnecter lui-même.

### `estAdmin` — accès à la console `/admin`

`Role.estAdmin` (booléen) remplace toute comparaison sur `role.name`.
`isAdmin(session)` teste `session.estAdmin`, recalculé à chaque
`getSession()` depuis la base (jamais depuis le contenu du JWT — retirer
l'accès admin d'un rôle prend effet immédiatement).

- **Indépendant du système `RolePermission`** — un rôle `estAdmin: true`
  garde un accès total à `/admin` même sans aucune permission de module ;
  cocher `estAdmin` ne donne **aucune** permission métier `treso.*`/
  `pointage.*`. Le rôle « Admin » du seed n'a volontairement aucune
  `RolePermission` (accès module dérivé uniquement du bypass `estAdmin`
  dans `getAccessibleModules()`).
- **`estAdmin` est figé après la création d'un rôle** — réglable
  uniquement à la création (`creerRoleAction`), plus jamais modifiable
  ensuite. `toggleRoleEstAdminAction` existe encore dans le code mais
  refuse systématiquement toute exécution (et est de toute façon retirée
  du manifeste de build Next.js, injoignable en pratique). Ce durcissement
  remplace l'ancienne protection dynamique « dernier rôle admin » (comptage
  à chaque tentative de retrait), devenue sans objet.
- `backend/prisma/set-admin.ts` rétablit `estAdmin: true` sur le rôle
  nommé « Admin » s'il ne l'est plus — filet de sécurité pour toute base
  migrée depuis un état antérieur à `estAdmin`. Il n'est plus lancé à
  chaque déploiement (retiré du service `init`, 2026-09-30) : lancement
  manuel à la première installation seulement.
- **Anomalie connue, non résolue** : le rôle « Admin » porte aujourd'hui en
  base 23 `RolePermission` réelles (toutes les permissions `treso.*`/
  `pointage.*`), ce qui contredit l'invariant documenté ci-dessus. Origine
  identifiée (rafale de clics le 2026-09-10, probablement liée à un test
  manuel sur le Module Pointage RH) mais jamais corrigée ni actée comme
  choix définitif — à trancher : soit retirer ces permissions pour revenir
  à l'invariant, soit documenter explicitement que l'Admin les porte
  désormais par choix assumé.

### Délégation individuelle de permissions (`PermissionDelegation`)

Permet à un utilisateur cumulant des permissions `treso.*`/`pointage.*` (ex:
un rôle combiné « Finance/RH ») d'accorder à un compte **déjà existant** un
accès précis, sans jamais dépasser ce qu'il possède lui-même.

- Une ligne = une permission déléguée d'un `donneur` vers un
  `beneficiaire`, `estActive`/`revokedAt`/`revokedById` — révocation
  jamais une suppression ni une réécriture, un nouvel octroi crée toujours
  une nouvelle ligne.
- **Calcul dynamique, jamais figé** : à chaque `getSession()`, une
  délégation active n'est comptée que si le donneur possède **encore**
  cette permission via son rôle actuel et reste actif — sinon
  silencieusement neutralisée dans le calcul (la ligne reste `estActive:
  true` en base, sans être réécrite). Si le donneur retrouve la permission,
  le bénéficiaire la retrouve automatiquement.
- `getSession()` expose deux listes distinctes : **`permissions`**
  (effective : rôle + délégations actives valides — celle que
  `hasPermission()` consulte partout) et **`rolePermissions`** (brute,
  uniquement le rôle — seule base pour déléguer : **interdit toute
  chaîne de délégation en cascade**, un bénéficiaire ne peut jamais
  redéléguer ce qu'il n'a reçu que par délégation).
- **`accorderDelegationAction`** — plafonné strictement côté serveur : la
  permission doit appartenir à `tresorerie`/`pointage`, le donneur doit la
  posséder via `session.rolePermissions` (jamais via une délégation
  reçue), pas d'auto-délégation, bénéficiaire actif et déjà activé (mot de
  passe défini).
- **`Role.peutEtreBeneficiaireDelegation`** (booléen, librement modifiable
  à tout moment depuis `/admin/roles`, contrairement à `estAdmin`) —
  détermine qui peut être choisi comme bénéficiaire. Jamais déduit d'un nom
  de rôle en dur. **Deux cas explicites l'ont à `true` par défaut** (aucun
  autre) :
  - « Collaborateur » (seed + migration de rattrapage, cas d'origine).
  - **« Assistant Finance »** (Tâche "Séparation Responsable Finance /
    Assistant Finance", voir plus bas) — **exception délibérée dès la
    création du rôle**, pas un oubli : un Responsable Finance doit pouvoir
    déléguer au cas par cas à son Assistant l'une des trois actions qu'il
    ne possède pas par défaut (alimentation de caisse, correction du solde
    d'ouverture, dépense directe), sans lui donner l'accès de façon
    permanente via son rôle.
- `revoquerDelegationAction` : le donneur d'origine, **ou** un Admin
  (`/admin/delegations`, vue de toutes les délégations tous donneurs
  confondus).
- Un compte ayant accordé ou reçu au moins une délégation (active ou
  révoquée) ne peut plus être supprimé définitivement (voir plus bas),
  seulement désactivé.

### Restreindre "Déléguer des accès" au Responsable Finance

Accès à `/delegations` resserré : jusqu'ici accessible à quiconque
possédait au moins une permission `treso.*` OU `pointage.*` via son propre
rôle — trop large, ouvrait la page à RH (permissions Pointage RH) et à
n'importe quel profil Trésorerie (Assistant Finance, DG). Réservé
désormais au Responsable Finance UNIQUEMENT.

**Garde retenue : `treso.valider_demande` ET PAS
`treso.approuver_validation_complete`** (sur `session.rolePermissions`,
jamais `session.permissions`, inchangé) — **`treso.valider_demande` seule
ne suffit PAS** : le rôle DG la possède aussi (il valide/rejette les
demandes au même titre que Finance, voir "Module Trésorerie — validation").
Une restriction littérale sur cette seule permission aurait donc laissé le
DG accéder à la page, contredisant l'exigence explicite de l'exclure.
**Conflit de spécification signalé et tranché avec l'utilisateur** (pas
une décision prise seule) : la seconde condition (absence de
`treso.approuver_validation_complete`, le marqueur du DG, jamais transmis
à Finance dans le seed) exclut spécifiquement ce rôle sans jamais comparer
de nom de rôle en dur — même principe que `estAdmin`/
`peutEtreBeneficiaireDelegation`. Alternative écartée : utiliser
`treso.cloturer_demande` seule (qui identifie déjà exclusivement Finance
aujourd'hui) — non retenue pour rester au plus près de la permission
explicitement nommée dans la demande.

Trois points de garde mis à jour avec exactement la même condition,
jamais dupliquée sous une forme divergente :
- `delegations/page.tsx` — redirection si non éligible.
- `accorderDelegationAction` (`delegations/actions.ts`) — revérifiée en
  tout début de fonction, avant `verifierEligibiliteDonneur` ; jamais
  seulement le masquage de page/formulaire.
- `(dashboard)/layout.tsx` — `canDelegerAcces` (nav), qui pilotait déjà
  `DELEGATIONS_ITEM` dans `Sidebar.tsx` : aucune modification nécessaire
  côté `nav.ts`/`Sidebar.tsx` eux-mêmes, seul le booléen d'entrée était
  trop large.
- `revoquerDelegationAction` **volontairement PAS restreinte** : un
  donneur (même RH) garde la capacité de révoquer une délégation qu'il a
  lui-même déjà accordée par le passé (ou un Admin, comme avant) — jamais
  bloqué par ce resserrement, qui ne porte que sur l'OCTROI de nouvelles
  délégations.

**Délégations RH existantes vérifiées, aucune orpheline** : requête
directe sur les 13 `PermissionDelegation` de la base de dev partagée (5
actives, 8 révoquées) — **toutes accordées par un donneur possédant déjà
`treso.valider_demande` sans `treso.approuver_validation_complete`**
(en pratique, toutes par le compte de test "Finance"), aucune par un
compte RH. Rien à traiter dans cette base ; si une délégation RH existait,
elle resterait active en base (jamais supprimée par ce changement, qui ne
touche que l'accès à la PAGE/l'action d'octroi) mais devenue non-gérable
(non-révocable) par son donneur RH lui-même — seul un Admin pourrait
encore la révoquer via `/admin/delegations`. **À surveiller sur une base
avec un historique différent.**

**Vérifications, parcours réel + rejeux réseau (comptes de test)** :
- Finance (Responsable) : `GET /delegations` → 200, formulaire complet
  visible, lien "Déléguer des accès" présent dans la sidebar.
- Assistant Finance, DG, RH, Collaborateur : `GET /delegations` → 307
  vers `/?error=acces_refuse_delegations`, lien absent de la sidebar pour
  les quatre (confirmé par recherche de `href="/delegations"` dans le
  HTML rendu — 0 occurrence).
- Rejeu réseau direct de `accorderDelegationAction` (arguments arbitraires,
  le contrôle de permission précède toute lecture DB) : refusé
  (`"Action non autorisée."`) pour Assistant Finance/DG/RH/Collaborateur ;
  passe la garde pour Finance (échoue ensuite normalement sur
  "Fonctionnalité introuvable" faute d'un `permissionId` réel — preuve
  que seule la NOUVELLE restriction, pas une régression, a été testée).

### Suppression définitive d'un compte utilisateur

`supprimerUtilisateurAction(userId)` (`admin/users`) — possible **si et
seulement si** le compte n'a jamais servi à rien : 18 relations vérifiées
(créateur/bénéficiaire/approbateur de demande, auteur de règlement,
déclarant/receptionnaire de retour, auteur d'entrée d'historique,
utilisateur du journal de caisse, employé/auteur de pointage/correction/
absence, destinataire de notification, plage d'absence autorisée, donneur
ou bénéficiaire de délégation, **auteur d'un motif Finance sur dépense non
justifiée** — voir "Motif Finance sur dépense non justifiée"). Si au moins
une relation existe : refus
avec message précis listant chaque catégorie non nulle, invitant à
désactiver plutôt. Le module Congés y ajoute les 5 relations de `DemandeConge` vers `User` (« Module Congés », Intégrations). Sinon : suppression réelle + `HistoriqueEntry`.
Toujours refusée pour l'auto-suppression et pour le **dernier compte dont
le rôle a `estAdmin: true`** (comptage des autres comptes admin restants).
Confirmation à deux temps côté UI, la vraie autorité restant toujours
côté serveur.

### Gestion sécurisée des Catégories/Objets

- CRUD complet (création, activation/désactivation, budget alloué)
  toujours réservé à `isAdmin()` sur `/admin/categories`.
- **`treso.gerer_categories`** (Finance dans le seed) ouvre en plus
  `/treso/finance/categories` — réutilise les mêmes composants que
  `/admin/categories`, mais limité à **créer** et **supprimer**
  (Activer/Désactiver et Budget alloué restent Admin-only, gardés comme
  leviers de configuration globale distincts).
  **⚠️ Désactiver / Réactiver ouverts à la Finance par le lot J bis (2026-10-20)** ; le budget n'est plus éditable ici (lot J).
- **Suppression définitive** (`supprimerCategorieAction`/
  `supprimerObjetAction`, n'existait pour personne avant, y compris
  l'Admin) : bloquée si au moins un Objet rattaché, au moins une Demande
  référençant directement la Catégorie/l'Objet, ou (pour une Catégorie) si
  `budgetAlloue` n'est pas `null`. Message de refus précis, invitant à
  désactiver plutôt.

### Invitation par lien

Deuxième méthode de création de compte (en plus de la création manuelle
avec mot de passe immédiat) : l'Admin renseigne nom/email/rôle, génère un
lien (`/invitation/{token}`, jeton aléatoire 256 bits, expire à J+7), et le
transmet lui-même — **aucun envoi d'email automatique n'existe dans le
projet**. `User.passwordHash` est nullable ; un compte « en attente »
(`isActive: false`, pas de mot de passe) ne peut pas se connecter tant que
la personne n'a pas finalisé son mot de passe via ce lien. Régénération de
lien possible pour un compte encore en attente.

### Service d'un utilisateur (`/admin/users`)

Chaque compte porte un `Service` optionnel (`User.serviceId`, nullable —
géré via `/admin/services`, ajouté par Thierry). Deux points d'écriture :

- **À la création** (`createUserAction`, `creerInvitationAction`) —
  **bug corrigé** : `createUserAction` omettait `serviceId` de l'objet
  passé à `safeParse()` (le schéma le déclarait, le `prisma.user.create`
  le référençait, mais `parsed.data.serviceId` valait toujours `undefined`
  faute d'être dans l'objet validé) — un service choisi dans le formulaire
  de création manuelle n'était donc **jamais** appliqué, quel que soit le
  choix de l'Admin. `creerInvitationAction`, elle, l'incluait déjà
  correctement. Corrigé en ajoutant `serviceId: formData.get("serviceId")`
  à l'objet de `createUserAction`.
- **Après création** (`updateUserServiceAction`, select inline dans le
  tableau des comptes, `UserServiceSelect.tsx`) — **bug signalé, non
  reproduit malgré un diagnostic approfondi** (dev et build de production
  standalone réel, vue bureau et carte mobile, changement isolé et
  rafales, navigation dure et douce, rechargement complet, et une
  simulation délibérée de course avec une mutation concurrente générant
  du bruit SSE ambiant) : dans chaque tentative, l'écriture en base
  réussissait et l'UI reflétait correctement la nouvelle valeur, y
  compris après rechargement complet. Cause exacte non confirmée
  empiriquement. **Durcissement appliqué par relecture de code** :
  `UserServiceSelect` resynchronisait sa sélection locale depuis
  `currentServiceId` via un `useEffect` à CHAQUE rendu du tableau — y
  compris ceux déclenchés par le SSE global `publishDataChanged()`
  (diffusé à TOUT changement, n'importe où dans l'app, jamais scopé à la
  ligne modifiée, voir "Rafraîchissement en temps réel"). Si une réponse
  réseau retardée d'un tel rafraîchissement sans rapport reflétait un état
  antérieur à l'écriture en cours sur cette ligne précise (course
  plausible sous activité concurrente réelle, seulement en production
  avec plusieurs utilisateurs simultanés — jamais reconstituée en local),
  la sélection revenait visuellement en arrière bien que l'écriture ait
  réussi. Retiré : `UserServiceSelect` s'initialise désormais UNE SEULE
  fois depuis `currentServiceId` (`useState`, jamais resynchronisé), même
  principe que `UserRoleSelect.tsx` (non affecté par ce bug) — la seule
  correction de valeur reste désormais le rollback explicite en cas
  d'échec réel de l'action, jamais un effet de bord d'un rafraîchissement
  global sans rapport. **À confirmer si le bug réapparaît malgré ce
  changement** : signe qu'une autre cause reste à trouver.

### Services et responsables (circuit de validation, commit 2, 2026-10-06)

Complète le modèle `Service` de Thierry sans rien casser (pointage, reporting par service inchangés).

- **8 services** (migration `20261006110000_services_responsables`, idempotente) : Commercial, Informatique,
  Direction DG, Finance, RH, Technique, Comptabilité, Marketing. « Direction » → « Direction DG » et « Ressources
  Humaines » → « RH » sont **renommés en gardant leur identifiant** (rattachements et filtres intacts) ; les services
  manquants sont créés avec un identifiant aléatoire (différent d'une base à l'autre). Vérifié sur une base
  PostgreSQL 16 portant les 5 anciens services et des membres.
- **`Service.responsableId`** (`User`, clé `RESTRICT`) : valide l'étape « Service » des demandes des membres du
  service. **N'importe quel compte actif**, membre du service ou non (décision du 2026-10-06) ; le sélecteur affiche
  le service de chacun à côté de son nom (« Nom — Service »). Facultatif en base (comptes créés après la migration),
  **obligatoire à l'écran** : création d'un service refusée sans responsable, et on le remplace
  (`definirResponsableServiceAction`, Admin, audit `CHANGE_RESPONSABLE`), on ne le retire jamais.
- **Service obligatoire pour un compte** à l'écran (création, invitation, sélecteur du tableau : plus d'option
  « Aucun service », `updateUserServiceAction` refuse le retrait) ; la base reste tolérante. Un compte existant sans
  service garde tout son accès, sauf la création d'une demande.
- **Création d'une demande refusée** (page ET `creerDemandeAction`, `messageBlocageCreationDemande`,
  `backend/src/services.ts`) si le demandeur n'a pas de service, si son service n'a pas de responsable, ou si ce
  responsable est désactivé — un message par cas. Jamais une demande bloquée plus tard dans le circuit.
- **Alertes** : « Service(s) sans responsable » sur `/admin` et `/admin/services` ; carte « Rôles et responsables »
  sur le tableau de bord Finance (`EquipeEtResponsables.tsx` : comptes ayant `treso.decider_finance` par leur rôle, et
  responsable de chaque service, signalé s'il manque ou est désactivé).
- **Un responsable ne peut être ni désactivé ni supprimé** tant qu'il l'est (désigner d'abord un autre responsable).
- **Seed** : chaque compte de test a un service, et chacun des 8 services un responsable — Commercial
  `responsable-commercial@`, Technique `responsable-technique@`, Comptabilité `responsable-comptabilite@`, Marketing
  `responsable-marketing@` (rôle Collaborateur), Finance `finance@`, Direction DG `dg@`, RH `rh@`, Informatique
  `admin@`. Le cas « service sans responsable » se teste sur une base jetable en retirant le responsable.
- **Vérifié** (Playwright, `next start`, PostgreSQL 16 jetable, 18 contrôles) : sélecteur « Nom — Service » proposant
  tout compte actif ; demande créée par un membre de Commercial ; responsable retiré → message à la place du
  formulaire, action rejouée refusée, alertes `/admin` et `/admin/services` ; responsable désigné depuis un autre
  service → alerte disparue, formulaire revenu ; désactivation d'un responsable refusée ; pas d'option « Aucun
  service » ; compte sans service et responsable désactivé → messages dédiés ; carte Finance ; aucune erreur JS.

**Règles du circuit décidées pour le commit 3 (2026-10-06), à appliquer dans cet ordre de priorité** — personne ne
valide jamais sa propre demande :
1. **Demandeur DG** : l'étape DG est sautée ; la Finance décide.
2. **Demandeur du service Finance, ou de rôle Finance ou Assistant Finance** (repéré par permission, jamais par nom
   de rôle) : les étapes Service et Finance sont sautées ; la demande va au DG.
3. **Demandeur responsable de service** : l'étape Service est sautée ; puis Finance.
4. **Tous les autres** : Service, puis Finance.

Une étape sautée s'affiche « non requise » dans la frise de progression.

**Responsable visible et attribuable (2026-10-07, aucune migration, circuit inchangé)** :
- **Écran Services** : responsable (nom, e-mail) ou badge rouge « Aucun responsable », nombre de membres, bouton
  « Désigner / Changer » (`ServiceResponsablePicker.tsx`, recherche parmi les comptes actifs ; un responsable peut être
  extérieur au service et responsable de plusieurs services). Remplacer un responsable demande une confirmation qui le
  nomme (il reste membre de son service).
- **Liste des utilisateurs** : badges « Responsable · <service> », filtre « Responsables seulement », case « Responsable
  de ce service » par ligne (`UserResponsableToggle.tsx`) ; même case dans le formulaire de création (le compte n'est
  créé que si la confirmation est donnée quand un autre responsable existe). L'invitation n'a pas cette case : un compte
  invité est inactif, il ne peut pas encore être responsable.
- **Bannière** « services sans responsable » (`components/admin/ServicesSansResponsableBanniere.tsx`) sur `/admin/services`,
  `/admin` et l'accueil des comptes `isAdmin`.
- **Seule porte d'écriture** : `designerResponsableService` (`frontend/src/lib/responsableService.ts`) →
  `changerResponsableService` (`backend/src/services.ts`, transaction, écriture conditionnée au responsable lu : deux
  changements simultanés, un seul passe). Garde `isAdmin` (la permission qui gère utilisateurs et services) revérifiée
  par chaque action ; audit `CHANGE_RESPONSABLE` (auteur, date, ancien → nouveau). Les demandes à l'étape Service
  suivent d'elles-mêmes le responsable actuel (`demandesServiceAValiderWhere`) : chacune reçoit une ligne d'historique
  `changement_responsable_service` ; le message prévient si certaines sont celles du nouveau responsable (il ne pourra
  pas les valider lui-même — règle du circuit, inchangée).
- **Refus serveur** (`messageRefusResponsableSansRemplacant`) : désactiver, supprimer, ou changer de service un compte
  qui est le seul responsable d'un service dont il est membre, sans remplaçant. Changer de service reste possible s'il
  n'est responsable que de services dont il n'est pas membre.
- Vérifié : vitest (refus et remplacement, 271 tests backend), Playwright 31/31 sur base PostgreSQL 16 jetable.

### Console admin (`/admin`)

Routes : `/admin/users` (créer manuellement ou par invitation, activer/
désactiver, changer le rôle, supprimer si jamais utilisé), `/admin/roles`
(matrice de permissions par module, créer un rôle avec `estAdmin`/
`peutEtreBeneficiaireDelegation` réglés à la création), `/admin/modules`
(activer/désactiver un module), `/admin/categories` (Catégories/Objets),
`/admin/delegations` (toutes les délégations). Chaque case à cocher
applique la mutation immédiatement (pas de bouton « Enregistrer » global).
Toute mutation est historisée dans `HistoriqueEntry`.

**`/admin/roles` : cartes pliables et réordonnables** (affichage seul, `RolesListe.tsx`) : le corps de chaque carte reste rendu par la page
(Server Component) ; plier le **cache** sans le démonter (les cases utilisent `defaultChecked`). Ordre (glisser par la poignée, ou « Monter » /
« Descendre » au clavier et au doigt) et cartes dépliées en `localStorage` (`admin-roles:ordre`, `admin-roles:deplies`), propres au navigateur,
jamais en base. Le compteur de l'en-tête compte seulement les permissions qui ont une case sur la carte (donc jamais les `systeme.*`).

**Renommer un compte** : `modifierNomUtilisateurAction(userId, nom)` (`admin/users/actions.ts`, Admin seul revérifié dans
l'action) modifie `User.fullName` (2 à 100 caractères, espaces réduits ; aucune écriture si identique) et écrit
`HistoriqueEntry` `CHANGE_NOM` (ancien → nouveau). UI : `UserNameEditor.tsx` (« Modifier » inline, tableau et cartes).
`getSession()` relit désormais `fullName` depuis la base (plus le JWT) : le nouveau nom s'affiche sans reconnexion. Les
textes déjà écrits (historique, notifications) gardent l'ancien nom, volontairement. `/profil` ne permet pas de changer son nom.

`DataTable` étant un Client Component, ses `columns` (avec leurs fonctions
`accessor`/`render`) ne peuvent jamais être construites dans une page
Server Component puis passées en props — toujours un petit wrapper Client
Component qui reçoit les données et construit lui-même les colonnes.

## Rafraîchissement en temps réel (SSE)

Le portail ne fait plus de polling : `src/lib/eventBus.ts` (singleton en
mémoire du process, `node:events`, conservé sur `globalThis` en dev pour
survivre au hot-reload) expose `publishDataChanged()`/
`subscribeDataChanged()`. `GET /api/events` (Route Handler SSE, sessions
authentifiées uniquement) diffuse un évènement `"data-changed"` ; `Topbar`
ouvre un `EventSource` au montage de l'AppShell et appelle
`router.refresh()` à chaque réception — **entièrement invisible** (aucun
bouton, aucun indicateur). Chaque Server Action qui modifie une donnée
affichée appelle `publishDataChanged()` en plus de ses `revalidatePath`.

**Limite connue** : le bus est en mémoire d'un seul process — ne
fonctionne qu'avec une seule instance de serveur (le déploiement actuel).
Un scaling horizontal futur nécessiterait un bus partagé (Redis pub/sub).

Protection anti-perte de saisie : un évènement reçu pendant qu'un champ
(`INPUT`/`TEXTAREA`/`SELECT`) a le focus est différé et appliqué au
`focusout`, jamais perdu ni appliqué en plein milieu d'une saisie.

## Design system — état actuel (post-rehaussement visuel)

En plus de la palette/typographie/composants de base (voir plus haut) :

- **Typographie** : tout montant financier qui EST l'information (pas une
  donnée annexe) reçoit `font-black`/`font-bold` + `tabular-nums` + une
  taille nettement supérieure à son libellé. Les libellés de `StatCard`
  restent en casse normale (jamais tout-majuscules, un des « tells »
  génériques à éviter).
- **Icônes de `StatCard`** : toutes en `bg-primary` (bleu SIM Assurances
  uniforme), quelle que soit la carte — seuls le filet de tête (3px) et le
  halo hover/focus varient encore selon `tone`/`toneSiActif` (signal
  d'urgence : une carte « à traiter » avec un compteur > 0 s'allume dans sa
  teinte, à 0 elle repasse en neutre).
- **Toasts sonner** : succès en bleu SIM Assurances (`primary-bg`/
  `primary`), pas vert — erreur/info/warning inchangés.
- **`--color-app-bg` = `#ffffff`** (fond blanc uniforme sur toute
  l'application, plus de gris-bleu pâle). `Card`/`StatCard` se détachent
  via `shadow-elevated` (ombre teintée bleu primaire) ; `DataTable` et les
  panneaux HTML bruts du reporting en ont été dotés pour la même raison.
- **Logo** : assets vectoriels (`public/logo-sim-blanc.svg`,
  `logo-sim-couleur.svg`), plus de bitmap WebP. Icône seule (triangle)
  factorisée dans `src/components/ui/brandIcon.ts`, réutilisée par la
  sidebar réduite, le favicon programmatique (`src/app/icon.tsx`/
  `apple-icon.tsx`) et `BrandBackdrop`.
- **`BrandBackdrop`** (filigrane pâle du pictogramme + fine bordure bleue,
  registre « papier à en-tête ») appliqué à **toute l'application**
  (`fixed`, `z-0` explicite sur le conteneur racine de l'AppShell —
  nécessaire, un `-z-10` sans stacking context propre le rend invisible),
  pas seulement `/login` : opacité 0.05 dans l'AppShell (contre 0.09 sur
  `/login`), positionné en coin bas-droit (`corner-br`) pour ne jamais
  interférer avec la Sidebar/Topbar.
- **`DataTable` responsive** : en dessous de `md`, bascule automatiquement
  en liste de cartes empilées (première colonne = titre, colonne
  « Actions » détachée en pied de carte) — les tableaux HTML bruts du
  reporting (grille dense, ligne de total) restent volontairement en mode
  tableau avec indice de défilement horizontal.

### Refonte visuelle des écrans d'authentification (connexion, mot de passe oublié, réinitialisation)

> **Mise à jour 2026-09-25 :** le **panneau bleu illustré de droite a été retiré** (décision produit). `AuthShell` n'affiche plus qu'une
> carte blanche unique et centrée (logo + formulaire, `max-w-md`) sur le fond blanc avec le filigrane discret ; la prop `tagline` a
> disparu (plus aucune page ne la passe). Les passages ci-dessous sur la « carte scindée »/le « panneau droit » sont donc historiques.

Changement **purement visuel** — aucune Server Action, validation,
redirection ni message d'erreur/succès n'a été modifié. Les 3 écrans
(`/login`, `/forgot-password`, `/reset-password/[token]`) sont passés d'une
carte unique (bandeau bleu + logo blanc en tête) à une carte scindée en
deux, à l'identique dans l'esprit d'une maquette de référence fournie
(panneau blanc formulaire + panneau illustré en dégradé de marque), avec
l'identité réelle SIM Assurances. **Le 4ᵉ écran du même groupe de routes,
`/invitation/[token]`, est volontairement resté sur son ancien habillage**
(hors périmètre de la tâche) — voir plus bas pourquoi ceci exclut
délibérément un vrai `(auth)/layout.tsx`.

**Aucun écran d'inscription** : le projet n'a jamais eu de flux "Sign Up"
(comptes créés uniquement par l'Admin, voir "Invitation par lien") —
confirmé qu'aucune des 3 pages ni le nouveau composant partagé n'y fait
la moindre allusion, vérifié par recherche de texte sur les pages rendues.

- **`src/app/(auth)/AuthShell.tsx`** (nouveau, Server Component) — coquille
  visuelle partagée par les 3 pages, importée explicitement par chacune
  (JAMAIS un `(auth)/layout.tsx`, qui aurait involontairement restylé
  `/invitation/[token]` au passage — ce 4ᵉ écran du même groupe de routes
  n'était pas dans le périmètre de la tâche). Structure : `grid
  sm:grid-cols-5`, panneau gauche blanc `sm:col-span-3` (logo couleur
  `logo-sim-couleur.svg` + `children`, le contenu propre à chaque page) et
  panneau droit `sm:col-span-2` (~40%) `hidden sm:flex` — **masqué
  entièrement sur mobile** (jamais réduit à un bandeau, la maquette de
  référence proposait les deux options ; masquer entièrement est plus
  simple et le formulaire reste pleinement lisible seul). Un
  `<BrandBackdrop>` supplémentaire, discret (`opacity-[0.05]`), habille le
  fond de page derrière la carte.
- **Panneau droit** : `.brand-gradient-bg` (classe déjà existante,
  réutilisée telle quelle — jamais un second dégradé défini) + un
  `<BrandBackdrop>` en filigrane **clair** (voir prop `watermarkColorClassName`
  ci-dessous), `watermarkPosition="corner-br"`, `showBottomAccent={false}`
  (le filet dégradé du bas n'a plus de sens sur un fond déjà bleu) + un
  texte d'accroche fixe ("Bienvenue sur le portail SIM Assurances") et une
  sous-phrase (`tagline`, prop de `AuthShell`) courte, adaptée par écran
  (contexte trésorerie pour la connexion, confidentialité pour la demande
  de réinitialisation, sécurité du compte pour le nouveau mot de passe).
- **`BrandBackdrop.tsx` étendu** — nouvelle prop optionnelle
  `watermarkColorClassName` (défaut `"text-muted-foreground"`, comportement
  **strictement inchangé** partout où elle n'est pas passée : `/invitation`,
  l'AppShell, et l'usage par défaut sur le fond de page des 3 écrans
  restylés eux-mêmes). Seul le panneau droit (fond bleu) la passe à
  `"text-white"` — le filigrane gris pensé pour un fond clair aurait été
  quasi invisible sur un fond déjà bleu.
- **Logo** : les 3 écrans affichent désormais `logo-sim-couleur.svg` (le
  vrai logotype couleur) sur le panneau blanc, en remplacement du bandeau
  bleu + `logo-sim-blanc.svg` (blanc) de l'ancien habillage — conforme à la
  consigne explicite "le vrai logotype couleur, pas une version custom".
  `logo-sim-blanc.svg` reste utilisé ailleurs dans le portail (en-tête du
  Socle Portail, sur fond bleu) — aucun changement à cet usage.
- **Composants de formulaire réutilisés tels quels** — `Input`/`Button`
  (design system existant), aucun nouveau composant de champ créé ; seule
  la mise en page environnante (carte, logo, panneau illustré) a changé.
  Le contenu de chaque page (`page.tsx`) — titres, bannières d'erreur/
  succès, champs, `LoginSubmitButton`/`ForgotPasswordForm`/
  `ResetPasswordForm` — a été déplacé tel quel à l'intérieur de
  `<AuthShell>`, jamais réécrit : `login/actions.ts`
  (n'existe pas, la Server Action `authenticate` reste inline dans
  `page.tsx`), `forgot-password/actions.ts`, `reset-password/[token]/actions.ts`,
  `ForgotPasswordForm.tsx`, `ResetPasswordForm.tsx`, `LoginSubmitButton.tsx`
  n'ont subi AUCUNE modification.
- **Bordure de page bleue épaisse retirée** (`border-[3px] border-primary`
  de l'ancien conteneur plein écran) — remplacée par l'élévation de la
  carte elle-même (`shadow-elevated-lg`, déjà existante) sur un fond de
  page blanc/neutre : plus proche de la maquette de référence (fond clair,
  carte qui se détache par l'ombre plutôt que par un cadre), le panneau
  droit en dégradé bleu portant désormais l'essentiel de l'identité de
  couleur de l'écran.

**Vérifications, parcours réel (Playwright headless, comptes de test réels,
installé temporairement `--no-save` puis désinstallé après usage — même
convention que les vérifications précédentes de ce projet)** :
- Connexion avec identifiants invalides → bannière d'erreur affichée,
  bien intégrée visuellement dans le panneau gauche (capture d'écran
  vérifiée) ; connexion avec identifiants valides → redirection réelle
  hors de `/login` (vers `/`), confirmée par l'URL finale.
- Parcours complet mot de passe oublié → réinitialisation : demande
  envoyée (mode simulation, aucun SMTP configuré dans `.env`, comportement
  inchangé) → jeton retrouvé directement en base (équivalent du lien reçu
  par email en production) → `/reset-password/[token]` accepte un nouveau
  mot de passe conforme à la politique de complexité déjà existante
  (inchangée) → redirection vers `/login?reset=success` avec bannière de
  succès → connexion réussie avec le nouveau mot de passe. Compte de test
  ensuite restauré à son mot de passe d'origine (écriture directe du hash
  bcrypt, la politique de complexité du formulaire de réinitialisation
  étant plus stricte que l'ancien mot de passe de test en clair — sans
  rapport avec cette tâche, un début de constat déjà présent avant elle).
- **Mobile (390px)** : panneau illustré confirmé absent du DOM visible
  (`.brand-gradient-bg` non visible), largeur du document égale à la
  largeur du viewport sur les 2 écrans testés (aucun scroll horizontal),
  formulaire pleinement lisible.
- **Aucune occurrence** de "sign up"/"s'inscrire"/"inscription"/"créer un
  compte" sur les pages rendues (recherche de texte exhaustive).
- `tsc --noEmit`, `eslint` et un vrai `next build` (65 routes) passent
  sans erreur.

### Animation d'entrée de l'écran de connexion

> **⚠️ REMPLACÉ le 2026-09-25 — ne plus appliquer cette section.** L'animation d'entrée de `/login` (fond bleu plein écran puis
> carte révélée) a été **retirée à la demande du produit** : `AuthShell.tsx` et `login/page.tsx` sont revenus à l'état du commit
> `2b21fd1` (carte scindée statique sur fond de page blanc `bg-app-bg` avec le filigrane discret `BrandBackdrop`, visible
> immédiatement ; plus de props `animatedIntro`/`skipIntro`). Section conservée pour l'historique uniquement.

Suite directe de la tâche ci-dessus, réservée à `/login` UNIQUEMENT (jamais
`forgot-password`/`reset-password`, hors périmètre, rendu strictement
inchangé pour ces deux écrans) — inspirée d'une maquette de référence
("QRApp", une autre application SIM Assurances, modèle d'interaction
uniquement, aucun contenu copié). Seuls `AuthShell.tsx` et `login/page.tsx`
touchés ; aucune Server Action, validation ou logique métier modifiée.

**Comportement** : au chargement, le panneau bleu de marque occupe toute
la largeur de l'écran (logo blanc, accroche, bouton "Se connecter"
centrés) ; au clic (ou activation clavier), il se rétracte sur la GAUCHE
(~57%) pendant que le formulaire de connexion glisse depuis la droite
(~43%) — un MIROIR délibéré du placement form-gauche/bleu-droite des 2
autres écrans, imposé par le sens de la maquette de référence, spécifique
à `/login`.

**`AuthShell.tsx` reçoit deux nouvelles props** :
- `animatedIntro` (défaut `false`) — seul `/login` la passe à `true`.
  Quand `false`, la branche de rendu est **strictement identique** à
  l'implémentation d'avant cette tâche (copié-collé intact) : zéro
  régression possible sur `forgot-password`/`reset-password`.
- `skipIntro` (défaut `false`) — calculé par `login/page.tsx` à partir de
  ses propres `searchParams` (`Boolean(error || activated || reset)`).
  Nécessaire car `revealed` (l'état React qui pilote l'animation) doit
  **rester stable pendant toute interaction normale du formulaire**
  (échec de connexion, déconnexion pour inactivité, compte activé, mot de
  passe réinitialisé — tous ces cas rechargent `/login` avec un paramètre
  d'URL déjà présent après le `redirect()` du Server Action) : `revealed`
  démarre directement à `true` dans ces cas, jamais de rejeu de
  l'animation. Un simple F5 sur `/login` **sans paramètre**, lui, repart
  bien de l'état plein écran (comportement explicitement demandé) —
  `skipIntro` ne s'applique que si l'URL porte déjà la preuve d'une
  interaction précédente.

**Architecture "grille fixe + calque de recouvrement"** — PAS une grille
dont les colonnes changeraient de largeur (`0%` → `43%`), premier essai
tenté puis abandonné : faire passer la largeur RÉELLE de la colonne
formulaire à `0%` (même avec `min-w-0`) force son contenu à se reformater
sur une largeur quasi nulle, ce qui gonflait sa hauteur naturelle et
provoquait exactement le saut de mise en page à éviter (mesuré en
pratique : 638px avant clic contre 444px après, sur le même écran).
Solution retenue :
- La grille RÉELLE (`sm:grid-cols-[57%_43%]`) ne change **jamais** de
  proportions — sa hauteur est donc constante dès le premier rendu, sans
  deviner de valeur `min-h-[...]` arbitraire.
- Un calque `absolute` (le "panneau bleu" perçu par l'utilisateur) couvre
  toute la carte (`w-full`) au chargement, se rétracte à `sm:w-[57%]` au
  clic (`inset-y-0` fige sa hauteur sur celle, déjà stable, de la carte —
  son propre contenu ne peut donc jamais influencer la hauteur de qui que
  ce soit).
- **Piège trouvé et corrigé en cours de route** : une fois rétracté à
  `57%`, ce calque coïncide EXACTEMENT avec la colonne bleue réelle en
  dessous — un premier essai ne faisait fondre que le CONTENU du calque
  (son titre/accroche/bouton), jamais le calque lui-même, dont le fond
  opaque (`brand-gradient-bg`) continuait donc à recouvrir la colonne
  réelle POUR TOUJOURS derrière lui (constaté en pratique : panneau bleu
  resté vide, sans titre ni accroche, après un clic ou un rechargement
  avec `?error=1`). Corrigé en faisant aussi disparaître le calque
  lui-même en opacité, mais SEULEMENT sur les 200 dernières ms des 500ms
  de rétrécissement (`transition-[width_500ms_ease-out,opacity_200ms_ease-out_300ms]`,
  syntaxe de transition arbitraire Tailwind à propriétés multiples) —
  jamais en même temps que le rétrécissement (un fondu concurrent aurait
  rendu le calque semi-transparent PENDANT qu'il recouvre encore la zone
  du formulaire en train d'apparaître) : le délai est choisi pour que la
  colonne bleue réelle en dessous ait déjà fini d'apparaître (son propre
  fondu se termine à 450ms) avant que le calque ne s'efface à son tour à
  500ms — aucune discontinuité visible, le texte semble simplement
  apparaître une fois le calque retiré.
- `border`/`shadow-elevated-lg` restent volontairement présents dans les
  deux états (jamais togglés) : `box-shadow: none`/`border-width: 0` ne
  s'animent pas proprement vers une vraie valeur (saut instantané, même
  limitation CSS que `height: auto`) — les garder actifs en permanence les
  rend simplement invisibles quand la carte touche les bords du viewport
  (état plein écran), puis ils "apparaissent" naturellement dès qu'elle
  s'en détache en rétrécissant.

**Accessibilité clavier — piège trouvé et corrigé** : le point d'entrée
est un vrai `<button>` (focusable/activable au clavier nativement, jamais
un `<div onClick>`). Un premier test clavier réel a révélé un bug distinct :
même recouverts par le calque opaque, les champs de LA COLONNE FORMULAIRE
RÉELLE (email, mot de passe, case à cocher, lien, bouton — tous
techniquement "visibles" au sens CSS, seulement peints par-dessus) restent
dans l'ordre de tabulation naturel du navigateur — un utilisateur clavier
tombait donc d'abord sur ces champs invisibles avant d'atteindre le bouton
"Se connecter", et valider Entrée sur un champ email cargo vide
déclenchait la bulle de validation HTML5 native du navigateur SANS AUCUN
CHAMP VISIBLE À L'ÉCRAN. Corrigé avec l'attribut natif `inert` (React 19) :
- La colonne formulaire réelle reçoit `inert={isDesktop && !revealed}` —
  `isDesktop` détecté côté client via `matchMedia("(min-width: 640px)")`
  (défaut `false`, sûr pour le rendu serveur/l'hydratation) : sur mobile,
  où `revealed` ne peut de toute façon jamais être activé par un clic
  (calque et bouton masqués, voir plus bas), ce formulaire doit rester
  TOUJOURS pleinement interactif — sans cette garde `isDesktop`, un
  `inert` inconditionnel aurait rendu le formulaire mobile durablement
  inutilisable.
- Le calque plein écran reçoit `inert={revealed}` (sans besoin de la même
  garde `isDesktop` : sur mobile il est déjà `hidden`, donc déjà hors
  d'atteinte). `inert` retire à la fois la focusabilité ET l'exposition
  aux technologies d'assistance en une seule fois — le `tabIndex={-1}`/
  `aria-hidden` posés séparément dans un premier essai sont devenus
  redondants et ont été retirés.

**Mobile — solution retenue et justification** : le panneau bleu (calque
ET colonne réelle) reste `hidden sm:flex` en permanence, exactement comme
le panneau illustré des 2 autres écrans — **jamais d'interstitiel plein
écran sur mobile**, le formulaire est immédiatement visible dès le
chargement. Justification : l'animation est une transformation
essentiellement HORIZONTALE (un panneau qui se rétracte latéralement pour
en révéler un autre) — sur un écran portrait déjà trop étroit pour afficher
les deux panneaux côte à côte (décision déjà prise et vérifiée dans la
tâche précédente), rejouer cette même mécanique n'aurait guère de sens
et ajouterait une étape de friction pure (un écran d'accueil à écarter)
pour un utilisateur mobile venu se connecter rapidement — la cohérence
avec le comportement mobile déjà établi et vérifié des 2 autres écrans
(jamais remis en cause) l'emporte sur une fidélité littérale à la maquette
desktop.

**Vérifications, parcours réel (Playwright headless, comptes de test
réels, installé temporairement `--no-save` puis désinstallé après usage)** :
- Chargement initial : panneau bleu plein écran (1440px de large, pleine
  largeur du viewport), logo, titre et accroche lisibles, bouton "Se
  connecter" visible et centré.
- Clic sur le bouton → transition déclenchée → carte recentrée (896px,
  `max-w-4xl`), panneau bleu à gauche (~57%) AVEC son titre/accroche
  visibles, formulaire à droite (~43%) pleinement fonctionnel — **écart de
  hauteur entre les deux états mesuré à 0px** (bounding box identique
  avant/après, confirmant l'absence de saut de mise en page).
- Connexion avec identifiants invalides (formulaire déjà révélé) →
  bannière d'erreur affichée, **formulaire toujours révélé, aucun
  réaffichage du panneau plein écran ni du bouton** (pas de
  re-déclenchement de l'animation) ; connexion avec identifiants valides →
  redirection réelle vers `/`.
- **F5 sur une session fraîche, sans paramètre d'URL** → reste bien à
  l'état plein écran (bouton "Se connecter" toujours visible) — pas de
  mémorisation d'état intempestive.
- **Activation clavier** : `Tab` atteint directement le bouton "Se
  connecter" en 1 seul saut (confirmé APRÈS le correctif `inert` —
  atteignait à tort des champs invisibles du formulaire recouvert avant
  correction), `Entrée` déclenche la révélation exactement comme un clic,
  sans bulle de validation HTML5 parasite.
- **Mobile (390px)** : formulaire directement visible dès le chargement,
  bouton "Se connecter" du panneau bleu absent (`isVisible: false`),
  largeur du document égale à celle du viewport (aucun scroll horizontal).
- `forgot-password` rechargé et confirmé visuellement identique à avant
  cette tâche (carte scindée statique, jamais de panneau plein écran).
- Aucune erreur JavaScript capturée dans la console sur l'ensemble du
  parcours.
- `tsc --noEmit`, `eslint` et un vrai `next build` (65 routes) passent
  sans erreur.

### Nouvelle disposition de l'état "formulaire révélé" + filigrane plus marqué

> **⚠️ REMPLACÉ le 2026-09-25 — ne plus appliquer cette section.** L'animation d'entrée de `/login` (fond bleu plein écran puis
> carte révélée) a été **retirée à la demande du produit** : `AuthShell.tsx` et `login/page.tsx` sont revenus à l'état du commit
> `2b21fd1` (carte scindée statique sur fond de page blanc `bg-app-bg` avec le filigrane discret `BrandBackdrop`, visible
> immédiatement ; plus de props `animatedIntro`/`skipIntro`). Section conservée pour l'historique uniquement.

Suite directe de la tâche ci-dessus, toujours limitée à `AuthShell.tsx`
(branche `animatedIntro`) et purement visuelle — aucune Server Action, ni
validation, ni comportement touché. Remplace le split "panneau bleu ~57% /
formulaire ~43%" par une disposition à calques : **le fond bleu de marque
occupe TOUJOURS toute la page, sans jamais rétrécir**, et le formulaire de
connexion apparaît comme une **carte blanche flottante, centrée**,
par-dessus ce fond permanent.

**Filigrane plus marqué, scopé au hero de connexion uniquement** —
`BrandBackdrop.tsx` n'a **pas été modifié** : son prop déjà existant
`watermarkOpacityClassName` suffisait très exactement à ce que la tâche
suggérait ("passe par une prop dédiée plutôt que de changer le composant
globalement"). Seule la VALEUR passée depuis l'unique appel du fond bleu
de `/login` change, de `opacity-[0.16]` à `opacity-[0.32]` — le double.
Tous les autres usages du composant restent strictement à leur valeur
d'origine : `0.05`/`0.09` (fond de page clair, `/login` et les 2 autres
écrans), `0.16` (panneau bleu de `/forgot-password`/`/reset-password`,
INCHANGÉ — la tâche vise explicitement "le hero de connexion", pas les 2
autres écrans), `0.035`/`0.05` (AppShell, sur fond clair). Le hero
FeedbackApp et les cartes "Vos accès" du dashboard n'utilisent de toute
façon pas ce composant (filigrane construit à la main à partir de
`brandIcon.ts` directement dans ces fichiers) — aucun risque de les
affecter par ricochet. Contraste vérifié par capture d'écran réelle : le
triangle est désormais un vrai élément graphique visible du fond, tout en
laissant le titre/l'accroche/le logo blanc parfaitement lisibles par-dessus
(le filigrane reste cantonné au coin bas-droit, `watermarkPosition="corner-br"`,
inchangé, jamais superposé directement au bloc de texte central).

**Architecture — 3 calques `absolute inset-0` empilés dans un conteneur à
taille fixe**, remplace l'ancienne "grille fixe (57%/43%) + calque de
recouvrement à largeur variable" (dont l'historique — deux pièges
rencontrés et corrigés, saut de hauteur puis panneau resté vide — reste
documenté ci-dessus pour mémoire, mais ce mécanisme n'existe plus) :
1. **Fond bleu** (`brand-gradient-bg` + `BrandBackdrop`) — toujours
   `inset-0`, ne change JAMAIS de taille ni de position, masqué sur mobile
   (`hidden sm:block`, le fond y reste blanc comme avant cette tâche).
2. **Accueil** (logo blanc, titre, accroche, bouton "Se connecter") —
   centré sur tout l'écran, s'efface en fondu (`opacity`, 200ms) une fois
   révélé, `inert` pour ne jamais rester un arrêt de tabulation fantôme.
3. **Carte** (logo couleur + `children`, le formulaire) — centrée par un
   calque englobant qui la place au milieu de l'écran, apparaît en fondu +
   très léger agrandissement (`opacity-0 scale-95` → `opacity-100
   scale-100`, 300ms, `delay-150`) une fois révélée.

Le conteneur externe garde une taille **fixe** (`min-h-full flex-1`,
hauteur du viewport) en toute circonstance — les 3 calques sont tous
`absolute inset-0` et ne contribuent donc JAMAIS à cette taille : la carte
peut apparaître/disparaître sans le moindre effet sur la mise en page
environnante. Cette architecture est structurellement IMMUNISÉE contre le
type de saut de hauteur déjà rencontré sur l'ancienne disposition (rien ne
redimensionne plus jamais un élément en fonction de son contenu) — vérifié
en pratique par mesure directe de la bounding box du fond bleu avant/après
révélation : **écart de largeur et de hauteur mesuré à 0px dans les deux
cas**, et hauteur totale de page strictement identique (900px, la hauteur
du viewport de test) avant et après.

**Logo/accroche du hero : disparaissent en fondu, ne se repositionnent PAS
en haut de l'écran** — choix retenu parmi les deux options proposées par
la tâche, justifié : un simple fondu croisé (calque 2 s'efface, calque 3
apparaît, tous deux déjà centrés au même endroit) est robuste et ne
dépend d'aucun calcul de position lié à la taille du contenu ou du
viewport, contrairement à un repositionnement du logo vers le haut de
l'écran (qui aurait exigé de faire correspondre deux tailles/positions
différentes du même élément sans jamais chevaucher la carte pendant la
transition, une complexité et un risque de régression jugés disproportionnés
pour un gain visuel marginal). Conséquence assumée : une fois la carte
affichée, l'arrière-plan bleu est entièrement épuré (juste le filigrane),
sans titre ni accroche résiduelle — cohérent avec "la carte flotte SUR le
fond bleu" demandé, et visuellement plus propre qu'un texte qui se
déplacerait.

**Comportement gardé strictement inchangé** (vérifié explicitement,
aucune régression) : `revealed`/`skipIntro`/`isDesktop` (mêmes noms, même
logique, aucune de ces trois pièces d'état n'a changé) ; `inert` sur la
carte tant que non révélée sur desktop uniquement (même garde
`isDesktop && !revealed`, même raison — un utilisateur clavier ne doit
jamais tomber sur des champs cachés) ; aucun re-déclenchement de
l'animation après une soumission de formulaire (toujours piloté par
`skipIntro`, calculé de façon identique dans `login/page.tsx` — ce fichier
n'a d'ailleurs pas eu besoin d'être modifié pour cette tâche, ses props
passées à `AuthShell` restent les mêmes) ; comportement mobile (formulaire
toujours visible d'emblée, jamais d'interstitiel) ; `forgot-password`/
`reset-password` strictement inchangés (aucune ligne de leur branche de
rendu — le cas `!animatedIntro` — n'a été touchée).

**Vérifications, parcours réel (Playwright headless, comptes de test
réels, installé temporairement `--no-save` puis désinstallé après
usage)** :
- Chargement initial : fond bleu couvrant exactement tout le viewport
  (1440×900), filigrane nettement plus visible qu'avant, logo/titre/
  accroche/bouton lisibles et centrés.
- Clic sur "Se connecter" → carte blanche centrée apparaît par-dessus le
  MÊME fond bleu, sans le moindre changement de ses dimensions (0px
  d'écart mesuré) ni de la hauteur totale de la page.
- Connexion avec identifiants invalides (carte déjà révélée) → bannière
  d'erreur affichée sur la carte, toujours centrée, pas de retour au hero ;
  connexion avec identifiants valides → redirection réelle vers `/`.
- Session fraîche sans paramètre d'URL, puis F5 → bouton "Se connecter"
  visible dans les deux cas (retour à l'état hero confirmé, pas de
  mémorisation intempestive).
- Activation clavier : `Tab` atteint le bouton en 1 saut, `Entrée` révèle
  la carte exactement comme un clic, sans bulle de validation HTML5
  parasite (comportement déjà corrigé sur l'ancienne disposition, reconfirmé
  ici).
- Mobile (390px) : carte directement visible, bouton du hero absent, pas
  de scroll horizontal, connexion valide fonctionne normalement depuis
  mobile.
- `/forgot-password` et `/reset-password` (y compris son état "lien
  invalide") rechargés et confirmés visuellement identiques à avant cette
  tâche par capture d'écran.
- Aucune erreur JavaScript capturée dans la console sur l'ensemble du
  parcours.
- `tsc --noEmit`, `eslint` et un vrai `next build` (65 routes) passent
  sans erreur.

## Monorepo backend/frontend

```
sim-portail/
├── package.json          # racine, workspaces ["backend", "frontend"]
├── .env                   # UNIQUE, partagé (Docker Compose + les deux packages)
├── backend/
│   ├── prisma/              # schema.prisma, migrations/, seed.ts, set-admin.ts
│   └── src/
│       ├── index.ts           # point d'entrée principal (réexporte tout)
│       ├── client-safe.ts     # sous-chemin "backend/client" — valeurs sûres pour un Client Component
│       ├── permissions.ts     # hasPermission / isAdmin / getAccessibleModules
│       ├── tresorerie.ts, reporting.ts, dashboardFinance.ts, ...
│       └── generated/prisma/  # généré (gitignored)
└── frontend/
    ├── next.config.ts       # outputFileTracingRoot + transpilePackages: ["backend"]
    └── src/
        ├── app/               # pages, Server Actions, routes API
        ├── components/, types/
        └── lib/
            ├── auth.ts, auth.config.ts, proxy.ts (middleware)
            ├── eventBus.ts, events.ts, notifications.ts  # SSE (reste en frontend, jamais backend)
            └── pdf/                # @react-pdf/renderer (reste en frontend, process.cwd() fragile ailleurs)
```

**Règle de sens de dépendance : toujours `frontend → backend`, jamais
l'inverse.** `backend/` ne contient que de la logique métier pure (aucun
import `next`/`react`) — tout fichier qui dépend de Next.js/NextAuth
(`auth.ts`, `auth.config.ts`, le middleware, le SSE, `pdf/`) reste en
`frontend/` même s'il vit sous un dossier `lib/`.

**`backend/src/client-safe.ts`** — un Client Component qui importe une
**valeur** (pas un type) depuis `"backend"` (le point d'entrée principal)
entraînerait tout le graphe de `index.ts`, y compris le singleton Prisma et
`pg`, dans le bundle navigateur (`Module not found: Can't resolve 'tls'`).
Tout Client Component doit importer ses valeurs (`IDLE_ACTION_STATE`,
enums Prisma, etc.) depuis **`"backend/client"`**, jamais `"backend"`. Les
imports de **types** (`import type { ... } from "backend"`) n'ont pas ce
problème (effacés à la compilation).

`.env` reste à la racine (lu nativement par Docker Compose et par
`backend/` via `dotenv` + chemin `__dirname`) ; `frontend/package.json` en
copie une version jetable vers `frontend/.env` avant chaque `dev`/`build`/
`start` (scripts `predev`/`prebuild`/`prestart`) pour que Next.js le
charge par son propre mécanisme natif — `@next/env` chargé depuis
`next.config.ts` ne se propage pas de façon fiable au runtime.

## Déploiement Docker / Dokploy

Guide complet : [DEPLOIEMENT.md](DEPLOIEMENT.md). Image construite
(GHCR), déployée sur Dokploy via `docker-compose.raw.yml` (mode « Raw »,
pas de build côté Dokploy).

> **⚠️ Avertissement — état de la production**
> - **La réinitialisation globale a été exécutée EN PRODUCTION** le 26/09/2026 à 18:08:33 par Aristide Nikiema, connecté avec le compte
>   de test `dg@simassurances.test` (« DG Test »), sur décision conjointe d'Aristide Nikiema et de Thierry Kouamé
>   (binôme), en préparation de la mise en production. Empreinte de la sauvegarde :
>   `475462467e966f0644064dbd98557736b064509343f388fa316d72272df0f0f6`. Elle est **désactivée définitivement**
>   (ligne `ReinitialisationSysteme`, jamais purgée ; la supprimer, même en SQL direct, la réactiverait).
> - **Les comptes de test du seed doivent être neutralisés en production avant le déploiement du module
>   Encaissements** : le rôle DG reçoit `enc.mettre_en_service`, et `dg@simassurances.test` a un mot de passe de test
>   connu.
>   - **Neutraliser = DÉSACTIVER** le compte dans `/admin/users` (connexion refusée, sessions en cours coupées
>     immédiatement, historique intact, réversible) — **jamais supprimer** : la suppression est refusée pour tout
>     compte ayant une trace d'activité, et sinon peut effacer silencieusement des auteurs (relations en `SET NULL`).
>   - **Ne jamais attribuer le rôle DG à un compte de test** : la permission appartient au rôle, pas au compte.
> - **Ne jamais relancer le seed en production.** `seed.ts` vide les tables une par une (`deleteMany`), **hors
>   transaction** : il échouerait au plus tard sur `user.deleteMany()` (clé étrangère `RESTRICT` depuis
>   `ReinitialisationSysteme`, `RetourExterne`, `JournalBanque`…) **après** avoir déjà effacé une partie des vraies
>   données (historique, notifications, feedbacks, demandes, pointages…). Le marqueur `/app/uploads/.seeded` du
>   service `init` ne protège que le démarrage automatique, pas un lancement manuel.

- **Image de base : `node:22-bookworm-slim`** (`ARG NODE_IMAGE` du `Dockerfile`) : `firebase-admin` 14.4 et d'autres paquets exigent Node 22 (Node 20 donnait des avertissements `EBADENGINE` au `npm ci`). Les deux `npm ci` utilisent un cache BuildKit (`--mount=type=cache,target=/root/.npm`) et `--fetch-retries=5` (un build repris après une coupure réseau ne retélécharge pas tout). Image vérifiée : `docker build` complet sans `EBADENGINE`, `prisma migrate deploy` dans l'image, démarrage avec une base PostgreSQL 16 jetable (`/login` 200, connexion, page lisant la base, planificateur sans erreur) ; **l'image fixe `NPM_CONFIG_UPDATE_NOTIFIER=false`, `CHECKPOINT_DISABLE=1` et `PRISMA_HIDE_UPDATE_MESSAGE=1`** (étape `runner`) : sans eux, `prisma migrate deploy` restait bloqué au démarrage sur un réseau sortant instable ; `docker-entrypoint.sh` et le service `init` appellent le binaire local `../node_modules/.bin/prisma`, jamais `npx prisma` (le service `init` ajoute `/app/node_modules/.bin` au `PATH`, que `npx` fournissait au seed pour trouver `tsx` ; seed lancé une seule fois grâce au marqueur `/app/uploads/.seeded`, vérifié sur deux passages). Aucun autre fichier du dépôt ne fige la version de Node (ni `.nvmrc`, ni `engines`, ni compose, ni CI).
- **Scripts de `backend/prisma/*.ts` dans le conteneur (lot N+O)** : l'image copie désormais `backend/src` EN ENTIER (avant : seulement `backend/src/generated/prisma`) ;
  sans cela, tout script qui importe `../src/...` (reprises des lots B à L bis, `reinitialiser-production`, `rattrapage-production`, `verifier-mise-en-production`)
  échouait avec « Cannot find module ». Lancement : `cd /app/backend && npx tsx prisma/<script>.ts`. Procédure complète : [docs/mise-en-production.md](docs/mise-en-production.md).
- **Migrations automatiques (`prisma migrate deploy`) à chaque démarrage,
  seed JAMAIS automatisé** — le seed fait des `deleteMany`, protégé par un
  marqueur `.seeded` sur le volume `uploads` en production ; un service
  `init` one-shot l'exécute une seule fois, avant que le service `app`
  ne démarre. `set-admin.ts` n'y est plus appelé (il réécrivait le mot de
  passe admin) : lancement manuel à la première installation.
- **`docker-compose.raw.yml` est un modèle sans secret** : valeurs sensibles
  en variables de l'onglet Environment de Dokploy (liste en tête du
  fichier ; `AUTH_SECRET`, `POSTGRES_PASSWORD`, `ALLOWED_OFFICE_IPS`
  obligatoires via `${…:?}`). L'historique Git garde les anciennes valeurs :
  seule leur rotation protège.
- **Clés `NEXT_PUBLIC_FIREBASE_*`** : figées au build par Next.js, donc
  passées en `--build-arg` (Dockerfile, vides par défaut = push inactif) ;
  les mettre dans le compose n'a aucun effet. `FIREBASE_SERVICE_ACCOUNT_JSON`
  (secret serveur) reste une variable du compose.
- **Horodatage des migrations** : toute nouvelle migration doit avoir un horodatage **strictement supérieur à la
  dernière migration existante** (`ls backend/prisma/migrations | tail -3`) — certaines migrations Trésorerie sont
  datées en avance (2026-10-09). Vérifier avant chaque création : au commit 6-0, un nom au 2026-10-08 collait avec une
  migration existante et se serait placé avant des migrations déjà appliquées.
- Service de base de données nommé **`portailrh-db`** — jamais `db`
  (réseau `dokploy-network` partagé entre tous les projets du serveur,
  ambiguïté DNS sinon).
- **Structure `standalone/` copiée telle quelle** dans l'image (jamais
  aplatie) — `CMD ["node", "frontend/server.js"]`. Aplatir casse les liens
  symboliques relatifs de Turbopack vers `@prisma/client`/`pg`/
  `@react-pdf/renderer` (HTTP 500 sur toute route touchant Prisma).
  Conséquence : `process.cwd()` au runtime vaut `/app/frontend`, pas
  `/app` — les chemins basés dessus (polices PDF, `uploads/`) en tiennent
  compte.
- Volume `uploads` monté sur `/app/uploads`, lié par un lien symbolique
  depuis `/app/frontend/uploads` pour la persistance des pièces jointes.
- **Limite connue, non corrigée** : les photos de profil
  (`api/upload-photo`) s'écrivent dans `public/uploads/profiles`, hors
  volume — perdues à chaque redéploiement.
- Aucun dossier généré (Prisma ou autre) ne doit jamais être commité —
  `.gitignore` racine porte un motif générique `**/generated/prisma/`.

## Aide-mémoire — permissions actuelles

**Trésorerie** (`treso.*`) : `creer_demande`, `declarer_retour`,
`categoriser_demande`, `valider_demande`, `effectuer_reglement`,
`receptionner_retour`, `cloturer_demande`, `saisir_depense_directe`,
`alimenter_caisse`, `corriger_solde_ouverture`, `voir_dashboard_finance`,
`voir_reporting`, `approuver_validation_complete`, `gerer_categories`.
`alimenter_caisse`/`corriger_solde_ouverture` isolées depuis "Séparation
Responsable Finance / Assistant Finance" (voir plus bas) — avant cette
tâche, `alimenterCaisseAction`/`definirSoldeOuvertureAction`/
`corrigerSoldeOuvertureAction` partageaient toutes les trois la garde de
`effectuer_reglement`, jamais des permissions dédiées.

**Permissions explicites qui remplacent la règle « Resp » (2026-10-06, migration
`20261006100000_tresorerie_permissions_explicites`)** — « Resp » désignait un rôle qui a `treso.valider_demande`
ET n'a PAS `treso.approuver_validation_complete` : une déduction fragile (un rôle qui reçoit aussi la permission du DG
perdait en silence toutes ces actions, cause du blocage de la démo). **Aucune garde ne déduit plus un acteur d'une
combinaison de permissions** : chaque action a sa permission.

| Permission | Action |
|---|---|
| `treso.decider_finance` | Valider ou rejeter les lignes d'une demande (`validerLignesAction`) |
| `treso.soumettre_dg` | Resoumettre au DG après un rejet de la validation complète |
| `treso.annuler_reglement` | Annuler un règlement confirmé |
| `treso.ajuster_retour` | Ajuster le total déclaré d'un retour de caisse |
| `treso.valider_remboursement` | Valider ou rejeter un remboursement de retour |
| `treso.valider_retour_exceptionnel` | Valider ou rejeter un retour exceptionnel post-clôture |
| `treso.creer_retour_externe` | Retour externe (écran, action, téléchargement de ses pièces) |
| `treso.modifier_budget_categorie` | Budget d'une catégorie (en plus de l'Admin) |
| `treso.deleguer_acces` | Déléguer des accès (lue sur les permissions du RÔLE, jamais celles reçues par délégation) |
| `treso.modifier_description` | Description d'une demande et libellé de ses lignes |
| `treso.decider_dg` | Décider à l'étape DG du circuit (migration `20261006120000`, rôles portant `systeme.reinitialiser` : le DG seul) |
| `treso.valider_budget` | Valider ou refuser un paramétrage de budget (lot J, migration `20261023090000`, rôles portant `treso.decider_dg` : le DG seul) |
| `treso.reorienter_demande` | Réorienter l'étape Service d'une demande vers un autre responsable (lot K, migration `20261026090000`, rôles portant `treso.decider_finance` : la Finance ; le demandeur réoriente la sienne sans permission) |

**Jamais délégables** (circuit, 2026-10-06) : `treso.decider_finance`, `treso.soumettre_dg`, `treso.decider_dg`,
`treso.approuver_validation_complete` et, depuis le module Congés, `conges.valider_rh` — voir « Circuit de validation des demandes — moteur ».

La migration accorde les 9 premières **aux rôles qui remplissaient la règle « Resp » au moment de la migration**
(calculé en SQL, jamais un nom de rôle), et `modifier_description` à « Resp OU `treso.effectuer_reglement` » (garde
d'avant). Vérifié sans perte ni gain de droit : équivalence exacte rôle par rôle sur une base « existante » (ancien
seed + rôles dérivés comme la base de dev : Admin avec la permission du DG, Finance avec la permission du DG, rôle
combiné Finance/RH), migration rejouée sans effet, base neuve avec le nouveau seed, et 13 contrôles Playwright à
l'écran. **Conséquence assumée** : un rôle qui portait déjà `approuver_validation_complete` en plus (cas de la démo)
ne reçoit rien — comme avant, il reste bloqué ; il faut lui cocher les permissions voulues dans `/admin/roles`.
Une délégation de `treso.valider_demande` ou `treso.effectuer_reglement` ne donne plus ces actions (aucune n'existait
en dev au moment du changement ; à vérifier en production avant déploiement).

**Rattrapage des permissions du seed sans migration (2026-10-06, `20261006090000_permissions_base_rattrapage`,
placée AVANT la précédente)** : une base de production n'est seedée qu'une fois ; trois permissions ajoutées au seed
après le premier déploiement (2026-08-29) n'étaient créées par aucune migration — `treso.saisir_depense_directe`
(30/08), `treso.approuver_validation_complete` (01/09), `treso.gerer_categories` (11/09). La migration garantit les 14
permissions de base `treso.*` et donne chaque permission QU'ELLE CRÉE aux rôles de sa permission « sœur » :
`gerer_categories` et `saisir_depense_directe` ← `treso.categoriser_demande`, `approuver_validation_complete` ←
`systeme.reinitialiser` (DG seul). Elle doit passer avant `20261006100000`, qui repère Finance par « valider_demande
sans approuver_validation_complete » : sans elle, un DG privé de `approuver_validation_complete` recevrait les 10
permissions de décision Finance. Toutes les autres permissions (`enc.*`, `feedback.moderer`, `systeme.reinitialiser`,
etc.) ont déjà leur migration. **Toute nouvelle permission ajoutée au seed doit avoir sa migration.**

**Corrections associées (2026-10-06)** :
- **Justificatifs du solde d'ouverture et des alimentations de caisse** (`GET /api/treso/pieces-jointes/[id]`, pièces
  rattachées à `JournalCaisse`) : téléchargeables par les mêmes permissions que la garde de
  `/treso/finance/solde-ouverture`, la page qui affiche ces historiques (Admin, `corriger_solde_ouverture`,
  `alimenter_caisse`, `effectuer_reglement`, `receptionner_retour`). Avant : Admin ou `effectuer_reglement`
  seulement — Finance, qui dépose ces justificatifs, ne pouvait pas les télécharger. DG et Collaborateur : 403.
- **Lien « Corriger » / « en définir un maintenant »** du tableau de bord Finance : gardé par
  `corriger_solde_ouverture` (ou Admin), la permission des actions vers lesquelles il mène. Avant :
  `effectuer_reglement`, que seul l'Assistant a, et l'Assistant n'a pas accès à ce tableau de bord — personne ne
  voyait le lien.
- **Libellés** : « Responsable Finance » n'est pas un rôle. Les textes visibles disent désormais « Finance » (le rôle
  réel) ; « Assistant Finance » est un rôle réel et reste. Les textes d'historique déjà enregistrés en base ne sont
  pas réécrits.

**Pointage RH** (`pointage.*`) : `pointer`, `consulter_historique`,
`consulter_tous`, `pointage_exceptionnel`, `corriger_pointage`,
`gerer_horaires`, `voir_dashboard_rh`, `voir_reporting`, `reinitialiser` (purge du Pointage seul, § 19 : Admin, jamais déléguée).
`corriger_pointage` est aussi la **permission de repli RH** du circuit de justification (Pointage V2) : ses détenteurs
(autres que le collaborateur) décident quand le collaborateur est responsable de son service, est DG, ou que son service
n'a pas de responsable actif ; s'il n'existe aucun autre compte RH actif, le DG (`treso.decider_dg`) décide (section 14).
Le responsable de service décide sans permission (`Service.responsableId`). Routes : `/pointage/justifier/[pointageId]`,
`/pointage/justifications`, `/api/cron/relances-justification` ; modèle `JustificationPointage`.

**Congés** (`conges.*`) : `soumettre`, `valider_rh`, `annuler`, `consulter_tous` (attribution par permission sœur ; `valider_rh` non délégable) — voir « Module Congés ».

**Champs de rôle transverses** (jamais un nom de rôle en dur) :
`Role.estAdmin` (accès `/admin`, figé à la création),
`Role.peutEtreBeneficiaireDelegation` (éligibilité comme bénéficiaire
d'une délégation, librement modifiable — deux cas explicites l'ont à
`true` par défaut : « Collaborateur » et « Assistant Finance », voir
"Délégation individuelle de permissions").

`treso/finance/layout.tsx` (espace Finance partagé) accepte l'union de
toutes les permissions `treso.*` opérationnelles ci-dessus (sauf
`creer_demande`/`declarer_retour`, réservées au Collaborateur) : toute
nouvelle permission Trésorerie qui doit donner accès à cet espace doit être
ajoutée à cette garde OR — `alimenter_caisse`/`corriger_solde_ouverture` y
ont été ajoutées dès leur création (Tâche "Séparation Responsable Finance
/ Assistant Finance"), même si `effectuer_reglement`/`receptionner_retour`
suffisent déjà en pratique à admettre le seul rôle qui les possède
aujourd'hui (Assistant Finance) — appliqué par principe, pas par nécessité
immédiate.

**Bug corrigé (Tâche "Séparer 'valider' de 'régler/décaisser'")** :
`treso.effectuer_reglement` manquait de cette garde OR depuis l'origine —
invisible tant que seul le rôle Finance (qui porte aussi
`categoriser_demande`/`valider_demande`/etc.) y accédait, mais bloquant
`Vous n'avez pas accès à l'espace Finance des demandes` pour tout compte
délégataire ne détenant QUE `effectuer_reglement` (le scénario même que la
délégation individuelle est censée permettre — voir "Délégation
individuelle de permissions"). Découvert par vérification pratique d'une
délégation "règlement seul", corrigé en ajoutant la permission à la garde.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
