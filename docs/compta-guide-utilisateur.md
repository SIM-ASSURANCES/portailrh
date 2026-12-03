# Gestion Compta — guide utilisateur

Une page par profil. Tout se fait dans le menu **Gestion Compta** du portail. Si un bouton manque ou est grisé, la raison est écrite à côté ; sinon, votre rôle ne le permet pas.

**Trois règles valables pour tous**

1. Une prime n'est **payée** que lorsqu'un rattachement est **validé**. Une proposition ou une confirmation ne suffit pas.
2. **Rien ne s'efface.** Une erreur se corrige par une annulation ou une nouvelle écriture, avec un motif.
3. Un mois **clôturé** ne se rouvre pas, et tous les mois antérieurs sont fermés avec lui.

---

## Responsable Finances, Comptabilité et RH (RFCRH)

**Chaque jour**
- **Rattachements** : **Lancer le rapprochement** après les imports, lire les propositions « À valider », vérifier la preuve, **Valider** ou **Rejeter** (motif obligatoire). Vous ne validez jamais un rattachement que vous avez confirmé.
- Les sommes qui ne sont pas des primes (frais de carte, remboursement reçu…) : **Classer « pas une prime »** avec un motif.
- **Encaissements** : un chèque revenu impayé se marque **impayé** avec un motif.

**Chaque semaine**
- **Contrôle hebdomadaire** : encaissements sans contrat, contrats déclarés payés sans encaissement, écarts de commission avec les conventions (**Marquer traitée**, avec un motif).
- **Anomalies** : examiner les détections (doubles paiements possibles, remises non retrouvées…) et les marquer traitées avec un motif.
- **Partenaires** : vérifier ce qui est payable, **Enregistrer le règlement** (moyen et référence). On ne règle jamais plus que le payable. Une **compensation** entre deux natures demande un motif.

