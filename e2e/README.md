# Tests de bout en bout (Playwright)

Scripts lancés **à la main**, uniquement contre une base PostgreSQL **jetable** (jamais la base de dev). Playwright
n'est pas une dépendance du projet : l'installer sans l'enregistrer, puis le retirer.

```bash
npm i --no-save playwright          # à la racine (Chromium déjà en cache ou téléchargé)
bash e2e/base-jetable.sh             # conteneur postgres:16, migrations, seed, `next start` sur le port 3100
node e2e/pointage-lot3bis.mjs        # pointage : jour non ouvré, départ avant 30 min, double départ
node e2e/pointage-decision-dg.mjs    # justifications : retardataire seul RH, décision du DG
node e2e/soumission-dg-article.mjs   # Trésorerie : bouton « Soumettre au DG » par article, phrases de refus
node e2e/articles-beneficiaire-pieces.mjs  # Trésorerie : bénéficiaire et pièces par article, « Appliquer à tous », correction
node e2e/articles-decision-finance.mjs     # Trésorerie (lot B) : décision par article, statut « En cours », files, frise, reprise
node e2e/reglement-par-article.mjs     # Trésorerie (lot D) : règlement par article, parcours, garde 8 par article, reprise, PDF (pdftotext requis)
node e2e/regularisation-par-article.mjs # Trésorerie (lot E) : retour de caisse et régularisation par article, retour exceptionnel par article
node e2e/lot-g.mjs                  # Trésorerie (lot G) : date de livraison par article, règlements Caisse + Banque, retour d'un fonds bancaire, reçus détaillés, récapitulatif, reporting des retours (pdftotext et unzip requis)
node e2e/lot-g-bis.mjs              # Trésorerie (lot G bis) : retour d'un fonds bancaire = retour externe rattaché à la demande et à l'article (Finance), compte comme retour reçu (pdftotext et unzip requis)
node e2e/lot-g-ter.mjs              # Trésorerie (lot G ter) : article réglé Caisse + Banque (471 000 + 100 000) — reste non détaillé incluant le fonds banque, sous-bloc par règlement, « Détailler » du fonds banque, solde 0 et « Régularisé », bande « Total de l'article » (lot G quater) (pdftotext requis)
node e2e/lot-h.mjs                  # Trésorerie (lot H) : libellés de dates (Demande créée le / Livraison prévue le / Géré le) sur écrans, listes, PDF, Excel ; libellés du menu par rôle (Accueil, Accueil Finance), infobulles (pdftotext et unzip requis)
node e2e/lot-c.mjs                  # Trésorerie (lot C) : décision du DG par article, notifications nommant l'article, clôture « tous les articles terminés » (message de blocage), clôture forcée (motif, garde 8, historique, notifications, reporting/export), rappel unique (unzip requis)
node e2e/lot-f.mjs                  # Trésorerie (lot F) : reporting et export en UN seul tableau (demande → articles → événements) : classeur relu avec exceljs (niveaux, filtre, volets, formats numériques, totaux par devise SUMIFS, liens des justificatifs des retours externes), page dépliable, filtres communs, cohérence avec l'écran de la demande (exceljs requis)
node e2e/lot-i.mjs                  # Trésorerie (lot I) : « Montant retourné », motif / nature du règlement obligatoire (serveur + écran, anciens « Non renseigné »), catégorisation obligatoire à partir d'une date (nulle / future / aujourd'hui), reçu PDF, parcours, reporting (pdftotext et exceljs requis)
node e2e/lot-j-ter.mjs              # Trésorerie (lots J ter et J quater : page Budgets en deux sections, « Budget de caisse » et « Budgets par catégorie », chacune avec ses actions, notifications, lot et historique) : budget global = solde de caisse réel (seuils en montant, sans montant saisi), soumission et décision des budgets en lot, restes et alertes orange / rouge / négatif sur le solde de caisse, règlements Caisse / Banque dans le prévisionnel, page Catégories fusionnée dans Budgets (exceljs requis)
node e2e/lot-j.mjs                  # Trésorerie (lot J, adapté au lot J quater : formulaire et actions de la section des catégories) : budgets paramétrés par la Finance, validés par le DG (date d'effet, seuils), restes global et catégorie à chaque validation, alertes ORANGE / ROUGE, confirmation du DG (demandée ou dans le même geste), parcours, reporting, migration des budgets existants (exceljs requis)
node e2e/lot-j-bis.mjs            # Trésorerie (lot J bis) : la confirmation du DG d'un dépassement rouge couvre le règlement de l'article (jusqu'au montant confirmé, trace, parcours, reporting, autre article et excédent refusés), mention « Dernier paramétrage refusé », catégories et objets désactivables / réactivables par la Finance (unzip requis)
node e2e/lot-k.mjs                # Trésorerie (lot K) : réorientation de l'étape Service vers un autre responsable disponible (demandeur et Finance, liste filtrée, motif, garde 8, ancien responsable bloqué, chronomètre et rappel, historique, notifications) et reprise avec motif obligatoire (Finance → Service, DG → Finance, validation → à décider ; interdits ; dépassement confirmé puis article repris) ; parcours et reporting (unzip requis)
node e2e/lot-l.mjs                # Trésorerie (lots L et L bis) : signature manuscrite sur les actions sensibles — enrôlement (souris et doigt), revalidation serveur de l'image, refus sans signature (appel direct), création à l'écran, trace (signataire, version, IP), délégation « au nom de », reçu PDF et reporting (page + Excel) ; L bis : action et signature dans la même transaction (échec simulé par déclencheur PostgreSQL), lien par identifiant (deux versions de signature à moins d'une minute), « Signature non rattachée » (unzip et pdftotext requis)
node e2e/lot-m.mjs                # Trésorerie (lot M) : motif obligatoire (10 à 300 caractères) dans les deux sens Finance ↔ DG — écran (bouton grisé) ET appel direct sans motif / trop court / trop long refusé —, motif conservé, historique, notifications, reporting Excel, anciens échanges « Non renseigné » et texte « refusée » lu « rejetée » ; seuils de caisse ; vocabulaire « Rejeter » sur les pages ; saisie souple des montants à l'écran et côté serveur (XOF, EUR) ; journal de caisse intact
node e2e/lot-n.mjs                # Réinitialisation pour la mise en production (lot N) — AUTONOME : crée sa propre base jetable `lot_n` (PostgreSQL de test, port 55497) et son propre serveur (port 3101) ; purge de toutes les tables de test table par table (demandes de congé, leur historique et leurs plages comprises ; jours fériés conservés), configuration intacte, sauvegarde vérifiée, refus (compte, phrase, sauvegarde impossible), verrou (CLI, écran, route), parcours neuf et solde d'ouverture ressaisi, levée du verrou par SQL, seconde purge par l'écran du DG (nécessite `next build`)
node e2e/lot-o.mjs                # Rattrapage des données existantes (lot O) — AUTONOME : base jetable `lot_o`, données « anciennes » (e2e/lot-o-donnees-anciennes.ts), simulation par défaut de chaque script de reprise, script chaîné (simulation, refus sans phrase, application, 2ᵉ simulation à 0, idempotence), cas ambigus jamais devinés, `--affecter` (aucun serveur nécessaire)
node e2e/lot-r.mjs                # Remise à zéro de mise en production depuis l'application (lot R, adapté au lot S) — AUTONOME : base jetable `lot_r` (PostgreSQL de test, port 55497) et serveur sur le port 3102 ; écran à 3 étapes (simulation, sauvegarde, remise à zéro), ordre vérifié par le serveur (rejeu réel des Server Actions), purge table par table, verrou définitif levé seulement par UPDATE SQL (ligne d'audit conservée), désactivation des comptes de test, redémarrage et parcours neuf (nécessite `next build`)
node e2e/lot-s.mjs                # Verrou définitif de la remise à zéro (lot S) — AUTONOME : base jetable `lot_s` et serveur sur le port 3103 ; purge, deuxième purge / simulation / sauvegarde refusées (écran, route, ligne de commande), verrou qui survit à un redémarrage, levée par UPDATE SQL seulement (nécessite `next build`)
node e2e/perf-navigation.mjs      # Performance (lots N+O) — AUTONOME : base jetable `perf` remplie (e2e/perf-donnees.ts : 4 000 demandes, 30 000 pointages…), `next start` sur le port 3102, temps de navigation des pages principales (3 passages, médiane) ; E2E_REUTILISER_BASE=1 / E2E_GARDER_BASE=1 / E2E_SEUIL_LENT_MS=1500
node e2e/feedback-prive.mjs         # FeedbackApp privé : module réservé aux comptes connectés, un avis par collègue et par jour, noms et conditions de travail pour RH/DG (charge utile Admin vérifiée), purge des traces, modération (Voir, filtres, tri), journaux ; base NEUVE, E2E_SERVER_LOG=<journal du serveur> facultatif
node e2e/renommer-utilisateur.mjs   # Admin > Utilisateurs : renommer un compte (écran, refus 1 caractère, rejeu non-Admin refusé, file du responsable, export du reporting, CHANGE_NOM, session sans reconnexion, 390 px) ; variables E2E_BASE_URL / E2E_DATABASE_URL si la base et le serveur jetables ne sont pas sur les ports par défaut (exceljs requis)
bash e2e/arreter.sh                  # arrête le serveur et le conteneur
npm uninstall --no-save playwright
```

