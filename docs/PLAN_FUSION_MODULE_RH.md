# Plan d'implémentation — fusion des Congés dans le module Pointage

> Statut : **lots 0 à 7 réalisés (2026-12-18)** ; décision GO / NO-GO de déploiement à prendre (voir la recette, § Q). Voir §10 pour l'état d'avancement et les écarts constatés. Document associé : [RECETTE_FUSION_MODULE_RH.md](RECETTE_FUSION_MODULE_RH.md) (à exécuter à la fin, avant tout déploiement).
> Première rédaction le 2026-12-17, **révisée le même jour** : décision de garder le nom et la clé `pointage` (voir §3).
> Nom du fichier conservé (`..._MODULE_RH`) pour ne pas casser les références ; le module s'appelle bien **Pointage**.

## 1. Objectif

Remplacer les deux modules **Pointage RH** (`pointage`) et **Congés** (`conges`) par **un seul module, `pointage`**, qui absorbe les Congés. Le module est **indépendant** au sens de la règle déjà appliquée à Gestion Compta :

1. **Un seul code** : un noyau commun pour tout ce que les deux fonctions font en double (circuit de décision responsable → RH → DG, notion de « comptes RH », jours ouvrés, absence autorisée, notifications, rappels) ; des fichiers préfixés `pointage*`.
2. **Une seule table de droits** : une seule section dans `/admin/roles`, avec les 13 permissions (9 existantes + 4 de congés) sous le module `pointage`.
3. **Une seule présence dans l'interface** : un seul menu, une seule carte sur l'accueil, une seule arborescence `/pointage/**`, une seule file « À décider ».
4. **Indépendance** : le module n'importe rien des autres modules (Trésorerie, Compta, FeedbackApp) et aucun autre module n'importe quoi que ce soit de lui. Seule l'infrastructure générique est partagée (`getSession`, `prisma`, `notify`, `executerTache`, composants `@/components/ui`).

### Conséquence de la décision « on garde le nom pointage »

