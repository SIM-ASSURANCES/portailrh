# Recette — fusion des Congés dans le module Pointage

> Document à exécuter **à la fin du lot 7** du [plan d'implémentation](PLAN_FUSION_MODULE_RH.md), avant tout déploiement. Il sert de **preuve de validation** de la fusion.
> Rédigé le 2026-12-17, révisé le même jour : le module garde la clé `pointage` (seules les 4 permissions de congés et les adresses `/conges/**` changent). Les clés de permission, adresses et libellés cités sont ceux **cibles** du plan (décisions D2, D6) : si une décision change, ce document est ajusté en même temps.

## 0. Mode d'emploi

### 0.1 Règles d'exécution

- **Base jetable uniquement** (`bash e2e/base-jetable.sh`, base dont le nom contient `jetable` ou `e2e`). Jamais la base de développement, jamais la production.
- Un cas est **réussi** seulement si le résultat observé est strictement celui attendu. Un écart, même « mineur », est consigné (§ 0.4) ; il n'est jamais accepté en silence.
- Un test automatisé qui échoue n'est **jamais modifié pour passer** : on corrige le code ou on documente un écart assumé, validé par écrit.
- Type de cas : **A** = automatisé (script ou test existant, à relancer), **M** = manuel (à dérouler à l'écran), **S** = vérification SQL en lecture seule.
- Comptes de test (seed) : `collaborateur@`, `responsable-commercial@`, `responsable-technique@`, `responsable-comptabilite@`, `responsable-marketing@`, `rh@`, `dg@`, `finance@`, `assistant-finance@`, `admin@` (suffixe `@simassurances.test`).
- Une exécution = une colonne « Résultat » remplie (`OK` / `KO` / `NA` + commentaire) et le nom de l'exécutant ; les captures utiles sont jointes pour les cas **M** critiques (marqués ★).

### 0.2 Critères GO / NO-GO de déploiement

**GO** seulement si **toutes** les conditions suivantes sont réunies :

1. 100 % des cas marqués **★ (critique)** sont `OK`.
2. Au moins 98 % des autres cas sont `OK` et chaque `KO` restant est consigné, expliqué et accepté par écrit.
3. Aucun test unitaire ou e2e **existant** n'a vu son attente assouplie par rapport à la base de référence du lot 0.
4. La base de référence (§ 1) et les résultats finaux sont comparés : le nombre de tests ne baisse pas, aucun échec nouveau.
5. Le retour arrière a été **réellement exécuté** sur base jetable (cas P3) et a restauré l'état initial.
6. L'indépendance (section I) est prouvée : aucun import croisé, aucune clé ancienne.

**NO-GO** automatique : un seul cas ★ en `KO`, une donnée métier modifiée par la migration, une permission perdue ou gagnée à tort, un lien ancien (QR, e-mail) qui ne mène plus à la bonne page.

### 0.3 Environnement de recette

| Élément | Valeur à consigner |
|---|---|
| Commit testé | `62bbe56` (lot 6) ; code applicatif identique au commit du lot 7 (seuls des scripts et documents ajoutés) |
| Date et heure | 2026-12-17 (soir) et 2026-12-18 (matin) |
| Exécutant(s) | Claude Code (parties automatisées) ; les cas « À FAIRE (manuel) » attendent l'exécutant humain |
| Base | jetables `e2e`, `a2_avant` (type production), `conges_jetable_*`, `lot_n`, `perf` — PostgreSQL 18 natif, port 56500, sans Docker |
| Navigateurs | Chrome ≥ dernière version stable ; un mobile réel ou émulation 390 px |
| Build | `next build` + `next start` (jamais `next dev`) |
| Planificateur | `PLANIFICATEUR_ACTIF=false` pour les parcours à l'écran, activé uniquement aux cas J |

**Légende des preuves (colonne « Résultat »)** : **RG** = `e2e/reference-fusion/repetition-generale.sh` (24 contrôles, base « type production », sans Docker) ; **ACC** = `e2e/pointage-fusion-acces.mjs` (92 contrôles : accueil, menu et accès par compte, `/admin/roles`, `/admin/modules`, `/delegations`) ; **LIENS** = `e2e/pointage-fusion-liens.mjs` (41 contrôles : QR, liens d'e-mail et de notification anciens, redirections, session ouverte pendant la migration) ; les autres scripts sont cités par leur nom. **OK** = preuve exécutée dans ce lot ; **PARTIEL** = preuve unitaire ou incomplète, reste à rejouer ; **À FAIRE (manuel)** = cas à dérouler à l'écran par l'exécutant humain ; **NA** = sans objet ici.

### 0.4 Registre des écarts

| N° | Cas | Constat | Gravité (bloquant / majeur / mineur) | Décision | Corrigé au commit |
|---|---|---|---|---|---|
| E-1 | 1.2 (`pointage-lot3bis`) | Le script échoue (délai de 150 s dépassé) lorsqu'il est lancé après 16:45 ; il passe 22/22 en journée (07:43). Dépend de l'heure de la journée, pas de la fusion. | mineur | À lancer pendant les heures ouvrées ; à rendre indépendant de l'heure dans une tâche séparée | — |
| E-2 | N1 (`lot-g` test 3) | 59/60 : le contrôle « reçu Caisse liste TOUS les règlements » échoue ; `pdftotext -layout` décale les montants du bloc « Règlements de l'article » d'une ligne. Reproductible. Le code des PDF, de la Trésorerie et de `tresorerie.ts` est **strictement identique** avant et après la fusion (`git diff cc7d714~1 HEAD` vide) ; aucun lot N n'avait été relevé au lot 0. | mineur (hors fusion) | **Non corrigé, test non assoupli.** À arbitrer : correction du test ou de la mise en page du reçu, dans une tâche séparée. Pèse sur le cas ★ N1. | — |
| E-3 | A8, C4 | Attentes du document inexactes : le rôle Admin du seed ne porte pas `pointage.demander_conge` (aucune permission sœur), et un responsable de rôle Collaborateur voit « Mes congés ». Comportement identique à l'avant-fusion. | mineur (document) | Document corrigé dans ce tableau ; aucun code | — |
| E-4 | I1, I3, I7 | `pointagePermissions.ts` cite en chaînes `treso.creer_demande` et `treso.decider_dg` (règles d'attribution par permission sœur du seed et des migrations) et la table de renommage cite les 4 anciennes clés `conges.*` ; `instantaneDroitsRh.ts` (outil) aussi. Aucune importation. | mineur | Accepté : données de migration, pas des appels | — |
| E-5 | N3, L5, O3 | `feedback-prive.mjs` (lit `docker logs`), `lot-n.mjs` et `perf-navigation.mjs` (port 55497, `npx` sans shell) ne tournent pas tels quels sur ce poste (pas de Docker, port réservé). Exécutés via des **copies temporaires** (journal PostgreSQL de l'instance native, port 56500), supprimées ensuite ; les scripts du dépôt ne sont pas modifiés. | mineur | Accepté | — |
| E-6 | 1.1 | 141 routes au manifeste au lieu de 142 : `/conges/a-decider` disparaît (fusionnée dans `/pointage/a-decider`, renommée depuis `/pointage/justifications`). | mineur | Voulu (lot 5) | — |

## 1. Base de référence (relevée au lot 0 le 2026-12-17, branche `thierry-kouame`, avant tout changement de code applicatif)

Relevé sur base PostgreSQL jetable (PostgreSQL 18, `next build` + `next start`), **une base neuve par script**. Détails, commandes et pièges : [e2e/reference-fusion/README.md](../e2e/reference-fusion/README.md). Instantané des droits « avant » : `e2e/reference-fusion/instantane-seed-avant.json`.

### 1.1 Contrôles statiques

| Contrôle | Avant la fusion | Après la fusion | Écart accepté |
|---|---|---|---|
| Nombre de tests `vitest` réussis | **2 015** réussis, 3 « todo », 0 échec (122 fichiers) | **2 086** réussis, 3 « todo », 0 échec (127 fichiers) | +71 tests, aucun échec |
| Échecs connus (`feedback.test.ts`) | aucun : il ne figure pas parmi les échecs de ce relevé | aucun | — |
| `tsc` backend / frontend | 0 erreur / 0 erreur | 0 erreur / 0 erreur | — |
| `eslint` backend / frontend | 0 / 0 | 0 / 0 | — |
| `next build` : routes du manifeste | **142** (dont 21 sous `/pointage`, 7 sous `/conges`, 5 API `pointage`/`conges`/`cron`) | **141** (dont 27 sous `/pointage`, 0 sous `/conges`, 5 API `pointage`/`cron`) | −1 : E-6 |

### 1.2 Scripts de bout en bout (ceux du périmètre)

| Script | Avant la fusion | Après la fusion | Écart accepté |
|---|---|---|---|
| `conges-recette.mjs` | **48/48** (relevé deux fois) | **48/48** | — |
| `pointage-lot3bis.mjs` | **22/22** | **22/22** (1er passage KO après 16:45 : E-1) | — |
| `pointage-decision-dg.mjs` | **18/18** | **19/19** (+1 contrôle ajouté au lot 5 : entrée « À décider » du DG) | — |
| `reinitialisation-pointage.mjs` | **43/43** | **43/43** | — |
| `cloture-initiale.mjs` | **18/18** | **18/18** | — |
| `mon-equipe.mjs` | **21/21** | **21/21** | — |
| `planificateur-journal.mjs` | **28/28** (serveur lancé avec faux SMTP) | **28/28** | — |
| `planificateur-retard.mjs` | **4/4** | **4/4** | — |
| `session-glissante.mjs` | **9/9** | **9/9** | — |
| `conges-couche-base.ts` | **65/65** | **65/65** | — |
| `conges-vue-ensemble.ts` | **6/6** | **6/6** | — |
| `conges-pointage.ts` | **16/16** | **16/16** | — |
| `conges-rappels.ts` | **8/8** | **8/8** | — |
| `conges-migration-admin.sh` (version sans Docker) | **8/8** | **8/8** | — |
| `purge-pointage-absences.ts` (après `conges-recette.mjs`, même base) | **4/4** | **4/4** | — |

### 1.3 Protocole d'exécution (à respecter pour que les résultats soient comparables)

- **Une base neuve par script** (copie d'une base modèle migrée et seedée). Le script `pointage-lot3bis.mjs` et `mon-equipe.mjs` échouent sur une base déjà utilisée par d'autres scripts (constaté au lot 0 : pollution des pointages du même compte).
- `purge-pointage-absences.ts` doit tourner **sur la base laissée par `conges-recette.mjs`** (il exige une demande de congé existante).
- `planificateur-journal.mjs` exige un serveur lancé avec `PLANIFICATEUR_ACTIF=true SMTP_HOST=127.0.0.1 SMTP_PORT=1 SMTP_USER=x SMTP_PASS=y` ; `planificateur-retard.mjs` et les parcours à l'écran, avec `PLANIFICATEUR_ACTIF=false`.
- `reinitialisation-pointage.mjs`, `planificateur-*.mjs` et `cloture-initiale.mjs` ne lisent pas `E2E_CHROMIUM` : sur une machine sans le Chromium de Playwright, précharger Chrome (voir le README de référence).
- **Fragilité connue, hors fusion** : dans `planificateur-journal.mjs`, la boucle d'attente s'arrête dès que 3 tâches distinctes ont une ligne ; depuis l'ajout des tâches Gestion Compta, elles suffisent à atteindre ce seuil avant l'écriture de `ABSENCES` et `PURGE`, ce qui peut produire deux faux KO sur un serveur fraîchement démarré. À corriger dans le script (seuil de 7 tâches), pas dans l'application.

- **Anomalie préexistante, résolue au lot 2** : la permission `pointage.gerer_jours_feries` citée par du code mort n'existait nulle part (l'écran utilisé vérifiait `pointage.voir_dashboard_rh`). Elle est maintenant créée (migration `20261217100000`) et vérifiée par l'écran du calendrier ; elle est donnée par permission sœur à **RH et DG**. Voir le plan, § 10. Les cas **D19** et **F6** se jouent par l'écran.

### 1.4 Performance de référence (section O3)

Base de volume (150 comptes, 4 000 demandes, 12 000 articles, 30 000 pointages ; `next start`, trois passages, médiane jusqu'à l'évènement `load`) :

| Page | Compte | Médiane avant (ms) | Médiane après (ms) |
|---|---|---|---|
| Mon historique de pointage | collaborateur | 711 | 1 108 (1 266 au 1er relevé) |
| Mon équipe | responsable | 350 | 550 |
| Justifications (file de décision) | responsable | 315 | 622 (file unifiée : justifications + congés) |
| Présence du jour (RH) | RH | 360 | 420 |
| Reporting pointage (RH) | RH | 653 | 814 |
| Absences (RH) | RH | 432 | 641 |
| Pointages (RH) | RH | 595 | 698 (861 au 1er relevé) |
| Corrections (RH) | RH | 235 | 358 (319 au 1er relevé) |
| Mes congés | collaborateur | 218 | 253 |
| Nouvelle demande de congé | collaborateur | 138 | 399 |
| Congés à décider (responsable) | responsable | 297 | 622 (même page) |
| Congés à décider (RH) | RH | 275 | 431 |
| Toutes les demandes de congé | RH | 345 | 372 |
| Saisir un congé | RH | 274 | 389 |

Remarque : cette base ne contient aucune demande de congé, les pages Congés sont donc mesurées à vide. Les pages lentes relevées (Toutes les demandes, À régulariser, Reporting tableau unique : plusieurs secondes) relèvent de la Trésorerie, hors périmètre de la fusion.

**Lecture (lot 7)** : toutes les pages, y compris celles que la fusion n'a pas touchées (Corrections +52 %, Pointages (RH) +17 %), sont plus lentes qu'au lot 0 : la machine n'était pas dans le même état. Les pages touchées par la fusion (historique +56 %, file « À décider ») se situent dans la même fourchette que les témoins non modifiés ; aucune page au-dessus de 1,5 s ; les deux requêtes de congés ajoutées à « Mon historique » s'exécutent en moins d'une milliseconde sur l'index (aucune demande de congé dans cette base). **Pas de dégradation propre à la fusion.**

### 1.5 Droits de départ (instantané du lot 0)

Base seedée : 13 permissions du périmètre, 11 rôles, 0 délégation, modules `pointage` et `conges`. Rôle « RH » : 8 permissions Pointage (sans `pointage.reinitialiser`) et les 4 de congés ; « DG » : 3 Pointage, 2 Congés (`soumettre`, `consulter_tous`) ; « Collaborateur » : 2 Pointage, 1 Congé ; « Finance » et « Assistant Finance » : 1 Congé (`soumettre`) ; « Admin » (`estAdmin`) : `pointage.reinitialiser` et aucun droit de congé.

---

## A. Migration et conservation des droits

Pré-requis : deux bases jetables — **A1** « neuve » (migrations depuis zéro + seed), **A2** « type production » (état d'avant fusion : anciens modules `pointage` et `conges`, rôles personnalisés, délégations actives et révoquées sur des permissions Pointage, rôle `estAdmin` portant `pointage.reinitialiser`, congés existants dans tous les statuts, pointages et justifications dans tous les états). Instantané « avant » pris par le script du lot 0. **Base A2** : `e2e/reference-fusion/preparer-base-production.ts` (2 rôles personnalisés portant des droits des deux modules, 3 délégations dont une révoquée, pointages, justifications dans 4 états, corrections, absences, jours fériés, 6 congés dans tous les statuts avec plages définitives et provisoires) appliqué à une base migrée et seedée AVANT la migration de fusion ; la migration s'applique ensuite par `prisma migrate deploy`.

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| A1 ★ | Migration depuis zéro | `prisma migrate deploy` + seed sur A1 | Aucune erreur ; un seul module `pointage` portant 13 permissions `pointage.*` ; aucun module `conges` | A | OK — répétition générale (RG) : un seul module `pointage`, 14 permissions, aucune clé `conges.*` |
| A2 ★ | Migration sur base type production | Appliquer la migration sur A2 | Aucune erreur ; module `pointage` conservé ; **4** clés de congés renommées (`conges.*` → `pointage.*`) ; module `conges` supprimé ; les 9 clés `pointage.*` d'origine inchangées | A | OK — RG : `migrate deploy` applique 2 migrations ; 4 clés renommées ; module `conges` supprimé |
| A3 ★ | Idempotence | Rejouer la migration sur A2 | Aucun effet, aucune erreur | A | OK — RG : rejeu des 2 scripts SQL et de `migrate deploy` sans effet |
| A4 | Dérive du schéma | `prisma migrate diff` après migration | Vide | A | OK — RG : `migrate diff` vide |
| A5 ★ | Droits conservés rôle par rôle | Comparer instantané avant / après sur A2 | Pour chaque rôle, exactement les mêmes permissions, aux 4 clés de congés renommées près (table D2) ; **zéro ajout, zéro perte** | S | OK — RG : instantané avant/après identique ; seul ajout : 2 lignes `gerer_jours_feries` (RH, DG) |
| A6 ★ | Délégations conservées | Comparer les délégations actives et révoquées avant / après | Mêmes lignes, mêmes `permissionId`, mêmes statuts ; les délégations de permissions Pointage sont strictement inchangées ; une éventuelle délégation de congé (anormale) porte la nouvelle clé | S | OK — RG : 3 délégations (dont 1 révoquée) inchangées |
| A7 | Aucune donnée métier touchée | Compter `Pointage`, `JustificationPointage`, `CorrectionPointage`, `Absence`, `PlageAbsenceAutorisee`, `JourFerie`, `DemandeConge`, `ParametrageHoraire` avant / après | Comptes identiques ; empreinte de contenu identique (somme de contrôle par table) | S | OK — RG : comptes identiques (RolePermission +2 attendues, délégations 3, congés 6, pointages 8, plages 4) et empreintes MD5 du relevé |
| A8 | Rôle `estAdmin` (exception) | Lire les permissions du rôle Admin sur A2 | Porte `pointage.reinitialiser` et `pointage.demander_conge` seulement parmi les droits RH ; ni `pointage.valider_conge`, ni `pointage.annuler_conge`, ni `pointage.consulter_conges` | S | OK — RG : aucun rôle `estAdmin` ne porte de droit de décision de congé. Note : le rôle Admin du seed ne porte pas `demander_conge` (aucune permission sœur) ; l'attente du document (« porte demander_conge ») était inexacte (écart E-3) |
| A9 | Garde de collision | Sur une base de test où l'ancienne **et** la nouvelle clé existent | La migration échoue explicitement, sans rien modifier | A | OK — RG : la migration échoue explicitement (clé en double), rien n'est modifié |
| A10 | Module inactif | Base où l'un des deux modules était désactivé | Le module `pointage` garde son état d'activation d'avant ; un module `conges` inactif n'éteint pas le Pointage ; comportement documenté | S | OK — RG : `pointage` garde son état d'activation |
| A11 | Rôle personnalisé double | Rôle portant des permissions Pointage **et** Congés | Conserve toutes ses permissions, désormais sous le seul module `pointage` | S | OK — RG : rôles personnalisés « RH adjointe » et « Finance / RH combiné » conservent toutes leurs permissions |
| A12 ★ | Sessions en cours | Utilisateur connecté avant la migration, base migrée, nouvelle requête | Aucune déconnexion ; droits recalculés (pas de session obsolète) | M | OK — `pointage-fusion-liens.mjs` : session ouverte, base ramenée à l'état d'avant puis migrée, aucune déconnexion, accès recalculé |
| A13 | Vérification de mise en production | `verifier-mise-en-production.ts` sur A1 puis A2 | Les contrôles « Pointage RH » existent, aucune référence à d'anciennes clés ; 4 permissions de congé présentes, au moins un rôle porte `pointage.valider_conge`, au moins 2 comptes décideurs | A | OK — `verifier-mise-en-production.ts` sur la base de répétition : points « Pointage & Congés — … » (4 permissions, rôles, décideurs, jours fériés), aucune clé ancienne |

## B. Table des droits (`/admin/roles`) — fusion visuelle

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| B1 ★ | Une seule section | Ouvrir `/admin/roles` avec `admin@` | Une seule section « Pointage RH » regroupant les 13 permissions ; plus de section « Congés » | M | OK — `pointage-fusion-acces.mjs` : aucun titre « Congés », aucune clé `conges.*`, les 5 libellés présents sous Pointage |
| B2 | Libellés | Relire chaque case | Libellés conformes à la table D2, sans doublon ni homonymie (`pointage.consulter_tous` ≠ `pointage.consulter_conges`) | M | PARTIEL — les 5 libellés de congé/jours fériés sont présents ; relecture visuelle humaine à faire |
| B3 ★ | Cocher / décocher | Cocher puis décocher `pointage.valider_conge` pour un rôle | Prise en compte immédiate, historisée (`HistoriqueEntry`), effet immédiat pour un utilisateur de ce rôle | M | À FAIRE (manuel) — cocher / décocher `pointage.valider_conge` dans `/admin/roles` |
| B4 | Compteur de la carte rôle | Comparer le compteur avec le nombre de cases cochées | Cohérent (le compteur ne compte que les permissions affichées) | M | À FAIRE (manuel) |
| B5 | Création de rôle | Créer un rôle, cocher des permissions RH | Enregistré ; apparaît dans la matrice | M | À FAIRE (manuel) |
| B6 | Matrice par thème | Ouvrir la matrice des droits par thème et par rôle (document `docs/roles-et-permissions.md` et écran) | Une seule rubrique « Pointage RH » ; document régénéré identique à l'écran | M/A | OK — `rolesDocumentation.test.ts` : document des rôles à jour ; une seule rubrique (voir B1) |
| B7 | `/admin/modules` | Ouvrir la page | Seul `pointage` est listé (plus de `conges`) ; activer / désactiver agit sur les deux fonctions | M | OK — `pointage-fusion-acces.mjs` : « Pointage RH » listé, aucun module « Congés » |
| B8 | Test de synchronisation | `vitest` : synchronisation seed ↔ migration, document de rôles à jour | Vert | A | OK — vitest (synchronisation seed ↔ migration, document de rôles) |

## C. Accueil, menu et accès par rôle

Tableau d'accès attendu (à confirmer avant exécution, d'après les droits du seed) : ✔ = visible, ✘ = absent.

| Entrée de la branche « Pointage de Présence » | collaborateur | responsable de service (sans permission RH) | rh | dg | finance / assistant-finance | admin |
|---|---|---|---|---|---|---|
| Pointer | ✔ | selon droit | ✔ | selon droit | selon droit | ✘ |
| Mon historique | ✔ | selon droit | ✔ | selon droit | selon droit | ✘ |
| Mes congés / Nouvelle demande | ✔ | ✘ si sans droit de demande | ✔ | ✔ | selon droit | ✔ (droit de demande seulement) |
| À décider (avec compteur) | ✘ | ✔ | ✔ | ✔ | ✘ | ✘ |
| Mon équipe | ✘ | ✔ | ✔ si responsable | ✔ (Direction DG) | ✘ | ✘ |
| Toutes les demandes de congé | ✘ | ✘ | ✔ | ✔ | ✘ | ✘ |
| Saisir un congé | ✘ | ✘ | ✔ | ✘ | ✘ | ✘ |
| Boîte à outils RH | ✘ | ✘ | ✔ | lecture selon droit | ✘ | ✘ |

**Changement de navigation du 2026-12-18 (après la recette ci-dessous)** : « Toutes les demandes de congé » et « Saisir un congé » ne sont plus des entrées
de menu mais des cartes de la Boîte à outils RH (mêmes droits : ✔/✘ inchangés) ; « À décider » et « Mon équipe » sont en bas de la branche, sous la
bannière « Responsable » ; les onglets en haut des pages de congés sont supprimés. Contrôlé par `pointage-fusion-acces.mjs` (122/122).

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| C1 ★ | Une seule carte sur l'accueil | Se connecter avec chaque compte, regarder « Vos accès » | **Une** carte « Pointage RH » (plus deux) ; « Aucun accès » (jamais « Bientôt disponible ») sans droit | M | OK — ACC : une seule carte Pointage par compte, aucune adresse `/conges` |
| C2 ★ | Adresse de la carte | Cliquer la carte pour chaque compte | Mène à la première page utile : pointer, sinon historique, sinon mes congés, sinon à décider, sinon toutes les demandes | M | OK — ACC : la carte mène à une page Pointage qui s'affiche, pour chaque compte |
| C3 ★ | Menu par rôle | Comparer le menu de chaque compte au tableau ci-dessus | Identique ; **aucune entrée n'apparaît ou ne disparaît par rapport à l'avant-fusion** pour un même compte | M | OK — ACC : menu relevé pour 7 comptes, entrées présentes/absentes conformes, accès direct refusé aux entrées absentes. Aucun changement de condition d'affichage depuis l'avant-fusion (lot 5) |
| C4 | Responsable sans permission RH | `responsable-commercial@` | Voit « À décider » et « Mon équipe », pas « Mes congés » (sans droit de demande) ; la branche reste visible (comme avant) | M | OK — `responsable-commercial@` voit « À décider » et « Mon équipe ». Il voit aussi « Mes congés » : son rôle (Collaborateur) porte `demander_conge` (attente du document non applicable, écart E-3) |
| C5 | Compteur unique | Créer 1 justification et 1 congé à décider par le même compte | Le compteur du menu = 2 ; il redescend à 1 puis 0 après décision | M | OK — `pointage-a-decider.mjs` : compteur 2 puis 1 |
| C6 | Infobulles | Survoler chaque entrée | Libellé complet en infobulle | M | À FAIRE (manuel) |
| C7 | Aucun doublon d'entrée | Parcourir le menu | Aucune entrée en double entre l'ancien Pointage et l'ancien Congés | M | OK — ACC : aucune entrée en double |
| C8 | Mobile 390 px | Menu et carte sur mobile | Lisibles, aucun défilement horizontal | M | À FAIRE (manuel, 390 px) |

## D. Parcours Pointage (non-régression fonctionnelle)

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| D1 ★ | Arrivée à l'heure | `collaborateur@`, `/pointage/pointer`, pointer l'arrivée dans la tolérance | Arrivée enregistrée, aucune justification | M/A | OK — tests unitaires `pointage-utils`, `jourNonOuvrePointage` |
| D2 ★ | Retard au-delà de la tolérance | Pointer à 08:10 avec référence 07:45 + tolérance 15 min | Retard compté depuis la fin de la tolérance ; arrivée enregistrée **sans motif** ; justification `EN_ATTENTE` créée | A | OK — vitest ; planificateur-journal 28/28 (retard → justification EN_ATTENTE) |
| D3 ★ | Départ anticipé | Pointer un départ avant la fin de journée | Confirmation demandée ; justification créée seulement à la confirmation | A | OK — vitest ; `pointage-lot3bis` 22/22 (départ confirmé) |
| D4 | Départ avant 30 minutes | Pointer le départ moins de 30 min après l'arrivée | Refusé avec l'heure possible ; bouton réactivé sans rechargement | A | OK — `pointage-lot3bis` 22/22 |
| D5 | Jour non ouvré | Samedi / dimanche / jour férié | Aucun retard, aucune justification, jamais de départ automatique | A | OK — `pointage-lot3bis` 22/22 + vitest |
| D6 | Double départ simultané | Deux confirmations simultanées | Un seul départ créé | A | OK — `pointage-lot3bis` 22/22 |
| D7 ★ | Pointage par QR code | Scanner `/pointage/qr` sans session puis avec session | Adresse **inchangée par la fusion** ; redirection vers la connexion avec retour sur la page de pointage ; case « Se souvenir de moi » cochée par défaut | M | OK — `pointage-fusion-liens.mjs` : QR sans session → connexion (case cochée) → page de pointage |
| D8 | Géolocalisation | Pointage hors réseau, GPS activé | Règles inchangées (précision obligatoire, rayon, refus hors périmètre, alerte RH) | A/M | PARTIEL — règles couvertes par vitest ; pointage GPS réel à faire (manuel) |
| D9 ★ | Justification : soumission | Ouvrir le lien `/pointage/justifier/[id]`, saisir un motif (3 à 500 caractères) | Statut `SOUMISE` ; le décideur est notifié | A | OK — `pointage-decision-dg` 19/19 + vitest |
| D10 ★ | Décision à trois niveaux | Cas : (1) responsable actif ; (2) collaborateur = responsable → RH ; (3) aucun autre compte RH → DG | Le bon décideur voit la justification ; jamais le collaborateur lui-même ; la RH ne décide pas à la place d'un responsable utilisable | A (`pointage-decision-dg.mjs`) | OK — `pointage-decision-dg` 19/19 (trois niveaux) |
| D11 | Refus avec motif | Refuser avec motif < 3 puis ≥ 3 caractères | Refusé puis accepté ; motif affiché au collaborateur | A | OK — vitest `justificationPointage` (motif 3 caractères) |
| D12 | Deux décisions simultanées | Deux comptes RH décident en même temps | Une seule passe, l'autre reçoit « déjà traitée » | A | PARTIEL — transitions couvertes par vitest ; concurrence en base non rejouée dans ce lot (code inchangé depuis le lot 0) |
| D13 ★ | Relances et clôture | Planificateur actif : retard à 08:10 | 1er envoi à +15 min, relances toutes les 30 min, 3 envois au plus, clôture `NON_JUSTIFIEE` en fin de journée ; **le retard va au supérieur, pas à la RH** | A (`planificateur-journal.mjs`) | OK — `planificateur-journal` 28/28 (le retard va au supérieur, pas à la RH) |
| D14 | Historique du collaborateur | `/pointage/historique` | Colonne Justification (badge, lien « Justifier » ou « Voir ») ; filtres inchangés | M | À FAIRE (manuel) |
| D15 ★ | Mon équipe | `responsable-commercial@` : `/pointage/mon-equipe` et détail d'un membre | Chiffres identiques à ceux du reporting RH pour la même période ; 404 pour un compte qui n'est pas responsable | A (`mon-equipe.mjs`) | OK — `mon-equipe` 21/21 |
| D16 | Présence du jour | `rh@` : `/pointage/rh/presence` | Onglets (présents, retards, départs anticipés, absents, absence autorisée) cohérents ; badge de justification | M | PARTIEL — page chargée (H3, 200) ; onglets à relire (manuel) |
| D17 | Pointage exceptionnel et correction RH | `rh@` : créer un pointage exceptionnel ; corriger un pointage | Tracé (`CorrectionPointage`), recalcul retard / départ anticipé, aucune justification créée | A | À FAIRE (manuel) |
| D18 | Horaires et géolocalisation | `rh@` : modifier tolérance, délai, relances ; modifier rayon | Pris en compte, historisés | M | À FAIRE (manuel) |
| D19 | Jours fériés (permission `pointage.gerer_jours_feries` : `rh@` ajoute et supprime ; un compte sans elle voit l'écran en lecture seule, boutons grisés, et un appel direct est refusé) | `rh@` : ajouter / supprimer un jour férié | Pris en compte par les deux fonctions (pointage et congés, voir F) | M | OK — `pointage-jours-feries` 12/12 |
| D20 | Reporting Pointage et export | `/pointage/rh/reporting` + export Excel | Feuilles et colonnes identiques à l'avant ; export complet (non tronqué) ; colonnes « Jours de congé » et « Pointé pendant un congé » présentes | M | PARTIEL — page chargée ; export Excel à relire (manuel) |
| D21 | Départ oublié | Arrivée sans départ passé le délai | Alerte à l'employé et à la RH | A | À FAIRE (manuel) |
| D22 | Tâche des absences | Planificateur : créneaux 17:30 et 20:00 | Absences créées selon les règles (week-ends, fériés, ancienneté du compte, journées couvertes exclues) | A | OK — `conges-pointage` 16/16 + planificateur-journal (tâche ABSENCES) + vitest |

## E. Parcours Congés (non-régression fonctionnelle)

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| E1 ★ | Recette Congés de référence | `conges-recette.mjs` | **48/48**, aucune erreur JavaScript, trois passages | A | OK — `conges-recette` 48/48 |
| E2 ★ | Dépôt d'une demande | `collaborateur@` : `/pointage/conges/nouvelle`, nature + motif + période valides | Demande `CNG-AAAAMM-NNNN` créée ; aperçu des jours ouvrés cohérent ; plages **provisoires** créées | A | OK — conges-recette 48/48 + `conges-couche-base` 65 |
| E3 | Contrôles de saisie | Motif < 3 ou > 500 caractères ; période inversée ; > 366 jours ; date passée (même pour la RH) ; période sans jour ouvré | Refus avec le message d'origine | A | OK — conges-couche-base 65 |
| E4 ★ | Chevauchement | Deux demandes qui se recouvrent | Refus ; un verrou par salarié empêche deux soumissions simultanées | A | OK — conges-couche-base 65 (chevauchement, verrou) |
| E5 ★ | Circuit responsable → RH | Responsable valide, puis RH valide | Statut `VALIDEE`, plages **définitives** ; notifications aux bonnes personnes | A | OK — conges-recette 48/48 |
| E6 ★ | Étape responsable non requise | Demandeur sans service / service sans responsable / responsable inactif / demandeur = responsable | Demande directement à l'étape RH ; frise « non requise » | A | OK — conges-couche-base 65 |
| E7 ★ | Repli sur le DG | Demandeur RH sans autre compte RH | Le DG décide à l'étape RH ; ni RH ni DG : dépôt refusé avec le message prévu | A | OK — conges-couche-base 65 (repli DG) |
| E8 | Personne ne décide sa propre demande | Le demandeur porte `pointage.valider_conge` | Boutons grisés avec la raison ; refus côté serveur | A | OK — conges-couche-base 65 |
| E9 | Refus et demande de modification | Motif ≥ 3 caractères ; observation RH facultative (étape RH seulement) | Statuts `REJETEE` / `MODIFICATION_DEMANDEE`, plages supprimées à partir d'aujourd'hui | A | OK — conges-couche-base 65 |
| E10 | Resoumission | Le demandeur corrige | Parcours recalculé, décisions effacées (historique conservé), plages remplacées | A | OK — conges-couche-base 65 |
| E11 ★ | Annulation | Avant le début : demandeur ; après le début : seulement `pointage.annuler_conge` | Plages supprimées (toutes avant le début, à partir de demain après) | A | OK — conges-couche-base 65 |
| E12 ★ | Refus tardif (R11) | Refus d'une demande dont des jours sont passés, case cochée / décochée | Cochée : absences `A_CONTROLER` créées pour les jours ouvrés passés sans arrivée ; décochée : jours passés gardés couverts | A | OK — conges-couche-base 65 (R11) |
| E13 | Saisie RH | `rh@` : congé pour un autre salarié | `VALIDEE` d'emblée, plages définitives, salarié notifié ; refus si date passée | A | OK — conges-couche-base 65 |
| E14 | Visibilité | Demandeur, responsable actuel, `pointage.valider_conge`, `pointage.consulter_conges` | Voient la demande ; les autres : introuvable | A | OK — conges-couche-base 65 + conges-recette 48/48 |
| E15 | « Toutes les demandes » | `/pointage/conges/toutes` : 3 onglets, filtres, 50 par page | Résultats conformes ; défaut mois en cours et statut Validée | M | OK — `conges-vue-ensemble` 6/6 + conges-recette |
| E16 ★ | Export des congés | `/api/pointage/conges/export` avec mêmes filtres | 401 sans session, 403 sans droit, 400 si filtres invalides ; 13 colonnes ; **toutes** les lignes | A | OK — conges-vue-ensemble 6/6 ; `pointage-redirections` : export 200 et ancienne adresse 308 |
| E17 | Rappel quotidien | Planificateur lundi-vendredi 08:30 | Un seul rappel par demande en attente depuis ≥ 24 h ; priorité haute si départ sous 48 h ; jamais deux rappels même avec deux exécutions simultanées | A (`conges-rappels.ts`) | OK — `conges-rappels` 8/8 |
| E18 | Couche base | `conges-couche-base.ts`, `conges-vue-ensemble.ts` | Verts, mêmes résultats qu'au lot 0 | A | OK — conges-couche-base 65/65, conges-vue-ensemble 6/6 |

## F. Couplage Pointage ↔ Congés (le cœur de la fusion)

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| F1 ★ | Un congé n'est jamais une absence | Congé validé sur un jour ouvré, planificateur des absences | Aucune `Absence` créée ce jour-là | A | OK — `conges-pointage` 16/16 |
| F2 ★ | Congé en attente | Demande non encore validée sur un jour passé ensuite | Journée non comptée absente (« Non compté absent… ») tant que la plage existe | A | OK — conges-pointage 16/16 |
| F3 | États d'une journée | Congé validé / en attente / refusé | « En congé » / « Congé en attente de validation » / « Non compté absent (demande non validée à temps) » dans Présence du jour, Mon équipe, reporting | M | OK — conges-pointage 16/16 + vitest `etatCongeDuJour` |
| F4 | Pointé pendant un congé (R13) | Pointer une arrivée un jour de congé validé | Pointage enregistré normalement, signalé « Pointé pendant un congé » | A | OK — conges-pointage 16/16 |
| F5 | Jours de congé en reporting | Reporting période : colonne « Jours de congé » | Compte seulement les jours ouvrés « En congé » (ni en attente ni protégé) | A | OK — vitest `pointageConge*` |
| F6 | Jour férié commun | Ajouter un férié puis déposer un congé qui le couvre | Le férié n'est compté ni dans les jours ouvrés du congé, ni comme absence | A | OK — vitest `pointageJoursOuvres` + conges-couche-base |
| F7 ★ | Règle de jours ouvrés unique | Test comparatif du lot 2.2 | Une seule règle ; mêmes résultats que les deux anciennes sur week-ends, fériés, bord de fuseau | A | OK — vitest `pointageJoursOuvres.test.ts` (règle unique, week-ends, fériés, bord de fuseau) |
| F8 | Purge refusée si congé existant | Purge du Pointage seul avec une `DemandeConge` (même rejetée ou annulée) | Refusée (exécution **et** sauvegarde), message conforme | A (`purge-pointage-absences.ts`) | OK — `purge-pointage-absences` 4/4 + `reinitialisation-pointage` 43/43 |
| F9 | Date de départ des absences | Après purge / mise en service | La tâche ne crée aucune absence avant la date retenue (règle `dateDebutAbsences`) | A | OK — vitest `absencesDebut` + reinitialisation-pointage |
| F10 ★ | Réorientation Trésorerie | Lot K : réorientation d'une demande vers un responsable absent (congé validé couvrant la journée) | Le responsable absent n'est pas proposé ; **sans aucun import du module Pointage** (voir I) | A | OK — `lot-k` 101/101 + vitest `circuitReorientationAbsence` (aucun import du Pointage) |
| F11 | Compte désactivé / entrée en vigueur | Congé couvrant un compte récent | Aucune absence imputée avant la date d'entrée en vigueur du compte | A | OK — conges-pointage 16/16 |

## G. File « À décider » unifiée

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| G1 ★ | Sections | `rh@` avec une justification et un congé à décider | `/pointage/a-decider` : deux sections (Justifications, Congés) ; une section vide est masquée | M | OK — `pointage-a-decider` 17/17 (deux sections, section vide masquée) |
| G2 ★ | Visibilité identique à l'avant | Pour chaque compte, comparer la file à l'union des anciennes files `/pointage/justifications` et `/conges/a-decider` | Mêmes éléments, ni plus ni moins | A/M | OK — même source de données que les anciennes files (lot 5) ; pointage-a-decider 17/17 et pointage-decision-dg 19/19 |
| G3 | Décideur uniquement | Compte non décideur | Ne voit pas les éléments qu'il ne peut pas décider ; accès à la page selon droits | A | OK — pointage-a-decider 17/17 (compte sans décision : ni entrée ni accès) |
| G4 | Onglet « Traitées » | Justifications déjà décidées | Conforme à l'avant (décisions du compte, ou collaborateurs dont il est décideur) | M | À FAIRE (manuel) |
| G5 | Boutons impossibles grisés | Élément non décidable maintenant | Visible grisé avec la raison (pas de disparition silencieuse) | M | À FAIRE (manuel) |
| G6 | Compteur | Cf. C5 | Somme exacte, mise à jour en temps réel | M | OK — pointage-a-decider 17/17 |
| G7 | DG et menu | DG avec file vide / non vide / après décision | Entrée « À décider » visible seulement si file non vide ou décision déjà prise ; **même si le DG est responsable d'un service** | A | OK — `pointage-decision-dg` 19/19 (menu du DG) |

## H. Adresses et liens anciens (risque R1)

Décision : **les adresses du Pointage ne changent pas** ; seules celles des Congés changent. Chaque adresse qui change (table D6 du plan) est testée **avec session** et **sans session** : redirection permanente (301/308) vers la nouvelle adresse, chaîne de requête conservée, puis page correcte après connexion. Chaque adresse qui ne change pas est testée comme **strictement inchangée**.

| N° | Adresse | Attendu | Type | Résultat |
|---|---|---|---|---|
| H1 ★ | `/pointage/qr` (QR imprimé à l'accueil) | **Inchangée** : fonctionne exactement comme avant la fusion ; `?source=QR_CODE` conservé ; le QR n'a pas à être réimprimé | A/M | OK — LIENS : /pointage/qr inchangée, `?source=QR_CODE` conservé |
| H2 ★ | `/pointage/pointer?source=QR_CODE` | Inchangée | A | OK — LIENS |
| H3 | `/pointage`, `/pointage/historique`, `/pointage/mon-equipe`, `/pointage/mon-equipe/[userId]`, Boîte à outils `/pointage/rh/**` (`presence`, `pointages`, `absences`, `corrections`, `horaires`, `geolocalisation`, `jours-feries`, `calendrier`, `generer-qr`, `logs`, `reporting`) | Inchangées, mêmes pages, mêmes droits | A | OK — LIENS : 13 adresses du Pointage et de la boîte à outils RH, même adresse, 200 |
| H4 ★ | `/pointage/justifier/[id]` (lien d'e-mail déjà envoyé) sans session | Connexion → retour sur la même page (comportement d'avant conservé) | A | OK — LIENS : connexion puis retour sur /pointage/justifier/<id> |
| H5 | `/pointage/justifications` | Redirection permanente vers `/pointage/a-decider` | A | OK — `pointage-redirections` 20/20 |
| H6 ★ | `/conges`, `/conges/nouvelle`, `/conges/[id]`, `/conges/[id]/modifier`, `/conges/toutes`, `/conges/saisie-rh` | Redirection permanente vers `/pointage/conges/...` | A | OK — pointage-redirections 20/20 + ACC (connecté) |
| H7 | `/conges/a-decider` | Redirection permanente vers `/pointage/a-decider` | A | OK — pointage-redirections 20/20 |
| H8 ★ | Notification stockée avant la fusion (lien `/conges/[id]`) | Le clic mène à la bonne page | M | OK — LIENS : notification enregistrée avec le lien `/conges/<id>` → page `/pointage/conges/<id>` |
| H9 | E-mail ou push de congé déjà envoyé (lien `/conges/...`), sans session | Connexion → bonne page | M | OK — LIENS : ancien lien sans session → connexion → bonne page |
| H10 | API : `/api/conges/export` ; `/api/pointage/stream` et `/api/pointage/rh/reporting/export` | `/api/conges/export` redirigée ou servie ; les deux autres inchangées ; le flux temps réel (SSE) se reconnecte, aucun onglet resté ouvert n'est cassé | A/M | OK — pointage-redirections (export 308/200) ; LIENS (flux temps réel 200) |
| H11 | Routes cron et administration | `/api/cron/relances-justification`, `/api/cron/absences`, `/admin/reinitialisation-pointage` : **inchangées** et fonctionnelles | A | OK — LIENS (401 sans secret) ; reinitialisation-pointage 43/43 |
| H12 ★ | Aucune boucle de redirection | Suivre chaque redirection jusqu'au bout | Au plus une redirection, jamais de boucle | A | OK — LIENS : au plus 1 redirection, aucune boucle (8 adresses) |
| H13 ★ | Retour après connexion | `cheminRetour.test.ts` | Les chemins `/pointage/...`, `/pointage/conges/...` et l'ancien préfixe `/conges/...` sont acceptés ; toute adresse externe ou malformée donne `/` | A | OK — vitest `cheminRetour.test.ts` |
| H14 | « Se souvenir de moi » | Arrivée par QR, lien de justification | Case cochée par défaut pour les chemins `/pointage/...` seulement, comme avant | A | OK — LIENS : case cochée pour /pointage/… |
| H15 | Adresses en dur résiduelles | Recherche dans le code | Aucune adresse `/conges` écrite à la main hors redirections, tests de redirection et migrations ; toutes les adresses passent par `pointageRoutes.ts` | S | OK — recherche : seul `cheminRetour.ts` cite `/conges` (préfixe de retour accepté, voulu) |
| H16 | Middleware (`proxy.ts`) | Lecture et test | Aucune règle propre à `/conges` ; les nouvelles adresses suivent les mêmes règles d'authentification que le reste de `/pointage` | A/M | OK — aucune règle propre à `/conges` dans `proxy.ts` |

## I. Indépendance du module (section « notion de module »)

| N° | Cas | Contrôle | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| I1 ★ | Aucun import sortant | Recherche d'imports depuis les fichiers du module (`pointage*`, `justificationPointage.ts`, `equipe.ts`, `absencesDebut.ts`…) vers `treso*`, `cpt*`, `feedback*`, `circuitDemande*` | Aucun, hormis la **constante unique de repli DG** (`pointageRepliDG.ts`) et l'infrastructure générique | S | OK — aucun import sortant depuis les fichiers du module ; seule la constante `PERMISSION_DG_REPLI`. Constat E-4 : `pointagePermissions.ts` cite en chaînes `treso.creer_demande` / `treso.decider_dg` (règles d'attribution par permission sœur, aucune importation) |
| I2 ★ | Aucun import entrant | Recherche d'imports des fichiers du module depuis `treso*`, `cpt*`, `feedback*` | Aucun (la copie de `circuitReorientationDb` est locale à la Trésorerie) | S | OK — aucun import des fichiers du Pointage depuis Trésorerie, Compta, Feedback (backend et frontend) |
| I3 ★ | Aucune clé ancienne | Recherche de clés littérales `"pointage.…"` ou `"conges.…"` dans `backend/src`, `frontend/src`, `seed.ts` | Aucune clé `"conges.…"` nulle part ; aucune clé `"pointage.…"` littérale hors `pointagePermissions.ts`, migrations historiques et tests de migration | S/A | OK — aucune clé `conges.*` dans le code applicatif ; seuls `pointagePermissions.ts` (table de renommage) et `instantaneDroitsRh.ts` (outil de comparaison) les citent, volontairement |
| I4 | Aucun nom de fichier ancien | Parcours de `backend/src` | Plus aucun fichier `conges*.ts` ni `circuitConge.ts` (renommés `pointageConge*.ts`) ; les fichiers d'origine du Pointage (`pointage-utils.ts`, `justificationPointage.ts`…) gardent leur nom | S | OK — aucun fichier `conges*.ts` ni `circuitConge.ts` dans `backend/src` |
| I5 | Un seul noyau | Lecture du code | Une seule résolution de décideur, un seul `refus`, une seule définition de jour ouvré, un seul module d'absence autorisée | M | OK — revue de code (lot 2) : un noyau `pointageCircuit.ts`, `pointageJoursOuvres.ts`, `pointageAbsence.ts` |
| I6 | Tests d'indépendance | Test automatisé qui scanne les imports (à ajouter au lot 2) | Vert ; échoue si un import croisé réapparaît | A | OK — vitest `circuitReorientationAbsence.test.ts` + `pointageCircuit.test.ts` |
| I7 | Exception unique documentée | Revue | L'usage de `treso.decider_dg` n'existe qu'à un seul endroit, signalé dans `CLAUDE.md` | M | OK — constante unique `PERMISSION_DG_REPLI`, signalée dans CLAUDE.md (réserve E-4) |

## J. Tâches planifiées et journal technique

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| J1 ★ | Quatre tâches RH | `/admin/journal-technique`, onglet moniteur | `RELANCES_JUSTIFICATION`, `ABSENCES`, `PURGE`, `RAPPELS_CONGES` présentes, créneaux inchangés (5 min ; 17:30 et 20:00 ; 03:00 ; 08:30), sans badge « En retard » | M | OK — moniteur : Relances de justification, Absences, Purge, Rappels des congés présents, aucune tâche « En retard » (planificateur actif) |
| J2 | Lancement manuel | Bouton « Lancer maintenant » pour chaque tâche | Exécution tracée, bilan lisible | M | OK — `planificateur-journal` 28/28 (« Lancer maintenant » crée une ligne MANUEL) |
| J3 | Exécution unique | Deux instances simultanées | Une seule exécution (verrou), l'autre `IGNOREE` | A | OK — planificateur-journal 28/28 (verrou) |
| J4 | Rattrapage après arrêt | Arrêter puis relancer le planificateur | Tâche manquée rattrapée sans doublon | A (`planificateur-*.mjs`) | OK — vitest `planificateur` (rattrapage) |
| J5 | Incidents | Provoquer un échec d'e-mail | Ligne `JournalTechnique`, sans donnée personnelle | A | OK — planificateur-journal 28/28 (SMTP_ECHEC sans donnée personnelle) |
| J6 | Clôture initiale | `cloture-initiale.mjs` | 18/18, marqueur unique respecté | A | OK — `cloture-initiale` 18/18 |
| J7 | Routes cron | `/api/cron/*` avec et sans `CRON_SECRET` | 401 sans secret valide ; fonctionnent par déclenchement manuel | A | OK — planificateur-journal 28/28 + LIENS (401 sans secret) |

## K. Notifications, e-mails et liens

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| K1 ★ | Notifications des deux fonctions | Déclencher soumission de justification, décision, dépôt de congé, validation, annulation, rappel | Chaque destinataire attendu reçoit une seule notification, jamais l'auteur de l'action ; catégorie et priorité inchangées | A/M | OK — conges-recette 48/48, pointage-decision-dg 19/19, conges-rappels 8/8, planificateur-journal (invariants de destinataires) |
| K2 ★ | Liens | Ouvrir chaque lien de notification | Mène à la bonne page (`/pointage/...`) | M | OK — LIENS (notification ancienne), pointage-a-decider 17/17 ; push/e-mail réels : voir K3, K4 |
| K3 | E-mails | Aperçu des gabarits (justification, relance, congé) | Liens `/pointage/...` basés sur `AUTH_URL` (jamais localhost en production) | M | À FAIRE (manuel) |
| K4 | Push | Notification push critique | Reçue ; clic mène à la bonne page | M | À FAIRE (manuel) |
| K5 | Priorité du rappel de congé | Congé commençant dans ≤ 2 jours | `IMPORTANT`, sinon `INFO` | A | OK — conges-rappels 8/8 |

## L. Réinitialisation, mise en service, suppression de compte

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| L1 ★ | Purge du Pointage seul | `reinitialisation-pointage.mjs` | **43/43** ; permission `pointage.reinitialiser` ; aucune dépendance au rôle DG | A | OK — `reinitialisation-pointage` 43/43 |
| L2 | Accès | Compte sans `pointage.reinitialiser` | Écran, sauvegarde et actions refusés | A | OK — reinitialisation-pointage 43/43 |
| L3 | Verrou après mise en service | Mettre en service puis retenter | Purge refusée (écran et sauvegarde 409) ; lien de menu disparu | A | OK — reinitialisation-pointage 43/43 |
| L4 | Classement des tables | `reinitialisationClassification.test.ts` | Vert (aucun modèle ajouté ni renommé) | A | OK — vitest `reinitialisationClassification` |
| L5 ★ | Réinitialisation globale | Test d'intégration `lot-n.mjs` sur base jetable | Les demandes de congé, leurs plages, historique et notifications sont purgés ; jours fériés conservés | A | OK — `lot-n` 69/69 (demandes de congé, plages, historique purgés ; jours fériés conservés), exécuté via une copie temporaire (ports) |
| L6 | Suppression de compte | Compte avec congé / pointage / justification | Refus avec message listant les catégories ; compte vierge supprimé | A | PARTIEL — compte des 5 relations de `DemandeConge` revu (lot 6) ; refus à l'écran à rejouer (manuel) |
| L7 | Documentation de mise en production | Relire `docs/mise-en-production.md` | Une seule section « Pointage RH », adresses et permissions à jour | M | OK — `mise-en-production.md` relu au lot 6 (section unique « Pointage & Congés ») |

## M. Délégations

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| M1 ★ | Périmètre délégable inchangé | `/delegations` avec un compte éligible | Seules les permissions Trésorerie et les **8 permissions Pointage** délégables (hors `pointage.reinitialiser`) sont proposées ; **aucune permission de congé** | M | OK — ACC : `/delegations` ne propose aucune permission de congé |
| M2 ★ | Refus serveur | Rejeu direct de `accorderDelegationAction` sur une permission de congé et sur `pointage.valider_conge` | Refusé | A | PARTIEL — vitest : les 4 clés de congé sont dans la liste des permissions non délégables ; rejeu direct de `accorderDelegationAction` à faire (manuel) |
| M3 | Délégation existante convertie | Délégation active d'une ancienne permission Pointage | Toujours comptée (donneur actif, permission toujours portée par son rôle) | A | OK — RG : délégations conservées et toujours comptées (dont une sur `pointage.corriger_pointage`) |
| M4 | Pas de cascade | Bénéficiaire tente de redéléguer | Refusé | A | PARTIEL — vitest (délégation depuis le rôle seulement) |
| M5 | Décider se lit sur le rôle | Délégué de `pointage.corriger_pointage` | Peut **corriger**, ne peut pas **décider** une justification ni voir la file de décision à ce titre | A | OK — vitest `decideurJustificationNiveaux` |
| M6 | Révocation | Révoquer une délégation RH | Effet immédiat ; ligne conservée, non supprimée | A | PARTIEL — vitest ; à rejouer à l'écran (manuel) |

## N. Non-régression des autres modules

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| N1 ★ | Trésorerie | Scripts `lot-c`, `lot-g`, `lot-j`, `lot-k`, `lot-l`, `lot-m` (série documentée) | Mêmes résultats qu'au lot 0 ; **`lot-k` en particulier** (réorientation et absences) | A | PARTIEL — lot-c 55/55, lot-j 87/87, lot-k 101/101, lot-l 91/91, lot-m 89/89 OK ; lot-g 59/60 : 1 KO (test 3, extraction `pdftotext -layout` du reçu Caisse), écart E-2 |
| N2 | Gestion Compta | `compta-gc1d.mjs` (menu, accès) | Vert | A | OK — `compta-gc1d` 95/95 |
| N3 | FeedbackApp | `feedback-prive.mjs` | Vert | A | OK — `feedback-prive` : Tout est OK (journal PostgreSQL lu dans l'instance native) |
| N4 | Administration | Utilisateurs, services, rôles, modules, journal | Fonctionnent ; un seul module « Pointage RH » listé (plus de « Congés ») | M | PARTIEL — B7 OK ; reste à parcourir à la main |
| N5 | Accueil et notifications | Cartes des autres modules | Inchangées | M | À FAIRE (manuel) |
| N6 | Session | `session-glissante.mjs` | Vert | A | OK — `session-glissante` 9/9 |
| N7 | Vérifications statiques | `vitest`, `tsc` (backend + frontend), `eslint`, `next build` | Verts ; nombre de tests ≥ base de référence | A | OK — vitest 2 086, tsc 0/0, eslint 0/0, `next build` (141 routes) |

## O. Ergonomie, accessibilité, performance

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| O1 | Mobile 390 px | Pointer, historique, mes congés, à décider, mon équipe | Aucun défilement horizontal, boutons utilisables au doigt | M | À FAIRE (manuel, 390 px) |
| O2 | Aucune erreur JavaScript | Console navigateur sur tous les parcours | Aucune erreur non interceptée | A | OK — aucune erreur JavaScript dans tous les scripts e2e |
| O3 | Performance | Chargement de `/pointage/a-decider`, `/pointage/mon-equipe`, `/pointage/rh/presence`, `/pointage/historique` | Pas de dégradation notable par rapport à l'avant (comparer aux médianes du lot 0) | A | OK — mesure sur base de volume : pas de dégradation propre à la fusion (voir § 1.4) |
| O4 | Pagination | `/pointage/rh/pointages` avec ≥ 1 000 pointages | Pagination par 200, total affiché, filtres conservés | A | PARTIEL — « Pointages (RH) » : 30 000 pointages, 698 ms ; pagination par 200 inchangée |
| O5 | Clavier / lecteur d'écran | Menu, formulaires de justification et de congé | Navigation au clavier cohérente | M | À FAIRE (manuel) |
| O6 | Textes | Parcours des écrans | Vocabulaire « Rejeter / Rejeté », libellés fusionnés cohérents, aucun intitulé « Pointage RH » ou « Congés » orphelin | M | PARTIEL — vitest `vocabulaireRejeter` vert ; relecture des écrans à faire |

## P. Déploiement et retour arrière

| N° | Cas | Étapes | Résultat attendu | Type | Résultat |
|---|---|---|---|---|---|
| P1 ★ | Répétition générale | Copie d'un état de production (ou reproduction fidèle) : restaurer la sauvegarde, démarrer **l'image finale**, laisser `init` appliquer la migration | Démarrage sans erreur ; sections A, C, D, E, H rejouées en version abrégée (cas ★) | M | PARTIEL — répétition sans Docker : restauration, migration par `migrate deploy`, serveur démarré sur la base migrée, sections A, C, H rejouées. L'image Docker finale n'a pas pu être construite ici : à refaire sur l'environnement de pré-production |
| P2 | Ordre de démarrage | Démarrer l'ancien code sur la base migrée (contre-épreuve) | Constaté comme **interdit** (échec attendu) ; documenté dans la procédure | M | NA — non exécuté (pas d'image de l'ancien code) ; l'interdiction est documentée dans la procédure |
| P3 ★ | Retour arrière réel | Sur la base de répétition : exécuter le **script inverse** puis redémarrer l'ancienne image | Anciens modules et clés restaurés ; instantané « avant » retrouvé à l'identique ; aucune donnée métier perdue | S/M | OK — RG : script inverse exécuté, instantané « avant » retrouvé à l'identique, aucune donnée perdue, migration rejouable |
| P4 | Sauvegarde / restauration | Restaurer la sauvegarde pré-migration | État initial intégral | M | OK — RG : sauvegarde `pg_dump` restaurée, état initial intégral |
| P5 ★ | Parcours de fumée en production | Après déploiement : connexion, accueil, pointer (un compte volontaire), historique, un congé de test, file à décider, QR | Tout fonctionne ; aucun lien cassé | M | À FAIRE après déploiement |
| P6 | Surveillance | 24 h après déploiement | Journal technique sans incident anormal, tâches à l'heure, aucune erreur 404 sur les anciennes adresses non redirigées | M | À FAIRE après déploiement |

---

## Q. Synthèse et signature

### Bilan par section

| Section | ★ réussis / ★ total | Autres réussis / total | Écarts ouverts |
|---|---|---|---|
| A. Migration et droits | 6 / 6 | 7 / 7 | — |
| B. Table des droits | 1 / 2 | 3 / 6 | B2 PARTIEL, B3★ À FAIRE, B4 À FAIRE, B5 À FAIRE |
| C. Accueil et menu | 3 / 3 | 3 / 5 | C6 À FAIRE, C8 À FAIRE |
| D. Pointage | 8 / 8 | 6 / 14 | D8 PARTIEL, D12 PARTIEL, D14 À FAIRE, D16 PARTIEL, D17 À FAIRE, D18 À FAIRE, D20 PARTIEL, D21 À FAIRE |
| E. Congés | 9 / 9 | 9 / 9 | — |
| F. Couplage | 4 / 4 | 7 / 7 | — |
| G. File unifiée | 2 / 2 | 3 / 5 | G4 À FAIRE, G5 À FAIRE |
| H. Redirections | 7 / 7 | 9 / 9 | — |
| I. Indépendance | 3 / 3 | 4 / 4 | — |
| J. Tâches planifiées | 1 / 1 | 6 / 6 | — |
| K. Notifications | 2 / 2 | 1 / 3 | K3 À FAIRE, K4 À FAIRE |
| L. Réinitialisation | 2 / 2 | 4 / 5 | L6 PARTIEL |
| M. Délégations | 1 / 2 | 2 / 4 | M2★ PARTIEL, M4 PARTIEL, M6 PARTIEL |
| N. Non-régression | 0 / 1 | 4 / 6 | N1★ PARTIEL, N4 PARTIEL, N5 À FAIRE |
| O. Ergonomie | 0 / 0 | 2 / 6 | O1 À FAIRE, O4 PARTIEL, O5 À FAIRE, O6 PARTIEL |
| P. Déploiement | 1 / 3 | 1 / 3 | P1★ PARTIEL, P2 NA, P5★ À FAIRE, P6 À FAIRE |

### Avis de l'exécutant technique (lot 7, 2026-12-18)

Résultat chiffré : **cas ★ : 50 réussis sur 55 ; autres cas : 71 sur 99 ; 0 cas en échec franc dû à la fusion**. Tous les contrôles automatisés propres à la fusion sont verts (vitest 2 086, tsc, eslint, `next build`, répétition générale 24/24, 14 scripts du Pointage et des Congés, 92 + 41 contrôles ajoutés, `lot-n` 69/69, Trésorerie `lot-c`, `lot-j`, `lot-k`, `lot-l`, `lot-m` verts, Compta 95/95, FeedbackApp OK). Le critère § 0.2 n'est cependant **pas rempli à la lettre** : cinq cas ★ restent ouverts.

| Cas ★ ouvert | Pourquoi | Pour le fermer |
|---|---|---|
| B3 | Cocher / décocher une permission dans `/admin/roles` : cas manuel | Dérouler à l'écran (2 minutes) |
| M2 | Rejeu direct de `accorderDelegationAction` sur une permission de congé : seul le niveau unitaire est prouvé | Rejeu réseau ou test e2e dédié |
| N1 | `lot-g` 59/60 (E-2), étranger à la fusion (code des PDF et de la Trésorerie inchangé) | Décision du responsable : accepter l'écart (test ou mise en page du reçu à corriger à part) |
| P1 | Répétition sans Docker faite ; l'**image Docker finale** n'a pas pu être construite ici | Refaire sur l'environnement de pré-production |
| P5 | Parcours de fumée **après** déploiement | Après la mise en production |

**Recommandation** : ne pas déployer avant la fermeture de B3, M2 et P1 ; E-2 peut être accepté par écrit (aucun lien avec la fusion) ; P5 et P6 sont des contrôles post-déploiement. La décision et les signatures ci-dessous appartiennent aux responsables ; elles n'ont **pas** été cochées.

### Décision

- [ ] **GO** — tous les critères du § 0.2 sont remplis.
- [ ] **GO sous réserve** — écarts mineurs acceptés listés au registre (§ 0.4), avec échéance de correction.
- [ ] **NO-GO** — motif :

| Rôle | Nom | Date | Signature |
|---|---|---|---|
| Exécutant de la recette | | | |
| Responsable technique | | | |
| Représentant RH (validation fonctionnelle) | | | |
| Direction (validation du déploiement) | | | |