**Lot M** : `e2e/motifs.mjs` exporte `MOTIF`, `MOTIF_COURT`, `MOTIF_LONG`, `remplirMotif(page, texte, name?)`, `remplirMotifArticle(page, ligneId, texte)` et `remplirMotifDans(bloc, texte)` : tout bouton d'envoi au DG ou de décision du DG reste grisé tant que le champ motif n'est pas rempli. Les appels directs des Server Actions passent désormais un motif de 10 caractères au moins.

**Lot L** : les actions sensibles de la Trésorerie sont signées et le serveur refuse toute action signée d'un compte sans signature enrôlée. Chaque script Trésorerie appelle donc `assurerSignatures(db)` (`e2e/signatures-auto.mjs`) juste après sa connexion à la base :
cela enrôle une signature de test pour tous les comptes et crée un déclencheur PostgreSQL qui le fait pour les comptes créés ensuite. Un script qui supprime un compte qu'il a créé doit d'abord supprimer ses lignes `ActionSignee` et `SignatureUtilisateur`.

`next build` doit avoir été lancé avant `base-jetable.sh`. Le script écrit seulement dans la base jetable
(`E2E_DATABASE_URL`, par défaut `postgresql://postgres:pw@localhost:55497/e2e`).

## Attentes (jamais « networkidle », jamais de délai fixe)