Le Pointage est en production ; Congés n'y est jamais allé. En faisant entrer les Congés dans `pointage` plutôt que de créer un module neuf, **tout ce qui existe déjà côté Pointage reste strictement en place** :
- les 9 permissions `pointage.*` **ne sont pas renommées** (aucun rôle, aucune délégation, aucun test e2e du Pointage à toucher à ce titre) ;
- **toutes les adresses `/pointage/**` restent valides**, y compris `/pointage/qr` (QR imprimé à l'accueil), les liens des e-mails de justification et les notifications déjà envoyées ;
- seules bougent les **4 permissions de congés**, les **adresses `/conges/**`** et les **fichiers `conges*`**.

### Ce qui ne change pas (garde-fous)

- **Aucun renommage de table ni de colonne** : `Pointage`, `JustificationPointage`, `CorrectionPointage`, `Absence`, `PlageAbsenceAutorisee`, `JourFerie`, `ParametrageHoraire`, `DemandeConge` gardent leur nom.
- **Aucune règle métier modifiée** : retard, tolérance, départ anticipé, justification (statuts, relances, clôture), congés (R1 à R14), plages, absences, réinitialisation. La fusion déplace et mutualise le code, elle ne change pas les comportements. Les suites de tests existantes (en particulier `circuitConge.test.ts`, `justificationPointage.test.ts`, `decideurJustificationNiveaux.test.ts`, `congesPointage.test.ts`) doivent rester vertes **sans être assouplies**.
- **Rôles et délégations conservés** : `RolePermission` et `PermissionDelegation` référencent l'**identifiant** de la permission, pas sa clé texte. Renommer une clé ou la déplacer sous un autre module est un `UPDATE` ; aucune attribution n'est perdue.
- **Valeurs d'enum des tâches planifiées inchangées** (`TacheNom` : `RELANCES_JUSTIFICATION`, `ABSENCES`, `RAPPELS_CONGES`, …).
- **Aucune reprise de données** ni script de rattrapage.

## 2. Situation de départ (constats vérifiés)

| | Pointage | Congés |
|---|---|---|
| Clé de module | `pointage` (« Pointage RH ») | `conges` (« Congés ») |
| Permissions | 9 : `pointer`, `consulter_historique`, `consulter_tous`, `pointage_exceptionnel`, `corriger_pointage`, `gerer_horaires`, `voir_dashboard_rh`, `voir_reporting`, `reinitialiser` | 4 : `soumettre`, `valider_rh`, `annuler`, `consulter_tous` |
| Routes | `/pointage/**` (51 fichiers, ≈ 7 600 lignes) | `/conges/**` (11 fichiers, ≈ 1 400 lignes) |
| API | `/api/pointage/stream`, `/api/pointage/rh/reporting/export`, `/api/cron/relances-justification`, `/api/cron/absences`, `/api/admin/reinitialisation-pointage/sauvegarde` | `/api/conges/export` |
| Backend (hors tests) | ≈ 1 500 lignes | ≈ 1 950 lignes |
| Production | en service | jamais déployé (la migration `20261030090000` n'a jamais tourné en production) |

**Doublons à supprimer** (même chaîne de décision, deux implémentations) :

| Brique | Pointage | Congés |
|---|---|---|
| Décideur (responsable → RH → DG) | `resoudreDecideurJustification` | `resoudreEtapeResponsable` + `resoudreEtapeRH` |
| Refus d'un acteur | `refusDecideur` | `refusDecideurConge` |
| « Comptes RH » | rôle portant `pointage.corriger_pointage` | rôle portant `conges.valider_rh` |
| Jour ouvré / non ouvré | `estJourNonOuvre` (`pointage-utils.ts`) | `estJourOuvre` (`congesCalcul.ts`) — **règles à comparer** (point d'arrêt du lot 2) |
| Notifications | `justificationsPointage.ts` | `lib/conges/notifier.ts` |
| Relances / rappels | tâche toutes les 5 minutes | tâche quotidienne 08:30 |
| File de décision | `/pointage/justifications` | `/conges/a-decider` |

**Couplages déjà existants** : `PlageAbsenceAutorisee` (écrite par Congés, lue par Pointage), écriture de `Absence` par Congés (refus tardif, R11), `dateDebutAbsences`, `JourFerie`, garde de purge du Pointage (refusée dès qu'une `DemandeConge` existe), permissions Congés attribuées par « permission sœur » depuis `pointage.*`.

**Dépendances sortantes à traiter** (contraires à l'indépendance) :

1. **Trésorerie → Pointage** : `circuitReorientationDb.ts` importe `horairesPointage` et `utilisateursCouvertsParAbsence` de `pointage-utils.ts`.
2. **Pointage → Trésorerie** : les deux moteurs lisent `treso.decider_dg` pour le repli sur le DG ; les permissions Congés « sœurs » incluent `treso.creer_demande` et `treso.decider_dg` (dans la migration seulement).

## 3. Décisions arrêtées

Décision de l'utilisateur (2026-12-17) : **« laisse le nom pointage ; pour le reste, utilise les valeurs par défaut »**. Les valeurs par défaut recommandées ont donc été retenues. Elles restent modifiables tant que le lot 1 n'a pas commencé.

### D1 — Module — *arrêté : clé `pointage`, libellé « Pointage RH » (inchangés)*
Aucun nouveau module. Le module `conges` disparaît ; ses permissions passent sous `pointage`. La branche de menu garde son libellé actuel (« Pointage de Présence ») et accueille les entrées Congés. Le module technique `systeme` n'est pas touché. Préfixe des fichiers backend : `pointage*` ; préfixe des routes : `/pointage`.

### D2 — Permissions — *arrêté*
Les **9 permissions `pointage.*` gardent leur clé**. Seules les 4 permissions de congés sont renommées et déplacées sous le module `pointage` :

| Ancienne clé | Nouvelle clé | Libellé (inchangé) |
|---|---|---|
| `conges.soumettre` | `pointage.demander_conge` | Demander un congé, consulter les siens |
| `conges.valider_rh` | `pointage.valider_conge` | Valider un congé (étape RH), enregistrer un congé pour un salarié |
| `conges.annuler` | `pointage.annuler_conge` | Annuler un congé, même commencé |
| `conges.consulter_tous` | `pointage.consulter_conges` | Consulter les congés de tous les employés et les exporter |

`pointage.consulter_tous` (pointages) et `pointage.consulter_conges` (congés) restent **deux droits distincts** : un rôle peut lire les pointages sans lire les congés. Le nom `consulter_conges` lève l'homonymie.

### D3 — Notion de « RH » — *arrêté : deux permissions conservées, une seule fonction de résolution*
Le noyau commun reçoit **la permission de l'étape RH en paramètre** (`pointage.corriger_pointage` pour une justification, `pointage.valider_conge` pour un congé) et fournit **une seule** fonction « comptes actifs dont le rôle porte telle permission » (lecture sur le RÔLE, jamais sur une délégation, comme aujourd'hui). Aucun comportement ne change. Regrouper en une permission « RH » unique changerait la granularité des droits : hors périmètre.

### D4 — Repli sur le DG — *arrêté : constante unique, exception documentée*
Les deux moteurs lisent aujourd'hui `treso.decider_dg` pour identifier le DG. Pour ne pas créer de permission ni modifier de rôle, elle est lue à **un seul endroit** (`pointageRepliDG.ts`, constante `PERMISSION_REPLI_DG`), signalée comme **exception unique** à l'indépendance (point ouvert O1 de CLAUDE.md). Alternative non retenue : une permission `pointage.decider_repli` attribuée au rôle DG par migration.

### D5 — Délégations — *arrêté : périmètre délégable inchangé, par liste explicite*
Aujourd'hui `MODULES_DELEGABLES = ["tresorerie", "pointage"]` et les permissions Congés ne sont **pas** délégables (leur module `conges` n'est pas dans la liste). Une fois les 4 permissions de congés **dans le module `pointage`**, elles deviendraient délégables **par effet de bord**. On introduit donc une liste explicite `PERMISSIONS_POINTAGE_NON_DELEGABLES` (les 4 permissions de congés, dont `pointage.valider_conge` déjà non délégable ; plus `pointage.reinitialiser`, déjà non délégable) appliquée par `accorderDelegationAction` **et** par l'écran `/delegations`. `MODULES_DELEGABLES` ne change pas. Le périmètre délégable reste exactement celui d'avant : les 8 permissions de pointage hors réinitialisation.

### D6 — Routes — *arrêté : tout reste sous `/pointage/**`*

| Adresse actuelle | Adresse cible |
|---|---|
| `/pointage/**` (pointer, historique, qr, justifier/[id], mon-equipe, Boîte à outils `/pointage/rh/**`) | **inchangées** |
| `/conges` | `/pointage/conges` |
| `/conges/nouvelle`, `/conges/[id]`, `/conges/[id]/modifier`, `/conges/toutes`, `/conges/saisie-rh` | `/pointage/conges/nouvelle`, `/pointage/conges/[id]`, `/pointage/conges/[id]/modifier`, `/pointage/conges/toutes`, `/pointage/conges/saisie-rh` |
| `/conges/a-decider` et `/pointage/justifications` | `/pointage/a-decider` (file unifiée) |
| `/api/conges/export` | `/api/pointage/conges/export` |
| `/api/pointage/stream`, `/api/pointage/rh/reporting/export`, `/api/cron/*`, `/admin/reinitialisation-pointage`, `/api/admin/reinitialisation-pointage/sauvegarde` | **inchangées** |

Redirections permanentes (déclarées dans `redirects()` de `next.config.ts`, chaîne de requête conservée) pour **toutes les adresses qui changent** : `/conges/**` → `/pointage/conges/**`, `/conges/a-decider` → `/pointage/a-decider`, `/pointage/justifications` → `/pointage/a-decider`, `/api/conges/export` → `/api/pointage/conges/export`. Elles sont conservées indéfiniment (notifications stockées, e-mails déjà envoyés, favoris).

### D7 — Noms de fichiers — *arrêté : tables inchangées ; seuls les fichiers `conges*` sont renommés, par lot mécanique*
Les fichiers du Pointage (`pointage-utils.ts`, `justificationPointage.ts`, `pointageReporting.ts`, `equipe.ts`, `reinitialisationPointage.ts`…) **gardent leur nom**. Les fichiers de congés rejoignent la famille `pointage*` (lot 3) et les nouveaux fichiers du noyau sont préfixés `pointage` (`pointageCircuit.ts`, `pointageJoursOuvres.ts`, `pointageAbsence.ts`, `pointageNotifications.ts`, `pointageRepliDG.ts`, `pointagePermissions.ts`, `pointageRoutes.ts`).

## 4. Découpage en lots

Principe : **chaque lot laisse l'application dans un état cohérent** (compile, tests verts, écrans fonctionnels) et fait l'objet d'**un commit**. **Rien n'est déployé avant la fin du lot 7** (même démarche que les chantiers « Autonomie des articles » et « Gestion Compta »). Tout se teste sur **base jetable** (`e2e/base-jetable.sh`), jamais sur la base de développement.

Chaque lot est qualifié par sa taille relative (S, M, L) et son risque ; pas d'estimation en jours.

---

### Lot 0 — Filet de sécurité (aucun code applicatif) · taille S · risque nul

**Objectif** : figer l'état « avant » pour prouver l'absence de régression.

- Lancer et consigner : `vitest` (nombre de tests, échecs connus dont `feedback.test.ts`), `tsc` backend et frontend, `eslint`, `next build`.
- Lancer et consigner les scripts e2e du périmètre : `conges-recette.mjs` (48), `conges-couche-base.ts`, `conges-vue-ensemble.ts`, `conges-pointage.ts`, `conges-rappels.ts`, `conges-migration-admin.sh`, `pointage-lot3bis.mjs` (22), `pointage-decision-dg.mjs` (18), `reinitialisation-pointage.mjs` (43), `purge-pointage-absences.ts`, `cloture-initiale.mjs` (18), `mon-equipe.mjs`, `planificateur-journal.mjs`, `planificateur-retard.mjs`, `session-glissante.mjs`.
- **Instantané des droits « avant »** : script en lecture seule `backend/prisma/instantane-droits-rh.ts` qui écrit la liste triée `(rôle, clé de permission, module)` des 13 permissions, les délégations actives portant sur elles et le nombre de comptes par rôle. Il sert à la comparaison « avant / après » de la recette (section A).
- Mesurer les temps de chargement de référence des pages concernées (médianes) pour la section O de la recette.

**Livrable** : base de référence chiffrée jointe à la recette (§ 1). **Sortie** : feu vert pour le lot 1.

---

### Lot 1 — Une seule table de droits · taille S à M · risque moyen (touche la production)

**Objectif** : un seul module `pointage` en base portant les 13 permissions, une seule section dans `/admin/roles`, **sans changer un seul comportement**. Les 9 permissions du Pointage ne sont pas modifiées.

**1.1 Migration** `backend/prisma/migrations/20261217090000_fusion_conges_dans_pointage/` (horodatage strictement supérieur à `20261216090000_retrait_module_encaissements`). Écrite à la main, **idempotente**, en une seule transaction :
1. Pour chacune des **4** permissions de congés : si l'ancienne clé existe et que la nouvelle n'existe pas, `UPDATE "Permission" SET key = <nouvelle>, "moduleId" = <id du module pointage>`. Sinon ne rien faire. Garde : si les deux clés existent (cas anormal), la migration **échoue explicitement** plutôt que de fusionner en silence.
2. Si le module `pointage` n'existe pas (base très ancienne), il est créé (« Pointage RH »).
3. Supprimer le module `conges` **seulement s'il ne porte plus aucune permission**.
4. Aucun `DELETE` sur `RolePermission` ni sur `PermissionDelegation` ; aucune permission `pointage.*` existante n'est touchée.
5. Le script inverse est écrit en commentaire de la migration (voir §7).

**1.2 Source unique des clés** : `backend/src/pointagePermissions.ts` (catalogue des 13 permissions, libellés, constantes nommées `POINTAGE_PERM.pointer`, `POINTAGE_PERM.demanderConge`…, liste `PERMISSIONS_POINTAGE_NON_DELEGABLES`, permission de l'étape RH de chaque circuit). Il remplace `congesPermissions.ts` (`git mv`, historique conservé). **Plus aucune chaîne `"conges.xxx"` littérale** dans le code applicatif. *Écart par rapport à la rédaction initiale* : les constantes sont utilisées dans les fichiers centraux (`circuitConge.ts`, `miseEnProduction.ts`, `rolesCibles.ts`) et pour toute écriture nouvelle ; les ≈ 130 occurrences littérales de `"pointage.xxx"` (9 clés **inchangées**) et les clés renommées des écrans restent des littéraux, car les convertir n'apportait aucune sécurité (les 9 clés ne changent pas) pour un risque de régression réel sur 45 fichiers. À la place, un **test de garde** (`pointagePermissions.test.ts`) échoue si une clé `"conges.*"` réapparaît où que ce soit dans le code, ou si une clé `"pointage.*"` littérale n'existe pas dans le catalogue (faute de frappe).

**1.3 Consommateurs de droits** :
- `rolesCibles.ts`, `seed.ts` (rôles, `permissionsCongePourCles`), `rolesDocumentation.ts` (`ORDRE_MODULES` perd `conges`), génération de `docs/roles-et-permissions.md` ;
- Délégations (D5) : `MODULES_DELEGABLES` **inchangé** ; les 4 clés de congés sont ajoutées à `PERMISSIONS_DECISION_NON_DELEGABLES` (`circuitDemande.ts`), la liste déjà lue par l'octroi, l'écran `/delegations`, `getSession()` et les notifications. Elles y figurent **en littéral** (et non importées de `pointagePermissions.ts`) pour qu'aucun fichier de la Trésorerie n'importe du Pointage ; un test vérifie que `PERMISSIONS_POINTAGE_NON_DELEGABLES` est inclus dans cette liste ;
- `getAccessibleModules` et `(dashboard)/page.tsx` : une seule carte « Pointage RH » (la logique d'adresse fusionne les deux cas actuels ; à ce lot, les routes de congés ne bougent pas encore) ; `/admin/modules`, `/admin/roles` (une seule section) ;
- `miseEnProduction.ts` : `verifierPermissionsConges` renommée et alignée (les 4 permissions de congé existent, rôles attendus, au moins un rôle porte `pointage.valider_conge`, au moins 2 comptes décideurs, avertissement si un responsable ne peut pas demander son propre congé) ;
- `congesPermissions.test.ts` : le test de synchronisation lit la **nouvelle** migration (`20261030090000` reste dans l'historique, intacte) ;
- exception Admin : `conges.soumettre` pour les rôles `estAdmin` devient `pointage.demander_conge` ; l'exception `pointage.reinitialiser` est inchangée.

**1.4 Ne change pas dans ce lot** : routes, écrans, noyau de circuit, noms de fichiers (hors `pointagePermissions.ts`), tâches, notifications, e-mails.

**Vérifications de sortie** :
- `vitest`, `tsc` (backend et frontend), `eslint`, `next build` verts ; nombre de tests ≥ lot 0.
- Migration appliquée **depuis zéro**, puis sur **une base reproduisant la production** (seed ancien, rôles personnalisés portant des droits des deux modules, délégations actives et révoquées, rôle `estAdmin` portant `pointage.reinitialiser`, congés dans tous les statuts), puis **rejouée sans effet** ; `prisma migrate diff` vide.
- Instantanés « avant / après » : **zéro différence** hors les 4 clés renommées.
- Recette sections A, B, M.

**Risques** : occurrence de clé oubliée (test de chaîne interdite + constantes + `tsc`) ; rôle portant les deux anciennes clés (garde de la migration) ; congés devenant délégables (D5).

---

### Lot 2 — Noyau commun du circuit et de l'absence · taille L · risque moyen

**Objectif** : une seule implémentation de la chaîne responsable → RH → DG, de la règle de jour ouvré et de l'absence autorisée ; les deux moteurs deviennent de fines couches au-dessus du noyau.

**2.1 Noyau `backend/src/pointageCircuit.ts`** (pur, sans accès base) : résolution du décideur d'une étape (raisons `SANS_SERVICE`, `SANS_RESPONSABLE`, `RESPONSABLE_INACTIF`, `EST_RESPONSABLE`), niveaux responsable / RH / DG, refus d'un acteur (jamais le demandeur, lecture sur le RÔLE), destinataires d'une étape, messages d'attente. Paramétré par la permission de l'étape RH (D3) et la constante de repli DG (D4).
- `justificationPointage.ts` et `circuitConge.ts` conservent **leurs statuts, transitions, libellés et messages** et délèguent la résolution au noyau. Leurs messages restent **mot pour mot identiques** (les tests les vérifient).
- Une seule fonction de lecture « comptes actifs dont le rôle porte la permission P » remplace `chargerComptesRH` (justifications) et son équivalent côté Congés.

**2.2 Jours ouvrés** : comparer `estJourNonOuvre` et `estJourOuvre`, écrire un test qui fixe leur règle commune (samedi, dimanche, `JourFerie`, bord de fuseau), puis ne garder **qu'une** implémentation (`pointageJoursOuvres.ts`). **Si les deux règles diffèrent réellement, on s'arrête et on tranche avant de continuer** (un écart serait un bug latent à signaler, pas à harmoniser en silence).

**2.3 Absence autorisée** : regrouper dans `pointageAbsence.ts` tout ce qui concerne `PlageAbsenceAutorisee` : `journeeCouverteParAbsence`, `utilisateursCouvertsParAbsence`, `etatPlageConge`, `etatCongeDuJour`, `syntheseCongesPeriode`, `libelleAbsenceAutorisee`, `dateDebutAbsences`. Une seule source pour la tâche des absences, « Présence du jour », « Mon équipe » et le reporting.

**2.4 Notifications et rappels** : un seul module d'envoi (`pointageNotifications.ts`) ; catégories (`RH`/`POINTAGE`) conservées ; la **réservation conditionnelle** des relances (`updateMany` sur le compteur attendu) et des rappels (`dernierRappelAt`) est conservée telle quelle, jamais réécrite.

**2.5 Indépendance de la Trésorerie** : `circuitReorientationDb.ts` n'importe plus rien du module Pointage ; il reçoit sa copie minimale de la lecture « comptes couverts par une absence autorisée », dans un fichier Trésorerie dédié (même démarche que Gestion Compta). Test d'indépendance (recette section I) : aucun import croisé.

**Vérifications de sortie** : toutes les suites existantes **sans modification de leurs attentes** ; tests du noyau ajoutés (chaque raison de saut d'étape, chaque refus, les trois niveaux) ; e2e `conges-couche-base.ts`, `conges-pointage.ts`, `conges-rappels.ts`, `pointage-decision-dg.mjs` ; recette sections D, E, F, I.

**Risques** : régression silencieuse d'un message ou d'un cas limite (tests inchangés) ; divergence de jours ouvrés (point d'arrêt en 2.2).

---

### Lot 3 — Renommage mécanique des fichiers de congés · taille S · risque faible

**Objectif** : tout le code du module est dans la famille `pointage*`.

- `git mv` sans changement de contenu puis correction des imports : `circuitConge.ts` → `pointageConge.ts`, `congesDb.ts` → `pointageCongeDb.ts`, `congesCalcul.ts` → `pointageCongeCalcul.ts`, `congesPasse.ts` → `pointageCongePasse.ts`, `congesRappels.ts` → `pointageCongeRappels.ts`, `congesVueEnsemble.ts` / `congesVueEnsembleDb.ts` → `pointageCongeVueEnsemble.ts` / `pointageCongeVueEnsembleDb.ts`, `lib/conges/*` → `lib/pointage/conges/*`, `lib/taches/rappelsConges.ts` (nom de tâche conservé). Les fichiers de `congesNotifications.ts` et `congesPointage.ts` ont été absorbés par le lot 2 (`pointageNotifications.ts`, `pointageAbsence.ts`).
- Les tests suivent leurs fichiers ; `backend/src/index.ts` réexporte sous les nouveaux noms.
- Les **fichiers du Pointage ne sont pas renommés** (D7). Les identifiants exportés ne sont pas renommés dans ce lot (diff purement mécanique, relisible avec `git diff -M`).

**Sortie** : `tsc`, `eslint`, `vitest` verts, nombre de tests identique ; `git log --follow` conserve l'historique.

---

### Lot 4 — Routes de congés sous `/pointage/conges` et redirections · taille M · risque moyen

**Objectif** : une seule arborescence `/pointage/**`, sans casser aucun lien existant. **Les adresses du Pointage ne bougent pas.**

- Déplacement des écrans de congés (`git mv`) de `(dashboard)/conges/**` vers `(dashboard)/pointage/conges/**` selon D6 ; le layout de congés est absorbé par le layout du module (chaque page **revérifie toujours elle-même** ses droits : aucune garde ne repose sur un layout seul).
- `next.config.ts` : `redirects()` permanentes pour les adresses qui changent (D6), chaîne de requête conservée. Un test automatisé les vérifie une par une.
- `cheminRetour.ts` : **`/pointage` est déjà accepté** ; on **conserve `/conges`** dans `PREFIXES_RETOUR_INTERNES` (anciens liens : connexion → chemin ancien accepté → redirection). La règle « Se souvenir de moi » cochée par défaut (chemins `/pointage/…`) est inchangée ; `cheminRetour.test.ts` couvre les anciens chemins `/conges/…`.
- `proxy.ts` : constat initial, aucune règle ne dépend du préfixe `/conges` ; à reconfirmer.
- Mise à jour des liens en dur vers `/conges/...` (≈ 10 fichiers : `nav.ts`, `lib/conges/notifier.ts`, `rappelsConges.ts`, `TopbarCalendar.tsx`, `congesVueEnsemble.ts`, page d'accueil, `revalidatePath`). **Centralisation** : `pointageRoutes.ts` fournit toutes les adresses du module ; plus aucune adresse `/conges…` écrite à la main hors redirections et tests.
- API : `/api/conges/export` → `/api/pointage/conges/export` (le bouton d'export pointe la nouvelle adresse ; l'ancienne redirige).
- **Le QR code n'est pas touché** : `/pointage/qr` reste l'adresse du QR imprimé.

**Vérifications de sortie** : recette sections H, C, E ; e2e de congés adaptés ; contrôle qu'aucune adresse `/conges` ne reste en dur.

**Risques** : lien d'e-mail ancien après connexion (couvert par `cheminRetour`) ; boucle de redirection ; chaîne de requête perdue ; route d'export non redirigée pour un onglet resté ouvert.

---

### Lot 5 — Navigation, accueil, file « À décider » unifiée · taille M · risque moyen

**Objectif** : l'utilisateur ne voit plus deux modules.

- **Menu** (`nav.ts`) : la branche « Pointage de Présence » (clé `pointage`) accueille les entrées de congés ; la branche « Congés » disparaît. Entrées : Pointer · Mon historique · Mes congés · Nouvelle demande de congé · **À décider** (compteur unique = justifications + congés que ce compte peut décider maintenant) · Mon équipe · Toutes les demandes de congé · Saisir un congé · Boîte à outils RH. Chaque entrée conserve **exactement** sa condition d'affichage actuelle ; seule la présentation est regroupée. `NavFlags` : `hasPointageAccess` et `congesNav` fusionnent. La règle « un responsable de service sans permission garde la branche » est conservée.
- **File unifiée** `/pointage/a-decider` : deux sections (Justifications, Congés), chacune alimentée par sa fonction de lecture **existante** (aucune règle de visibilité modifiée) ; compteur global = somme ; une section vide est masquée.
- **Carte d'accueil** : une seule carte ; adresse de destination recalculée (premier écran utile).
- **« Mon équipe »** : la carte « Congés à décider » pointe la file unifiée.
- **« Mon historique »** : ajout des jours de congé de l'agent (lecture seule, via `etatCongeDuJour`) ; aucun calcul nouveau.
- **Calendrier de la barre supérieure** (`TopbarCalendar`) : liens vers les nouvelles adresses.

**Vérifications de sortie** : recette sections C, G, O ; `mon-equipe.mjs`, `conges-recette.mjs` adaptés.

---

### Lot 6 — Tâches planifiées, réinitialisation, journal, documentation · taille M · risque moyen

- **Tâches** : libellés du moniteur inchangés ; `RELANCES_JUSTIFICATION`, `ABSENCES`, `PURGE`, `RAPPELS_CONGES` s'exécutent aux mêmes créneaux et alimentent le même journal technique ; liens de leurs notifications vers les adresses finales. Routes `cron` inchangées.
- **Réinitialisation** : `reinitialisationClassification.ts` (aucun modèle n'a changé : le test de classement reste vert), `reinitialisation.ts`, `reinitialisationPointage.ts` : permission `pointage.reinitialiser` **inchangée**, garde « refusée dès qu'une `DemandeConge` existe » **conservée à l'identique**.
- **Suppression de compte** (`supprimerUtilisateurAction`) : inchangée ; vérifiée.
- **Mise en service / vérification** : `verifier-mise-en-production.ts` et `docs/mise-en-production.md` : une seule section « Pointage & Congés ».
- **Documentation** : `CLAUDE.md` (sections Pointage et Congés fusionnées), `docs/GUIDE_FONCTIONNEL_POINTAGE.md`, `docs/POINTAGE_ARCHITECTURE.md`, `docs/GUIDE_CONGES_RH.md` (adresses et menu), `docs/roles-et-permissions.md` régénéré (`npx tsx prisma/generer-doc-roles.ts`, vérifié par son test).

**Vérifications de sortie** : recette sections J, K, L ; `reinitialisation-pointage.mjs`, `purge-pointage-absences.ts`, `cloture-initiale.mjs`.

---

### Lot 7 — Recette complète, correctifs, clôture · taille M · risque faible

- Exécution **intégrale** de [RECETTE_FUSION_MODULE_RH.md](RECETTE_FUSION_MODULE_RH.md) sur base jetable (automatisée + manuelle), puis **répétition générale** sur une base reproduisant la production.
- Non-régression des autres modules (section N) : Trésorerie (scripts `lot-*`), Gestion Compta (`compta-*`), FeedbackApp.
- Correction des écarts (un commit par écart, jamais d'assouplissement d'un test).
- Mise à jour finale de `CLAUDE.md` (état « fusion livrée », date, chiffres de la recette) et signature de la recette.
- **Décision GO / NO-GO de déploiement** (critères en tête de la recette).

## 5. Ordre d'exécution

```
Lot 0 ─► Lot 1 ─► Lot 2 ─► Lot 3 ─► Lot 4 ─► Lot 5 ─► Lot 6 ─► Lot 7 ─► déploiement
 (filet)  (droits) (noyau)  (noms)   (routes)  (menu)   (tâches,   (recette
                                                         docs)      et GO)
```

Les lots 2 et 3 peuvent être permutés ; le lot 4 suit le lot 3 (les déplacements se font sur les noms définitifs) ; le lot 5 dépend du lot 4.

## 6. Fichiers et zones touchés (inventaire de départ)

| Zone | Fichiers principaux |
|---|---|
| Droits et module | `backend/src/rolesCibles.ts`, `congesPermissions.ts` (remplacé par `pointagePermissions.ts`), `rolesDocumentation.ts`, `backend/prisma/seed.ts`, nouvelle migration, `miseEnProduction.ts`, `delegations/actions.ts` et `page.tsx` |
| Noyau et moteurs | `justificationPointage.ts`, `circuitConge.ts`, `congesPointage.ts`, `congesCalcul.ts`, `pointage-utils.ts`, `absencesDebut.ts`, `equipe.ts`, `congesRappels.ts`, `congesNotifications.ts` |
| Base | `congesDb.ts`, `congesVueEnsembleDb.ts`, `lib/justificationsPointage.ts`, `lib/presenceJour.ts`, `lib/equipe.ts`, `pointageReporting.ts` |
| Indépendance | `circuitReorientationDb.ts` (Trésorerie) |
| Frontend | `(dashboard)/conges/**` (déplacé), `(dashboard)/pointage/justifications/**` (absorbé par la file unifiée), `components/layout/nav.ts`, `(dashboard)/page.tsx`, `lib/topbarAlerts.ts`, `components/layout/TopbarCalendar.tsx`, `next.config.ts`, `proxy.ts` (contrôle) |
| Liens et sessions | `backend/src/cheminRetour.ts`, `lib/taches/*`, `lib/conges/notifier.ts` |
| Réinitialisation | `reinitialisation.ts`, `reinitialisationClassification.ts`, `reinitialisationPointage.ts` |
| Tests | ≈ 25 fichiers de tests backend concernés (sur 120), 15 scripts e2e à relancer |
| Documentation | `CLAUDE.md`, 3 guides `docs/`, `docs/roles-et-permissions.md` (généré), `docs/mise-en-production.md` |

## 7. Déploiement et retour arrière

**Ordre** (le service `init` applique `prisma migrate deploy` avant le démarrage de l'application) :
1. Sauvegarde de la base (procédure de `docs/mise-en-production.md`).
2. Déployer hors des pics de pointage (arrivées le matin, départs en fin de journée).
3. La migration renomme les 4 clés de congés **avant** que le nouveau code ne démarre ; le nouveau code ne connaît que les nouvelles clés. **Ne jamais démarrer l'ancien code sur la base migrée.** Comme les 9 permissions `pointage.*` ne changent pas, le Pointage en service n'est pas exposé à une fenêtre d'incohérence ; seule la fonction Congés (jamais déployée) l'est.
4. Exécuter `verifier-mise-en-production.ts` (lecture seule), puis le parcours de fumée de la recette (section P).
5. Les sessions en cours restent valides : les permissions sont recalculées depuis la base à chaque requête.

**Retour arrière** :
- *Avant déploiement* : abandon de la branche (aucune donnée modifiée hors base jetable).
- *Après déploiement* : redéployer l'ancienne image **et** exécuter le script inverse de la migration (4 clés d'origine, module `conges` recréé, permissions replacées) ; sinon restauration de la sauvegarde. Le script inverse est écrit **et testé** au lot 1 (recette P3).
- Les données métier ne sont jamais modifiées ; le retour arrière ne touche que `Module` et `Permission`.

## 8. Risques principaux

| # | Risque | Gravité | Parade |
|---|---|---|---|
| R1 | Anciens liens `/conges/**` cassés (e-mails, notifications stockées, favoris) | Moyenne | Redirections permanentes conservées et testées une à une ; `cheminRetour` accepte l'ancien préfixe. **Le QR imprimé n'est plus concerné** |
| R2 | Occurrence de clé de permission oubliée → accès refusé ou ouvert à tort | Élevée | Constantes uniques, test de chaîne interdite, `tsc`, comparaison d'instantanés des droits |
| R3 | Congés devenant délégables par effet de bord | Moyenne | Liste explicite `PERMISSIONS_POINTAGE_NON_DELEGABLES` + test (D5) |
| R4 | Régression d'un cas limite des circuits en mutualisant | Moyenne | Tests existants conservés sans modification, scénarios e2e, messages identiques mot pour mot |
| R5 | Écart caché entre les deux règles de jours ouvrés | Moyenne | Test comparatif du lot 2.2 avec arrêt de décision |
| R6 | Rôle personnalisé portant des permissions des deux anciens modules | Faible | Garde de la migration, instantané des droits, revue des rôles réels avant déploiement |
| R7 | Dépendance résiduelle Trésorerie ↔ Pointage | Faible | Lot 2.5, test d'indépendance, exception unique documentée (D4) |
| R8 | Pic d'usage au déploiement | Faible | Fenêtre hors pics ; migration courte (4 `UPDATE` et un `DELETE` de module vide) |

## 9. Reste à fournir

1. Une **base de recette représentative de la production** (rôles et délégations réels) pour la répétition générale du lot 7. À défaut, la reproduction fidèle décrite au lot 1.
2. Toute objection sur les décisions D1 à D7 **avant** le début du lot 1 ; passé ce point, elles sont considérées comme figées.

## 10. État d'avancement et constats (mis à jour le 2026-12-17)

### Lot 0 — réalisé
Base de référence relevée (tests, scripts e2e, instantané des droits, performance) : [e2e/reference-fusion/README.md](../e2e/reference-fusion/README.md) et recette § 1.

### Lot 1 — réalisé : une seule table de droits
- Migration `20261217090000_fusion_conges_dans_pointage` (4 `UPDATE` de clé et de module, suppression du module `conges` vidé ; garde de collision ; script inverse en commentaire, **exécuté et vérifié**).
- `pointagePermissions.ts` (source unique), `rolesCibles.ts`, seed, document des rôles régénéré, thème `Pointage` de `/admin/roles` (les groupes de congés suivent ceux du pointage), carte d'accueil unique, `miseEnProduction.ts`.
- Vérifié sur une base « type production » (rôles personnalisés portant des droits des deux modules, 3 délégations dont une révoquée, pointages, justifications dans 4 états, corrections, absences, jours fériés, 6 congés dans tous les statuts, plages définitives et provisoires) : **migration par `prisma migrate deploy`, zéro permission gagnée ou perdue, zéro délégation modifiée, empreintes MD5 des 8 tables métier identiques**, rejeu sans effet, `migrate diff` vide, retour arrière sans différence puis migration rejouable. Script de préparation de cette base : `e2e/reference-fusion/preparer-base-production.ts`.

### Anomalie préexistante `pointage.gerer_jours_feries` — RÉSOLUE (2026-12-17, décision de l'utilisateur : « créer la permission »)
Le constat : l'écran réellement utilisé (`pointage/rh/calendrier`) vérifiait `pointage.voir_dashboard_rh`, et un ancien dossier (`pointage/rh/jours-feries`, code mort : sa page redirige vers le calendrier) citait `pointage.gerer_jours_feries`, qui n'existait ni au seed ni dans une migration.
- Permission créée (module `pointage`, « Gérer le calendrier des jours fériés »), migration `20261217100000_pointage_gerer_jours_feries` (idempotente, retour arrière en commentaire) : donnée **par permission sœur** aux rôles qui portent `pointage.voir_dashboard_rh` (donc **RH et DG** : personne ne perd le droit qu'il avait de fait), **jamais** à un rôle `estAdmin`. Les actions `ajouterJoursFeriesBatch` / `supprimerJourFerie` la vérifient ; l'écran passe en lecture seule (boutons grisés, bandeau) sans elle. Code mort retiré.
- **À confirmer par le DG** : le DG porte `pointage.voir_dashboard_rh` (lecture), donc il reçoit aussi cette permission d'écriture, comme il pouvait déjà modifier le calendrier avant. Pour la lui retirer : décocher la case dans `/admin/roles` (aucun code à changer).
- Vérifié sur la base « type production » : DG et RH reçoivent la permission, aucun rôle Admin, rejeu sans effet, `migrate diff` vide, instantané des droits identique.

### Lot 2 — réalisé : un noyau commun (2026-12-17)
- **2.1 `pointageCircuit.ts`** (pur, sans import) : la chaîne responsable → RH → DG, une seule fois (`resoudreEtapeResponsableRh`, `resoudreNiveauRH`, `refusActeurSurDecideur`, `comptesDuNiveau`, constante unique `PERMISSION_DG_REPLI` = décision D4, exception documentée : un seul littéral `treso.decider_dg`, vérifié par test). `justificationPointage.ts` et `circuitConge.ts` lui délèguent **et gardent leurs statuts, transitions, libellés et messages mot pour mot** : leurs suites de tests sont inchangées et vertes. `pointageCircuitDb.ts` : UNE fonction `comptesActifsAvecPermission` (remplace `chargerComptesRH` et son équivalent des congés). Le test prouve que les deux moteurs rendent le même décideur pour 7 situations (service normal, sans service, sans responsable, responsable inactif, demandeur responsable avec / sans autre RH…).
- **2.2 Jours ouvrés — point d'arrêt levé, aucune divergence** : il n'y a jamais eu deux règles, `estJourOuvre` (congés) appelait déjà `estJourNonOuvre` (pointage). La règle vit désormais dans `pointageJoursOuvres.ts` ; un test fixe les deux entrées (`Date` et jour civil) sur les 366 jours de 2028 avec fériés. **Risque latent signalé, non modifié** : les fériés viennent d'une colonne `DATE` (minuit UTC) comparée sur les composantes locales, exact tant que le serveur est à l'heure d'Abidjan (UTC+0, production) ; sur un serveur à décalage négatif, un férié lu en base serait compris comme la veille (le chemin des congés convertit, lui, en jour civil UTC).
- **2.3 `pointageAbsence.ts`** : la source unique de l'absence autorisée (`journeeCouverteParAbsence`, `utilisateursCouvertsParAbsence`, états de plage de congé, libellé, synthèse de période, `dateDebutAbsences`) ; `congesPointage.ts`, `absencesDebut.ts` et deux fonctions de `pointage-utils.ts` y sont absorbés (`git mv`, historique conservé). Les tests suivent leurs fonctions (seuls des chemins d'import ont changé, aucune attente).
- **2.4 Notifications** : `congesNotifications.ts` → `pointageNotifications.ts` ; le routage vers le décideur (compte désigné ou porteurs d'une permission), qui existait en double (action du collaborateur et tâche de relances), est dans `notifierDecideurJustification`. Les réservations conditionnelles des relances (`updateMany` sur le compteur) et des rappels (`dernierRappelAt`) ne sont **pas touchées**. **Écart au plan** : un seul module d'ENVOI pour tout (justifications, congés, rappels) n'a pas été fait : les trois envois ont des contenus et des cadences différents, et les fusionner aurait réécrit du code d'envoi sans bénéfice ; seul le doublon réel (le routage) est supprimé.
- **2.5 Indépendance de la Trésorerie** : `circuitReorientationDb.ts` n'importe plus rien du Pointage ; sa copie minimale vit dans `circuitReorientationAbsence.ts`, comparée à la règle d'origine par un test (≈ 130 cas) ; un test d'indépendance interdit tout import croisé Trésorerie ↔ Pointage dans `backend/src`.

### Lot 3 — réalisé : renommage mécanique des fichiers de congés (2026-12-17)
- `git mv` sans changement de contenu, puis correction des imports : `circuitConge` → `pointageConge`, `congesDb` → `pointageCongeDb`, `congesCalcul` → `pointageCongeCalcul`, `congesPasse` → `pointageCongePasse`, `congesRappels` → `pointageCongeRappels`, `congesVueEnsemble` / `congesVueEnsembleDb` → `pointageCongeVueEnsemble` / `…Db` (tests compris), et `frontend/src/lib/conges/*` → `frontend/src/lib/pointage/conges/*`. Git détecte tous les renommages (historique conservé avec `--follow`) ; le diff de contenu se limite à des chemins d'import et à quelques commentaires.
- Hors périmètre, volontairement : les identifiants exportés ne sont pas renommés (diff purement mécanique) ; `lib/taches/rappelsConges.ts` garde son nom (nom de tâche conservé) ; les écrans (`app/(dashboard)/conges/**`), `components/conges/` et `api/conges/` ne bougent qu'au lot 4 (routes).
- Mêmes résultats qu'avant le renommage : 126 fichiers de tests et **2 066 tests** (identique), `tsc` et `eslint` à 0, `next build` OK, e2e `conges-recette` 48/48, `pointage-decision-dg` 18/18, `mon-equipe` 21/21, `conges-couche-base` 65, `conges-vue-ensemble` 6, `conges-pointage` 16, `conges-rappels` 8/8. Les passages historiques de CLAUDE.md gardent les anciens noms (une note le dit).

### Lot 4 — réalisé : une seule arborescence /pointage/** (2026-12-17)
- **Déplacements (`git mv`)** : `(dashboard)/conges/**` → `(dashboard)/pointage/conges/**` (7 écrans, actions, formulaire, sous-navigation) et `api/conges/export` → `api/pointage/conges/export`. Les adresses du Pointage ne bougent pas (le QR imprimé, `/pointage/qr`, reste valable : testé).
- **`backend/src/pointageRoutes.ts`** (pur, réexporté par `backend/client`) : `ROUTES_CONGES`, `routeConge(id)`, `routeCongeModifier(id)`, `routeCongesToutes(query)`, `routeExportConges(query)`. Les ~20 adresses écrites à la main (menu, accueil, notifications, rappels, calendrier de la barre supérieure, `revalidatePath`, redirections, liens, export) l'utilisent ; un test échoue si une chaîne `/conges…` ou `/api/conges…` réapparaît dans le code.
- **Redirections permanentes (308)** : `frontend/redirections-pointage.mjs` (lu par `next.config.ts`) : `/conges/:path*` → `/pointage/conges/:path*` (couvre `/conges`, `/nouvelle`, `/a-decider`, `/toutes`, `/saisie-rh`, `/<id>`, `/<id>/modifier`) et `/api/conges/export` → `/api/pointage/conges/export`. Chaîne de requête conservée (vérifiée en vrai), aucune boucle, adresses du Pointage non redirigées. Conservées indéfiniment. Tests : `pointageRoutes.test.ts` (une redirection par adresse) et `e2e/pointage-redirections.mjs` (17 contrôles réels).
- **Retour après connexion** : `/conges` ajouté à `PREFIXES_RETOUR_INTERNES` (**il n'y était pas** : l'ancien lien d'un e-mail ouvert sans session retombait sur l'accueil). Vérifié : ancien lien → /login avec la NOUVELLE adresse en retour → page demandée après connexion. Un préfixe voisin (`/congesx`) reste refusé.
- **Écarts au plan** : (1) la file de décision reste `/pointage/conges/a-decider` pour l'instant : la file UNIFIÉE `/pointage/a-decider` (et la redirection de `/pointage/justifications`) arrivent avec le lot 5, qui en a besoin pour exister ; (2) le layout de congés n'est pas fusionné dans celui du Pointage, il reste un layout imbriqué sous `pointage/conges/` (même garde, même sous-navigation) : la fusion des menus est le lot 5 ; (3) `proxy.ts` : aucune règle ne dépend de `/conges` (reconfirmé) ; une redirection de `next.config` passe avant l'authentification, un visiteur sans session est donc d'abord redirigé puis envoyé à /login.
- Vérifié : 127 fichiers et 2 081 tests, `tsc`/`eslint` à 0, `next build` (les 7 écrans et l'export sous `/pointage`), e2e adaptés aux nouvelles adresses (`conges-recette` 48/48, `conges-rappels` 8/8 avec les liens de notification `/pointage/conges/<id>`).

### Lot 5 — réalisé : l'utilisateur ne voit plus qu'un module (2026-12-17)
- **Menu** (`nav.ts`) : la branche « Congés » disparaît ; ses entrées rejoignent « Pointage de Présence » : Pointer · Mon historique · Mes congés · Nouvelle demande de congé · **À décider** · Mon équipe · Toutes les demandes de congé · Saisir un congé · groupe RH. **Chaque entrée garde exactement sa condition d'affichage d'avant** (`congesNav.soumettre`, `.toutes`, `.saisieRH`…). La branche est conservée pour un compte qui n'a que des droits de congés ou qui est seulement responsable de service. `hasPointageAccess` et `congesNav` restent deux entrées distinctes de `NavFlags` (écart au plan : seule la présentation est regroupée, le calcul des droits n'est pas touché).
- **File unifiée `/pointage/a-decider`** (ex-`/pointage/justifications`, `git mv`) : deux sections, **Justifications** (`chargerJustificationsDecideur`, onglet « traitées » conservé) et **Congés** (`chargerFileDecisionConges`), chacune alimentée par sa fonction d'origine, **aucune règle de visibilité modifiée** (accès = décideur de justifications OU décideur de congés). Une section vide est masquée ; compteur du menu = justifications + congés. Redirections permanentes : `/pointage/justifications`, `/pointage/conges/a-decider` et `/conges/a-decider` → `/pointage/a-decider` (chaîne de requête conservée, par exemple `?onglet=traitees`). Les nouvelles notifications de justification pointent la file unifiée.
- **Conséquence connue** : le DG, responsable du service « Direction DG », garde l'entrée « À décider » même quand sa file de justifications est vide (elle existait déjà pour ses congés) ; l'ancienne nuance « menu Justifications absent tant que la file du DG est vide » est donc portée par la SECTION (masquée), plus par le menu. Test adapté (`pointage-decision-dg.mjs`).
- **Carte d'accueil** : déjà unique depuis le lot 1 (adresse = premier écran utile) ; « Mon équipe » : les deux cartes (justifications, congés à décider) pointent la file unifiée ; **calendrier de la barre supérieure** : liens déjà sur les nouvelles adresses (lot 4).
- **« Mon historique »** : section « Mes congés » en lecture seule (une ligne par demande, état « En congé » / « en attente » / « non compté absent », lien vers la demande, nombre de jours ouvrés en congé), **sans calcul nouveau** (`etatCongeDuJour`, `syntheseCongesPeriode`) ; période des filtres, sinon année en cours.
- Vérifié : `pointageRoutes.test.ts` (une redirection par ancienne adresse), nouveau `e2e/pointage-a-decider.mjs` (17 contrôles réels : une entrée de menu, compteur 2 puis 1, deux sections, section vide masquée, anciennes adresses redirigées, collaborateur sans accès, jours de congé dans l'historique), série e2e complète adaptée.

### Lot 6 — réalisé : tâches, réinitialisation, vérification de mise en service, documentation (2026-12-17)
- **Tâches planifiées** : constat sans modification (libellés, créneaux, routes cron et liens déjà sur les adresses finales ; `RAPPELS_CONGES` lundi-vendredi 08:30 inchangée).
- **Réinitialisation** : `reinitialisationClassification.ts`, `reinitialisation.ts`, `reinitialisationPointage.ts` inchangés ; la garde « purge du Pointage refusée dès qu'une `DemandeConge` existe » est intacte. `supprimerUtilisateurAction` compte déjà les 5 relations de `DemandeConge`.
- **Vérification avant mise en service** (`verifier-mise-en-production.ts`, `miseEnProduction.ts`) : les points de congés sont rangés dans une seule famille « Pointage & Congés — … » ; nouveau point `pointage-jours-feries` (`verifierPermissionJoursFeries` : À CORRIGER si la permission est absente du catalogue, avertissement si aucun rôle ne la porte). 3 tests ajoutés.
- **Documentation** : CLAUDE.md (congés = section 21 du module Pointage, renvois corrigés), `GUIDE_FONCTIONNEL_POINTAGE.md`, `POINTAGE_ARCHITECTURE.md` (14 permissions, §9 bis « Congés et noyau commun »), `GUIDE_CONGES_RH.md`, `mise-en-production.md` (section unique « Pointage & Congés », clés `pointage.*_conge`, jours fériés). `roles-et-permissions.md` régénéré : inchangé.
- **Vérifié** : vitest backend 127 fichiers / 2 086 tests, tsc et eslint 0, `next build` OK ; e2e : conges-recette 48/48, purge-pointage-absences 4 OK, reinitialisation-pointage 43/43, pointage-jours-feries 12/12, pointage-a-decider 17/17, cloture-initiale 18/18, planificateur-journal 28/28, planificateur-retard 4/4. Le script de vérification exécuté sur une base seedée donne la sortie groupée attendue.
- **À faire au lot 7** : `e2e/lot-n.mjs` (réinitialisation globale) n'a pas été rejoué (il exige son propre PostgreSQL sur le port 55497, réservé par Windows sur ce poste) ; à lancer avec une base adaptée.

### Lot 7 — réalisé : recette complète (2026-12-18)
- **Exécutée** : [RECETTE_FUSION_MODULE_RH.md](RECETTE_FUSION_MODULE_RH.md) renseignée cas par cas (154 cas) ; base de référence, registre des écarts, performance, bilan et avis de l'exécutant technique y figurent. Cas ★ : **50 / 55** ; autres : **71 / 99** ; les cas restants sont des cas manuels à dérouler à l'écran ou des contrôles après déploiement.
- **Nouveaux outils** (committés) : `e2e/reference-fusion/repetition-generale.sh` (migration sur une base « type production » : instantané avant/après, rejeu, dérive, garde de collision, module inactif, sauvegarde/restauration, retour arrière réel — 24/24, sans Docker), `e2e/pointage-fusion-acces.mjs` (92/92), `e2e/pointage-fusion-liens.mjs` (41/41 : QR, liens anciens, redirections, session ouverte pendant la migration).
- **Résultats** : vitest 2 086 (127 fichiers), tsc / eslint 0, `next build` 141 routes ; les 14 scripts du Pointage et des Congés identiques à la base de référence (decision-dg 19 au lieu de 18 : contrôle ajouté au lot 5) ; Trésorerie `lot-c` 55, `lot-j` 87, `lot-k` 101, `lot-l` 91, `lot-m` 89, `lot-n` 69 ; Compta 95 ; FeedbackApp OK ; **`lot-g` 59/60** (écart E-2, étranger à la fusion).
- **Écarts** (registre de la recette) : E-1 un script dépend de l'heure, E-2 `lot-g`, E-3 deux attentes inexactes du document de recette, E-4 chaînes de permission sœur, E-5 trois scripts exécutés par copie temporaire (Docker / port réservé), E-6 141 routes au lieu de 142. **Aucun test existant n'a été assoupli.**
- **Code applicatif** : aucune modification dans ce lot (seulement des scripts de recette et le document) — aucun écart n'a exigé de correctif.
- **Ouvert** : B3 et M2 (manuels), N1 (décision sur E-2), P1 (image Docker en pré-production), P5 et P6 (après déploiement). Rien n'est déployé.

### Constat historique (lot 1, désormais résolu ci-dessus)
Avant le lot 2 : `pointage.gerer_jours_feries` était contrôlée par du code mort et n'existait nulle part ; personne ne pouvait gérer les jours fériés par l'écran selon l'ancien libellé. En réalité l'écran utilisé acceptait `pointage.voir_dashboard_rh`.