**Chaque mois**
- **Taxe sur les contrats** : traiter la liste « Taux manquant », **Recalculer les taxes manquantes**, contrôler le calcul et l'état par taux, **Déclarer le mois** (les lignes sont alors figées), puis **Enregistrer le paiement** et la quittance avant le jour limite (le 20).
- **Relevés des partenaires** : les produire depuis la fiche de chaque partenaire.
- **Clôture du mois** : traiter les tâches affichées (une tâche bloquante empêche la clôture), puis **Clôturer**. C'est définitif.
- **Paramètres** et **Référentiels** : nouveaux taux et conventions (un taux ou une convention ne se modifie pas : on en ajoute un nouveau avec sa date d'effet).

**En cas d'erreur**
- Rattachement validé à tort : demander à la **Direction** de l'annuler (motif), puis le refaire par le circuit complet.
- Règlement ou compensation saisi à tort : la **Direction** l'annule ; vous ne pouvez pas annuler votre propre saisie. Indiquez si l'argent est réellement parti : il devient alors un « trop-versé » à récupérer.
- Taxe déjà déclarée : elle ne se modifie pas. Notez l'écart et demandez la marche à suivre.

---

## Commercial

**Chaque jour**
- **Rattachements** : **Lancer le rapprochement** après un import, puis pour chaque proposition « À confirmer », contrôler le reçu du client, saisir sa **référence**, puis **Confirmer**. Le RFCRH valide ensuite.
- **Encaissements sans proposition** : **Suggestions** (choisir une échéance proposée, puis la confirmer avec le reçu) ou **Identifier** à la main (chercher le contrat par client, partenaire, produit ou police).
- Le contrat n'existe pas encore : **Contrat introuvable**, en indiquant au moins le produit et le client ou le partenaire. La production le verra dans ses anomalies.
- Utilisable sur téléphone.

**Chaque semaine**
- **Contrôle hebdomadaire** : traiter vos encaissements sans contrat (une relance arrive à 7 jours).
- **Créances et relances**, fiche **Client** : faites vos relances hors de l'application (téléphone, SMS, visite), puis **enregistrez-les** avec la promesse éventuelle (montant et date).

**Chaque mois**
- Revoir les promesses non tenues et les clients en retard de plus de 90 jours ; imprimer le **relevé client** si besoin.

**En cas d'erreur**
- Mauvaise confirmation pas encore validée : prévenez le RFCRH, qui la **rejette** ; recommencez.
- Rattachement déjà validé : signalez-le au RFCRH ; seule la Direction peut l'annuler.

---

## Production (service technique)

**Chaque jour**
- **Production** : importer le **bordereau** (déposer le fichier puis **Lancer l'import**) et lire le bilan. Un même fichier ne s'importe qu'une fois.
- Lire les **anomalies** : lignes rejetées, polices en double, références déjà utilisées, actes à vérifier, **contrats à créer** signalés par les commerciaux. Corrigez à la source (bordereau suivant), puis marquez l'anomalie traitée avec votre conclusion. La marquer traitée **ne corrige rien**.

**Chaque semaine**
- **Contrôle hebdomadaire** : contrats déclarés payés sans encaissement. Vérifier la référence et la date de paiement déclarées avec le client.
- **Relances** : enregistrer celles que vous faites sur la fiche client.

**Chaque mois**
- Vérifier que tous les bordereaux du mois sont importés **avant la clôture**.

**En cas d'erreur**
- Contrat importé avec une valeur fausse : un contrat existant n'est jamais réécrit par un nouvel import. Passer par un **acte** (avenant, retrait, annulation) sur le bordereau, ou signaler au RFCRH.
- Fichier refusé : lire le message (colonnes, dates, mois clôturé), corriger le fichier et réimporter.

---

## Comptable

**Chaque jour**
- **Encaissements** : importer les **relevés** (choisir le compte, déposer le fichier, **Lancer l'import**). Les virements entre vos comptes sont reconnus ; vérifier les alertes.
- **Chèques et espèces** : saisir chaque chèque ou reçu d'espèces à la réception, puis la **remise en banque** (bordereau). Un chèque ou des espèces ne sont validables qu'une fois la remise retrouvée sur le relevé de la banque.
- Prévenir le commercial et le RFCRH quand les relevés du jour sont importés : ils lancent le rapprochement.

**Chaque semaine**
- Traiter les **anomalies de relevé** et suivre les **remises non retrouvées**.
- Importer les bordereaux de production si cette tâche vous est confiée.

**Chaque mois**
- **Contrôle mensuel par compte** : chaque compte doit afficher « Concorde » ; expliquer tout écart avant la clôture.
- **Comptabilité (Odoo)** : exporter la liste des éléments **non comptabilisés** et les listes utiles (boutons d'export sur chaque écran), puis saisir les écritures dans Odoo.

**En cas d'erreur**
- Relevé du mauvais compte ou fichier en double : l'application le refuse ; rien n'est enregistré.
- Ligne importée à tort, saisie de chèque ou d'espèces erronée : elle ne se supprime pas ; prévenir le RFCRH avant toute remise en banque.
- Chèque impayé : prévenir le RFCRH, qui l'enregistre.
- Relevé reçu après la clôture d'un mois : importez-le normalement ; ses lignes sont enregistrées à la date du jour avec leur date d'origine.

---

## Direction et Directeur général

### Direction

**Chaque jour ou à la demande**
- **Rattachements validés** : **Annuler la validation** quand le RFCRH ou un commercial le demande (motif obligatoire). Impossible si vous avez confirmé ou validé ce rattachement. La taxe déjà calculée est signalée « à régulariser ».
- **Partenaires** : annuler un règlement ou une compensation saisi à tort (jamais le vôtre).

**Chaque semaine**
- **Tableaux de bord** : encaissements, rattachements, créances par ancienneté, taxe, dû aux partenaires, anomalies.
- Examiner les alertes à 60 jours.

**Chaque mois**
- Vérifier que le mois précédent est déclaré, payé et clôturé ; relire les changements depuis la clôture.

**En cas d'erreur** : une annulation ne s'annule pas ; le même paiement peut être rattaché de nouveau par le circuit complet.

### Directeur général

Le DG **supervise** : il consulte, il ne saisit ni ne valide rien dans la comptabilité.

**Chaque semaine** : tableaux de bord et anomalies.

**Chaque mois** : état de la taxe et de la clôture, dû aux partenaires.

**Une seule fois — la mise en service** (menu **Mise en service**)
1. **Vérification avant mise en service** : traiter les points « à compléter ».
2. Faire faire la sauvegarde complète par la personne technique.
3. **Télécharger la sauvegarde**, saisir `METTRE-EN-SERVICE-COMPTA`, puis **Remettre à zéro et mettre en service**. Les données d'essai sont effacées, les référentiels restent. **Il n'y a pas de retour possible depuis l'application.**
4. Ensuite seulement : reprise des données, puis première clôture (voir la procédure de mise en production).

**En cas d'erreur** : si la mise en service affiche un message d'échec, rien n'a été effacé ; lisez le message et recommencez. Après une mise en service réussie par erreur, seule la restauration de la sauvegarde complète par la personne technique est possible.