Le flux temps réel du portail garde une requête ouverte : le réseau n'est jamais au repos. `e2e/attente.mjs` est la seule façon d'attendre dans
les scripts Gestion Compta, Congés et FeedbackApp : `allerA` / `recharger` / `attendreElement` (élément précis, hydraté par React), `declencherAction`
(action serveur appliquée à l'écran) et `attendreQue` (condition précise, à l'écran ou en base). Tout nouveau script s'en sert.

Gestion Compta : `COMPTA_PG_PORT` (script de schéma) et `E2E_PG_PORT` + `E2E_DATABASE_URL` (base jetable) changent les ports quand Windows réserve 55497 / 55498.

`compta-gc4f.mjs` (GC-4f : chèques et espèces, remise reconnue sur le relevé, impayé, rejeux sans permission, 390 px) se lance sur une base neuve, serveur ordinaire ;
`compta-gc4f-caisse.ts` (même lot, en base) est l'étape 23 de `compta-gc1a-schema.sh`.

`compta-gc5g.mjs` (GC-5g : suggestions de rattachement sans référence, T13, garde des chèques C-67, rejeux réseau, choix simultanés, mesure sur 12 000 échéances, 390 px) se lance sur une base neuve, serveur ordinaire.

`compta-gc10a.mjs` (GC-10a : anomalies, doubles comptages reproduits par `compta-gc10a-donnees.ts`, droits et rejeux, traitement, export, 390 px) se lance sur une base neuve ; `DATABASE_URL=… npx tsx e2e/compta-gc10a-mesure.ts` mesure la détection à 100 000 encaissements ; `E2E_ENCAISSEMENTS=1000000 E2E_CONTRATS=500000` pour le volume à 10 ans (**prévoir au moins 15 Go libres** : ce volume a rempli un disque et arrêté Docker). `compta-gc10a-identite.ts` (étape 25 de `compta-gc1a-schema.sh`) prouve que les détections accélérées donnent le calcul direct. L'étape 26 rejoue la migration de clôture (GC-10 10b) et compte les tables verrouillées ; `compta-gc4d-import.ts` (étape 12) vérifie qu'une ligne d'un mois clôturé est enregistrée avec sa date d'origine.

`compta-gc1e.mjs` et `compta-gc6b.mjs` se lancent sur une base démarrée avec `PLANIFICATEUR_ACTIF=false`. `compta-gc1e.mjs` (rappel de taxe : aucun
créneau avant le 10) et `conges-recette.mjs` (scénario 11 : congé du jour, ou du prochain jour ouvré) passent n'importe quel jour.

