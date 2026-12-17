# Base de référence — fusion des Congés dans le module Pointage (lot 0)

Relevée le **2026-12-17**, branche `thierry-kouame`, **avant tout changement de code applicatif**. Les chiffres sont recopiés dans
[docs/RECETTE_FUSION_MODULE_RH.md](../../docs/RECETTE_FUSION_MODULE_RH.md) § 1 ; le plan est dans
[docs/PLAN_FUSION_MODULE_RH.md](../../docs/PLAN_FUSION_MODULE_RH.md).

## Contenu

| Fichier | Rôle |
|---|---|
| `instantane-seed-avant.json` | Instantané des 13 permissions Pointage + Congés, rôle par rôle, délégations, comptes par rôle, comptes et empreintes MD5 des 8 tables métier, d'une base **migrée et seedée** (aucune donnée métier). Sans donnée personnelle. |
| `base-natif.sh` | Base PostgreSQL jetable **sans Docker** (instance séparée, base modèle, copie neuve par script) et `next start` sur le port 3100. |

Instantané : `backend/prisma/instantane-droits-rh.ts` (lecture seule, transaction `READ ONLY`) ; logique de comparaison et tests :
`backend/src/instantaneDroitsRh.ts`, `instantaneDroitsRh.test.ts`.

```bash
cd backend
npx tsx prisma/instantane-droits-rh.ts --sortie apres.json                                  # DATABASE_URL = base à relever
npx tsx prisma/instantane-droits-rh.ts --comparer ../e2e/reference-fusion/instantane-seed-avant.json apres.json
# code de sortie 0 : aucune permission gagnée ou perdue, aucune délégation ni donnée métier modifiée ;
# les changements attendus (4 clés de congés renommées, module `conges` supprimé) sont listés à part, sans faire échouer.
```

L'instantané « avant » d'une base **type production** (rôles personnalisés, délégations, congés dans tous les statuts) reste à prendre au
lot 1, sur la base de répétition : la base seedée n'a ni délégation ni donnée métier.

## Rejouer la série (machine Windows, sans Docker)

```bash
npm i --no-save playwright                       # racine ; à retirer ensuite : npm uninstall --no-save playwright
npm run build                                    # `next build` est un prérequis
bash e2e/reference-fusion/base-natif.sh demarrer # une fois : instance + modèle (migrations + seed)
export E2E_DATABASE_URL="postgresql://postgres:pw@localhost:56500/e2e" E2E_BASE_URL="http://localhost:3100" \
       E2E_CHROMIUM="C:/Program Files/Google/Chrome/Application/chrome.exe"
bash e2e/reference-fusion/base-natif.sh neuve    # AVANT CHAQUE SCRIPT ; `neuve true` pour planificateur-journal et cloture-initiale
node e2e/conges-recette.mjs                      # 48/48
```

Scripts sans navigateur (base propre à chacun, copiée du modèle, nom contenant `jetable`, `e2e` ou `conges`) :
`DATABASE_URL=…/conges_jetable_1?schema=public npx tsx e2e/conges-couche-base.ts` (`conges-vue-ensemble.ts` idem ; `conges-pointage.ts` et
`conges-rappels.ts` depuis `frontend/` avec `../e2e/…`).

## Résultats

| Contrôle | Résultat |
|---|---|
| `vitest` | 122 fichiers, **2 015** réussis, 3 « todo », 0 échec (123 fichiers et 2 025 avec le test ajouté au lot 0) |
| `tsc` backend / frontend, `eslint` backend / frontend | 0 erreur |
| `next build` | 142 routes (manifeste) : 21 sous `/pointage`, 7 sous `/conges`, 5 API `pointage`/`conges`/`cron` |
| `conges-recette.mjs` | 48/48 |
| `pointage-lot3bis.mjs` · `pointage-decision-dg.mjs` · `mon-equipe.mjs` | 22/22 · 18/18 · 21/21 |
| `reinitialisation-pointage.mjs` · `cloture-initiale.mjs` · `session-glissante.mjs` | 43/43 · 18/18 · 9/9 |
| `planificateur-journal.mjs` · `planificateur-retard.mjs` | 28/28 · 4/4 |
| `conges-couche-base.ts` · `conges-vue-ensemble.ts` · `conges-pointage.ts` · `conges-rappels.ts` | 65/65 · 6/6 · 16/16 · 8/8 |
| `conges-migration-admin.sh` (version sans Docker) · `purge-pointage-absences.ts` | 8/8 · 4/4 |

Performance (base de volume : 4 000 demandes, 30 000 pointages ; médianes de trois passages) : voir la recette § 1.4.

## Pièges rencontrés (à connaître pour les lots suivants)

1. **Une base neuve par script.** Enchaînés sur la même base, `pointage-lot3bis.mjs` (22 attendus) et `mon-equipe.mjs` (21 attendus) échouent
   (un bouton absent ; 3 retards au lieu de 2) : les scripts précédents laissent des pointages au même compte. Ce n'est pas un défaut de l'application.
2. **`planificateur-journal.mjs`** : sans `SMTP_HOST=127.0.0.1 SMTP_PORT=1 SMTP_USER=x SMTP_PASS=y` (fait par `neuve true`), `SMTP_ECHEC` n'est jamais journalisé.
   De plus, sa boucle d'attente (« 3 tâches distinctes ») est devenue trop courte depuis l'ajout des tâches Gestion Compta : sur un serveur tout juste démarré,
   `ABSENCES` et `PURGE` peuvent ne pas être encore écrites (faux KO). Défaut du script, à corriger dans le script (attendre les 7 tâches).
3. **Chromium de Playwright** : `reinitialisation-pointage.mjs`, `planificateur-*.mjs` et `cloture-initiale.mjs` ne lisent pas `E2E_CHROMIUM`. Sans le navigateur téléchargé
   (`npx playwright install chromium`, bloqué sur le réseau de la machine de référence), précharger Chrome :
   `node --import file:///…/chrome-par-defaut.mjs e2e/<script>.mjs` avec un fichier qui enveloppe `chromium.launch` (3 lignes).
4. **`purge-pointage-absences.ts`** exige une demande de congé : le lancer **sur la base laissée par `conges-recette.mjs`** (son en-tête cite un ancien script `conges-integration.mjs` qui n'existe plus).
5. **`conges-migration-admin.sh`** appelle `docker exec pg-e2e` : sans Docker, en rejouer une copie dont les appels `psql` visent l'instance native.
6. **`perf-navigation.mjs`** (et `perf-donnees.ts`) codent le port `55497`, réservé par Windows sur la machine de référence, et lancent `npx` sans shell
   (inopérant sous Windows) : une copie temporaire avec le port changé et `shell: true` a servi, puis a été supprimée. Le script n'arrête pas son serveur sous Windows
   (`process.kill(-pid)`) : arrêter le port 3102 à la main.
7. **Ports** : `55497` / `55498` peuvent être réservés (`netsh int ipv4 show excludedportrange protocol=tcp`) ; `base-natif.sh` utilise `56500`.
8. **Base de développement** (lecture seule, hors dépôt) : 3 rôles « Encaissements – … » sans compte y existent encore, ce qui indique que la migration
   `20261216090000_retrait_module_encaissements` n'y est pas appliquée ; le rôle Admin y porte 3 permissions Pointage ; aucune délégation Pointage / Congés.
   Aucune écriture n'a été faite sur cette base.