**Rejouer un script à une autre date** (tests seulement, jamais dans l'application) : `date-simulee.cjs` décale l'horloge JavaScript du serveur ET du
script d'un nombre entier de jours. Exporter les deux variables, relancer la base, puis le script :

```bash
export E2E_DATE_SIMULEE=2026-12-19 NODE_OPTIONS="--require $(pwd -W)/e2e/date-simulee.cjs"
PLANIFICATEUR_ACTIF=false bash e2e/base-jetable.sh && node e2e/conges-recette.mjs && bash e2e/arreter.sh
unset E2E_DATE_SIMULEE NODE_OPTIONS
```

Limites : l'horloge de PostgreSQL (`now()`) et celle du navigateur restent réelles ; choisir une date future proche (le cookie de session d'une date
passée paraît expiré au navigateur). `compta-gc9.mjs` garde un jeu d'essai de 2026 : après 2026 son contrôle de trimestre vise le dernier trimestre de 2026.

Autres scripts qui dépendent du jour (non modifiés) : `conges-pointage.ts` ne se lance que du lundi au jeudi ; `presence-rh.mjs` avertit qu'un week-end
les compteurs de manquants sont nuls ; `reinitialisation-pointage.mjs` déclare son contrôle des absences « non applicable » si la veille est un week-end.

## Pièges Windows (Git Bash), rencontrés à la régression complète du 2026-12-04

- **`npx` introuvable depuis un script** (`spawnSync npx ENOENT`) : Node ne lance pas `npx.cmd` sans interpréteur
  (`articles-decision-finance`, `reglement-par-article`, `lot-n`, `lot-o`, `lot-r`, `lot-s`).
- **`pdftotext` de Git** (xpdf) : il sort en Latin-1 (« RE�U ») ; le lancer avec `-enc UTF-8`. Sur les reçus, `-layout` mélange en plus
  les colonnes : remplacer par `-table` (`reglement-par-article`, `lot-g-ter`, `lot-i`).
- Contournement des deux, sans toucher aux scripts : un fichier **hors du dépôt**, chargé par `NODE_OPTIONS="--require C:/chemin/windows-shim.cjs"`
  (`PDF_MODE=-table` pour les reçus) :

  ```js
  const cp = require("node:child_process"), path = require("node:path");
  const NPX = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js");
  for (const nom of ["spawn", "spawnSync", "execFileSync"]) {
    const origine = cp[nom];
    cp[nom] = (f, args = [], ...r) => f === "npx" ? origine(process.execPath, [NPX, ...args], ...r)
      : f === "pdftotext" ? origine(f, ["-enc", "UTF-8", ...args.map((a) => (a === "-layout" && process.env.PDF_MODE) || a)], ...r)
      : origine(f, args, ...r);
  }
  require("node:module").syncBuiltinESMExports();
  ```

- **Ports réservés par Windows** (Hyper-V) : `netsh interface ipv4 show excludedportrange protocol=tcp`. Si 55497 / 55498 sont pris, utiliser
  `E2E_PG_PORT` avec `E2E_DATABASE_URL` (base jetable) et `COMPTA_PG_PORT` (script de schéma). `lot-n`, `lot-o`, `lot-r`, `lot-s` (et leurs jeux de
  données) et `perf-navigation` ont 55497 écrit en dur : le remplacer dans une copie jetable.
- **Scripts qui dépendent du jour** (date simulée : voir ci-dessus, `date-simulee.cjs`) :
  - `mon-equipe.mjs` : à partir du 6 du mois seulement (il crée une absence 5 jours plus tôt et lit le mois en cours) ; sinon `E2E_DATE_SIMULEE=2026-12-15`.
  - `conges-pointage.ts` : du lundi au jeudi ; sinon `E2E_DATE_SIMULEE=2026-12-07` (un lundi).
  - `presence-rh.mjs` : un contrôle a échoué un vendredi, lancé après `pointage-lot3bis` sur la même base ; réussi sur une base neuve (cause non vérifiée).

## Fiabilisation du pointage (2026-10-14)

```bash
node e2e/session-glissante.mjs        # durées de session glissantes (1 jour / 30 jours), ancien lien ?error=inactivite
# Serveur lancé avec un SMTP volontairement faux, pour voir l'incident SMTP_ECHEC au journal technique :
SMTP_HOST=127.0.0.1 SMTP_PORT=1 SMTP_USER=x SMTP_PASS=y bash e2e/base-jetable.sh
node e2e/planificateur-journal.mjs    # planificateur intégré, verrou, journal technique, moniteur, invariant « le retard va au supérieur »
node e2e/mon-equipe.mjs               # « Mon équipe » du responsable (à lancer sur une base neuve)
# Planificateur coupé : le moniteur passe la tâche « En retard » (base neuve).
PLANIFICATEUR_ACTIF=false bash e2e/base-jetable.sh && node e2e/planificateur-retard.mjs
```

`E2E_ATTENDRE_CRENEAU=1 node e2e/planificateur-journal.mjs` attend en plus le prochain créneau de 5 minutes du planificateur.

### Clôture initiale, purge du Pointage, page « Présence du jour »

```bash
# Base neuve, planificateur actif :
node e2e/cloture-initiale.mjs          # clôture initiale (relance le serveur via e2e/redemarrer-serveur.sh)
# Base neuve, planificateur COUPÉ (sinon la tâche des absences recrée des lignes après chaque purge) :
PLANIFICATEUR_ACTIF=false bash e2e/base-jetable.sh && node e2e/reinitialisation-pointage.mjs
# Après une base peuplée par les autres scripts :
E2E_CAPTURES=./e2e-captures node e2e/presence-rh.mjs   # page « Présence du jour » de la RH (capture dans e2e-captures/, non versionné)
```

### Congés (2026-10-15) — ATTENTION : seuls `conges-couche-base.ts` et `conges-migration-admin.sh` sont à jour (module simplifié)

Les scripts Playwright de cette section et des suivantes visent l'ANCIEN module (soldes, types, observations DG, permissions
d'absence) : ils sont à remplacer par `conges-recette.mjs` (tâche T11 du plan).

```bash
PLANIFICATEUR_ACTIF=false bash e2e/base-jetable.sh && node e2e/conges-recette.mjs && bash e2e/arreter.sh   # recette Playwright complète (T11)
# Base jetable migrée et seedée, serveur lancé (production ou `next dev`) sur E2E_BASE_URL (défaut http://localhost:3100) :
E2E_DATABASE_URL=postgresql://postgres:pw@localhost:55497/e2e node e2e/conges-ecrans.mjs   # écrans Congés : circuit, soldes, annulation, repli DG, congé d'office, droits, 390 px
DATABASE_URL="postgresql://postgres:pw@localhost:45497/e2e?schema=public" npx tsx e2e/conges-couche-base.ts   # couche base (T03) : plages provisoires, circuit, R3 à R12, repli DG, concurrence
# Sans le Chromium de Playwright : E2E_CHROMIUM=/chemin/vers/chrome ; captures : E2E_CAPTURES=./e2e-captures
```

Le Chromium de Playwright peut manquer : `E2E_CHROMIUM=/chemin/vers/chrome`. Les formulaires sont remplis après `networkidle`
(remplir avant l'hydratation fait revenir les champs à leur valeur initiale) et les statuts sont attendus en base, pas par
un mot du texte de la page (« Approuvée » apparaît aussi dans « Approuvée par le responsable »).

### Congés — droits propres de la RH (2026-10-16)

```bash
# Le port 55497 peut être réservé par Windows (Hyper-V) : E2E_PG_PORT=45497 bash e2e/base-jetable.sh
E2E_DATABASE_URL=postgresql://postgres:pw@localhost:45497/e2e node e2e/conges-droits-propres.mjs   # personne n'ajuste son solde ni sa date d'embauche
E2E_DATABASE_URL=postgresql://postgres:pw@localhost:45497/e2e node e2e/conges-integration.mjs      # Lot 5 : menu, accueil, profil, Mon équipe, suppression de compte, purge refusée, 390 px
E2E_DATABASE_URL=postgresql://postgres:pw@localhost:45497/e2e node e2e/conges-responsable-sans-permission.mjs   # responsable de service sans permission : « À décider » seulement
DATABASE_URL="postgresql://postgres:pw@localhost:45497/e2e?schema=public" npx tsx e2e/purge-pointage-absences.ts   # à lancer APRÈS conges-integration.mjs
E2E_DATABASE_URL=postgresql://postgres:pw@localhost:45497/e2e node e2e/conges-observations.mjs   # C3 : observations de la RH et du DG, ajout seul, DG sans consulter_tous
E2E_DATABASE_URL=postgresql://postgres:pw@localhost:45497/e2e node e2e/conges-exceptionnelle.mjs   # C4 : permission exceptionnelle, une seule décision, choix du destinataire, replis
```

`compta-gc10c.mjs` (tableaux de bord) : base neuve requise.
`compta-gc10d.mjs` (exports) : base neuve requise.
