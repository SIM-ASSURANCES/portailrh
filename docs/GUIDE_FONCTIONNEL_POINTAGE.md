# Guide Pratique & Fonctionnel du Pointage RH — SIM Assurances

> **Bienvenue sur le guide utilisateur du portail de pointage.**  
> Ce document explique simplement, sans jargon technique, comment fonctionne le système de pointage au quotidien, quels sont vos droits, comment justifier un retard ou une absence, et comment l'équipe RH gère les présences.
>
> Pour les spécifications techniques et l'architecture logicielle, consulter : [POINTAGE_ARCHITECTURE.md](file:///c:/Users/dmass/Documents/portailrh/docs/POINTAGE_ARCHITECTURE.md).

---

## 📌 En Bref : L'Essentiel en 1 Minute

| Question | Réponse en clair |
|---|---|
| **Qui doit pointer ?** | Tous les collaborateurs de SIM Assurances disposant d'un compte actif sur le portail. |
| **Quels sont les horaires de référence ?** | **Matin** : 07h45 – 12h15 \| **Après-midi** : 13h15 – 16h45. |
| **Combien de fois par jour ?** | **2 fois** : une fois à l'arrivée (le matin) et une fois au départ (le soir). |
| **Comment pointer ?** | Soit depuis votre **ordinateur au bureau**, soit en scannant le **QR Code officiel** avec votre smartphone, soit via **géolocalisation GPS** en secours. |
| **Que se passe-t-il après 07h45 ?** | Une tolérance réglée par les RH s'applique (15 min par défaut : arrivée jusqu'à 08h00 incluse = à l'heure). Au-delà, l'arrivée est enregistrée immédiatement, sans motif, et le retard est compté depuis 08h00 (fin de la tolérance : arrivée à 08h10 = 10 min de retard). Un lien pour justifier votre retard vous est envoyé ensuite ; votre responsable de service accepte ou refuse la justification. |
| **Que se passe-t-il si je n'ai pas pointé de la journée ?** | À la fin de la journée (après 16h45), une absence automatique `À contrôler` est créée pour que les RH puissent vérifier votre situation. |

---

## 📱 Les 3 Façons de Pointer

```
                  ┌────────────────────────────────────────┐
                  │          JE SUIS AU BUREAU             │
                  └──────────────────┬─────────────────────┘
                                     │
         ┌───────────────────────────┼───────────────────────────┐
         ▼                           ▼                           ▼
 ┌───────────────┐           ┌───────────────┐           ┌───────────────┐
 │   Option 1    │           │   Option 2    │           │   Option 3    │
 │ Sur mon PC    │           │ Mon Smartphone│           │ Secours GPS   │
 │ (Navigateur)  │           │   (QR Code)   │           │  (Sans Wi-Fi) │
 └───────┬───────┘           └───────┬───────┘           └───────┬───────┘
         │                           │                           │
         ▼                           ▼                           ▼
Connecté au Wi-Fi            Scannez l'affiche           Si coupure Wi-Fi,
SIM Assurances               à l'accueil avec            le GPS valide que
(Validation IP)              votre caméra                vous êtes au bureau
```

### 1. Sur votre ordinateur professionnel (Option standard)
- Ouvrez votre navigateur sur le portail : [http://portail.simassurances.ci/pointage](http://portail.simassurances.ci/pointage).
- Dès que votre PC est relié au réseau Wi-Fi ou au câble Ethernet du bureau, le bouton vert de pointage est disponible.
- Cliquez simplement sur **"Valider mon Arrivée"** ou **"Valider mon Départ"**.

### 2. Avec votre smartphone via le QR Code officiel (Le plus rapide)
- Ouvrez l'appareil photo de votre smartphone ou une application de scan.
- Scannez le **QR Code officiel** affiché à l'accueil ou à l'entrée des bureaux.
- Vous êtes instantanément redirigé vers l'écran de pointage sécurisé sur votre téléphone.
- Cliquez sur le bouton de confirmation : c'est enregistré !

### 3. En secours par Géolocalisation GPS (Si le Wi-Fi ne marche pas)
- Si la connexion Internet de l'entreprise est ralentie ou si vous utilisez la 4G/5G de votre téléphone portable :
- Le portail vous propose automatiquement d'utiliser la **géolocalisation**.
- Acceptez l'autorisation de localisation de votre navigateur : le système vérifie que vous êtes physiquement dans le périmètre du bureau (rayon de 50 mètres) et valide votre pointage.

> [!WARNING]
> **Attention aux tentatives hors bureau** : Si vous tentez de pointer depuis votre domicile ou sur le trajet, le pointage est automatiquement bloqué et une alerte de sécurité est envoyée à l'équipe RH avec votre position estimée.

---

## 👤 Guide Collaborateur au Quotidien

### 1. Pointer mon arrivée le matin
1. Rendez-vous sur la page **Pointage**.
2. **Si vous arrivez à l'heure (avant 07h45)** : Cliquez sur **"Valider mon Arrivée"**. Un message vert confirme la prise en compte.
3. **Si vous arrivez après la tolérance (Retard)** :
   - L'arrivée est enregistrée immédiatement, sans aucun motif à saisir (le scan du QR code pointe directement).
   - Le message indique l'heure et le nombre de minutes de retard : *"Un lien pour justifier vous sera envoyé."*
   - Voir **"Justifier un retard ou un départ anticipé"** ci-dessous.

### 2. Pointer mon départ en fin de journée
1. En quittant le bureau, retournez sur la page **Pointage**.
2. Le système reconnaît que vous avez déjà pointé votre arrivée ce matin et vous propose automatiquement le bouton **"Valider mon Départ"**.
3. **Cas normal (après 16h45)** : Cliquez sur le bouton. Un message chaleureux s'affiche (avec un mot personnalisé pour le week-end si nous sommes vendredi !).
4. **Départ anticipé (avant 16h45)** :
   - Le départ n'est jamais enregistré automatiquement : cliquez sur le bouton, puis **confirmez explicitement** le départ anticipé.
   - Aucun motif n'est demandé à ce moment-là ; un départ moins de 30 minutes après l'arrivée est refusé.
   - Un lien pour justifier votre départ anticipé vous est envoyé ensuite (même circuit que le retard).

### 2 bis. Justifier un retard ou un départ anticipé
1. Après le délai réglé par les RH (15 min par défaut), vous recevez un lien (email, notification push et notification dans le portail) vers **`/pointage/justifier/…`**. Le lien fonctionne depuis votre téléphone : après connexion, vous arrivez directement sur la page (la case « Se souvenir de moi » y est cochée par défaut).
2. Saisissez votre motif et envoyez-le. Sans réponse, des rappels sont envoyés à intervalle régulier (30 min par défaut, 3 envois au total par défaut, réglables par les RH).
3. **Qui décide ?** Le responsable de votre service accepte ou refuse (un refus est toujours motivé), depuis le menu **"À décider"** (la file unique du module : les justifications de retard et, plus bas, les demandes de congé qui attendent aussi votre décision). Si vous êtes vous-même responsable de votre service, si vous êtes DG, ou si votre service n'a pas de responsable actif, ce sont les RH qui décident.
4. **Sans justification à la fin de la journée**, le retard ou le départ passe à *"Non justifié"* et votre décideur en est prévenu. Vous pouvez encore envoyer votre justification après coup.
5. Les statuts possibles : *Justification attendue*, *Justification envoyée*, *Justification acceptée*, *Justification refusée*, *Non justifié*. Ils s'affichent dans votre historique.

### 3. Consulter mon historique personnel
- Cliquez sur **"Historique"** dans le menu latéral.
- Vous retrouvez un récapitulatif clair de toutes vos journées :
  - L'heure exacte de vos arrivées et départs.
  - L'heure contractuelle qui était prévue.
  - Vos éventuels retards, le statut de leur justification et le motif envoyé.
  - Les corrections éventuelles apportées par les RH (avec le motif de modification en toute transparence).

---

## 🏢 Guide pour l'Équipe RH & les Managers

La console RH sous **Pointage RH** regroupe tous les outils pour piloter la présence sans paperasse.

```
Pointage RH
 ├── 🟢 Présence du Jour      → Qui est au bureau ? Qui est en retard ?
 ├── 📝 Pointage Exceptionnel  → Régulariser un collaborateur qui n'a pas pu pointer
 ├── ✏️ Corrections           → Modifier une heure erronée avec traçabilité
 ├── 📋 Absences              → Justifier ou confirmer les absences détectées
 ├── ⚙️ Horaires & GPS        → Configurer les horaires et calibrer la position
 ├── 📅 Jours Fériés          → Enregistrer les jours chômés
 └── 📊 Reporting & Export    → Télécharger le fichier Excel officiel pour la paie
```

### 1. Voir les présences en direct (`/pointage/rh/presence`)
- **Direct temps réel** : La liste se met à jour automatiquement dès qu'un employé pointe, sans avoir besoin de rafraîchir la page (grâce à la technologie Server-Sent Events).
- Des compteurs en haut d'écran affichent le nombre de **Présents**, de **Retards**, d'**Absents**, d'**Absences autorisées** et de **Manquants**.
- Vous pouvez basculer d'un onglet à l'autre pour filtrer rapidement les personnes concernées.
- Onglet **Retards** : colonne *Justification* (statut réel de la justification, et *"par …"* une fois acceptée ou refusée) et colonne *Motif* (celui de la justification ; pour un pointage antérieur au nouveau circuit, l'ancien motif saisi au pointage). Un départ anticipé affiche aussi le statut de sa justification sous l'heure de départ.
- Onglet **Absence autorisée** : collaborateurs dont toute la journée est couverte par un congé ou une permission (même règle que la détection automatique des absences). Ils n'apparaissent ni parmi les absents, ni parmi les manquants. Une permission de quelques heures seulement n'y figure pas.

### 2. Traiter une absence (`/pointage/rh/absences`)
- Chaque matin ou en fin de journée, les personnes n'ayant pas pointé apparaissent avec le statut orange **"À contrôler"**.
- Ouvrez la fiche de l'absence :
  - **Justifiée** : Si l'employé vous a fourni un justificatif (arrêt maladie, autorisation de la direction, mission). Saisissez la note justificative et validez.
  - **Confirmée** : Si l'absence est injustifiée. La confirmation envoie immédiatement un email et une notification d'avertissement au collaborateur.

### 3. Saisir un pointage exceptionnel (`/pointage/rh/pointages/nouveau`)
Un collaborateur a oublié son téléphone ou a été envoyé directement en clientèle le matin ?
1. Sélectionnez le nom de l'employé dans la liste déroulante.
2. Choisissez le type (`Arrivée` ou `Départ`).
3. Indiquez la date et l'heure réelles de sa prise de poste.
4. Renseignez un motif explicatif.
5. **Effet magique** : Si une absence avait été générée pour cette journée, le système la régularise automatiquement au statut **Justifiée** !

### 4. Corriger un pointage erroné (`/pointage/rh/corrections`)
Une erreur de manipulation (ex. départ pointé par inadvertance à midi au lieu de 17h) ?
- Les RH peuvent modifier l'heure enregistrée.
- **Règle d'or** : Chaque modification exige un motif et reste inscrite dans le grand livre d'audit du portail (l'ancienne heure et la nouvelle heure restent consultables pour éviter tout litige).
- Si l'heure d'arrivée est modifiée, le calcul du retard est automatiquement recalculé.

### 4 bis. Paramètres du circuit de justification (`/pointage/rh/horaires`)
- **Tolérance de retard** (15 min par défaut) : arrivée jusqu'à l'heure de début + tolérance incluse = à l'heure ; au-delà, le retard est compté depuis la fin de la tolérance (début 07h45 + 15 min : arrivée à 08h10 = 10 min de retard).
- **Délai avant la première demande de justification** (15 min par défaut), **intervalle entre deux rappels** (30 min par défaut) et **nombre maximal d'envois** (3 par défaut, premier compris).
- Le premier envoi part par email, push et notification interne ; les rappels par push et notification interne. Le décideur est prévenu au premier envoi et à la clôture « Non justifié » (pas à chaque rappel).

### 4 ter. Décider des justifications (`/pointage/a-decider`)
- L'écran **« À décider »** est la file unique du module : section **Justifications** et section **Congés** (une section sans élément est masquée ; le compteur du menu additionne les deux). L'ancienne adresse `/pointage/justifications` redirige ici ; l'onglet *Justifications traitées* garde l'historique de vos décisions.
- Le responsable du service du collaborateur accepte ou refuse chaque justification envoyée (refus avec motif obligatoire).
- **Repli RH** : les comptes qui ont la permission `pointage.corriger_pointage` décident à la place du responsable quand le collaborateur est lui-même responsable de son service, est DG, ou que son service n'a pas de responsable actif. L'alerte le dit explicitement (ex. *« X, responsable du service Commercial, est arrivé en retard de 25 min »*).

### 5. Exporter le reporting mensuel Excel (`/pointage/rh/reporting`)
1. Sélectionnez la période (ex : du 1er au 31 du mois).
2. Filtrez éventuellement par Service (ex : Commercial, Finance, Technique) ou pour un collaborateur précis.
3. Cliquez sur **"Exporter en Excel"**.
4. Vous obtenez un fichier `.xlsx` prêt pour la paie avec trois onglets aux couleurs de SIM Assurances :
   - **Résumé** : Total des jours travaillés, présences, absences, nombre de retards et cumul des minutes de retard par personne.
   - **Détails des retards** : Chaque retard répertorié ligne par ligne avec l'heure exacte, les minutes de retard, le statut de la *Justification*, le *Motif* (celui de la justification, sinon l'ancien motif du pointage) et *Décidée par* (renseigné seulement une fois la justification acceptée ou refusée).
   - **Départs anticipés** : Chaque départ anticipé ligne par ligne, avec les mêmes colonnes que les retards sauf les minutes (l'avance d'un départ n'est pas enregistrée au pointage).
5. **L'export contient toujours toutes les lignes** de la période et des filtres choisis, sans limite. À l'écran, le détail des retards et celui des départs anticipés s'affichent dans deux sections séparées, avec les mêmes colonnes que le fichier, et sont paginés à 50 lignes chacun (boutons *Précédent* / *Suivant* indépendants). Au-delà de 50 lignes, l'écran indique *"N lignes affichées sur M, export complet disponible"*.

---

## 🤖 Règles Automatiques : Comment le Système vous Protège

Pour éviter toute injustice, plusieurs gardes-fous automatiques ont été conçus :

### 1. Pourquoi ai-je été marqué "Absent" automatiquement ?
Le système exécute une vérification automatique chaque soir après l'heure de départ (16h45). Si un collaborateur n'a enregistré aucun pointage de la journée, le système crée une fiche d'absence au statut temporaire **"À contrôler"**.  
👉 **Rien n'est définitif** : Le service RH vérifie toujours ces fiches avant de valider.

### 2. L'alerte d'oubli de pointage de départ
Vous avez bien pointé votre arrivée à 07h40, mais vous êtes parti à 17h sans penser à pointer votre départ ?
- 30 minutes après la fin de journée, le système détecte l'oubli.
- Vous recevez instantanément une **alerte prioritaire** sur votre téléphone et par email pour vous rappeler de régulariser la situation dès le lendemain auprès des RH.

### 3. Week-ends et jours fériés : Zéro fausse absence
Le système ignore scrupuleusement les samedis et dimanches ainsi que tous les jours fériés enregistrés dans le calendrier de l'entreprise. Aucune absence automatique ne peut être générée sur ces journées.

### 3 bis. Congés et permissions
Les congés font partie du module Pointage (menu **Pointage de Présence** : *Mes congés*, *Nouvelle demande de congé*, puis *À décider* dans la section **Responsable** en bas du menu ; *Toutes les demandes de congé* et *Saisir un congé* sont dans la **Boîte à Outils RH** ; adresses `/pointage/conges/…`, les anciennes adresses `/conges/…` redirigent). Le circuit complet (dépôt, responsable de service, RH, repli sur le DG) est décrit dans [GUIDE_CONGES_RH.md](GUIDE_CONGES_RH.md).
Un jour entièrement couvert par un congé ou une permission autorisée n'est jamais compté comme une absence ; le collaborateur apparaît dans l'onglet **Absence autorisée** de la présence du jour, et ses jours de congé s'affichent en lecture seule dans **Mon historique** (section *Mes congés*).
La gestion du calendrier des jours fériés (`/pointage/rh/calendrier`) demande la permission `pointage.gerer_jours_feries` (RH et DG par défaut) ; sans elle l'écran est en lecture seule.

### 3 ter. Demandes et rappels de justification (tâche planifiée)
Une tâche automatique passe toutes les 5 minutes : elle envoie la première demande de justification après le délai, les rappels à intervalle régulier, puis clôt en *"Non justifié"* à la fin de la journée (au moins un intervalle après le dernier envoi). Elle ne renvoie jamais deux fois le même envoi.

### 4. Nouveaux arrivants et réactivations (Règle Option B)
Si un collaborateur rejoint l'entreprise un mercredi ou si son compte est réactivé un jeudi :
- Le système interdit formellement de lui imputer des absences pour les jours précédant son arrivée ou pour le jour même de sa création.
- Vos compteurs de présence démarrent proprement le lendemain de la mise en service de votre compte.

---

## ✨ Les Autres Nouveautés Pratiques du Portail

En plus du pointage, plusieurs améliorations majeures simplifient votre quotidien sur le portail :

### 🔔 Les Notifications Push sur votre écran
- Vous pouvez désormais autoriser les notifications du portail sur votre téléphone ou sur votre navigateur d'ordinateur.
- **Même si le portail est fermé**, vous recevrez une alerte directe sur votre écran pour les informations capitales (oubli de départ, validation de demande de trésorerie, régularisation RH).
- Un nouveau **tiroir latéral de notifications** s'ouvre d'un clic sur la cloche en haut à droite, avec un son discret lors des nouveaux messages.

### 🔑 Mot de passe oublié ? Réinitialisez-le en 1 clic
- Si vous avez égaré votre mot de passe, cliquez sur **"Mot de passe oublié ?"** sur la page de connexion.
- Saisissez votre adresse email professionnelle.
- Vous recevrez immédiatement un email sécurisé contenant un lien valable 1 heure pour choisir un nouveau mot de passe en toute autonomie, sans déranger l'administrateur !

### 👤 Votre Espace Profil Personnalisé
- Accédez à votre page **Profil** pour consulter le récapitulatif de votre compte, mettre à jour votre photo d'avatar et consulter votre journal d'activité récent.

---

## ❓ Foire Aux Questions (FAQ)

#### Q1 : Que faire si je n'ai pas de smartphone pour scanner le QR Code ?
> **Réponse** : Vous n'êtes absolument pas obligé d'utiliser un smartphone ! Vous pouvez pointer directement depuis n'importe quel ordinateur branché au réseau du bureau en vous rendant sur la page Pointage du portail.

#### Q2 : J'étais en mission extérieure toute la journée, comment justifier ma présence ?
> **Réponse** : Prévenez votre responsable RH à votre retour ou par email. L'équipe RH utilisera la fonction **Pointage Exceptionnel** pour inscrire votre journée comme effectuée et justifiée.

#### Q3 : Le système me dit "Signal GPS trop faible" quand j'essaie de pointer en géolocalisation. Que faire ?
> **Réponse** : Si vous êtes au sous-sol ou au milieu d'un bâtiment très épais, le GPS du téléphone peut être imprécis (> 150 mètres). Rapprochez-vous d'une fenêtre ou de l'entrée du bâtiment pendant quelques secondes, ou connectez-vous au réseau Wi-Fi de l'entreprise.

#### Q4 : J'ai oublié de pointer ce matin en arrivant à 08h00. Que dois-je faire ?
> **Réponse** : Pointez dès que vous vous en apercevez : l'arrivée est enregistrée à l'heure réelle du pointage, éventuellement en retard. Expliquez l'oubli dans la justification qui vous sera demandée (ex. *"Oubli de pointage, arrivé à 08h00"*) ; le service RH pourra ajuster l'heure lors de sa revue quotidienne.

#### Q5 : Mes collègues peuvent-ils voir mes heures de pointage et mes retards ?
> **Réponse** : **Non**. Chaque collaborateur ne peut consulter que son propre historique personnel. Seuls l'équipe RH et la Direction Générale ont accès au tableau de bord global de l'entreprise.

#### Q6 : Pourquoi le système me demande-t-il une confirmation, puis une justification, si je pars à 16h30 ?
> **Réponse** : L'horaire de fin de journée de référence est fixé à 16h45. Tout départ avant cette heure est un départ anticipé : vous le confirmez au moment de partir (pour qu'il ne soit jamais enregistré par erreur), puis vous recevez un lien pour le justifier (ex. : rendez-vous convenu avec votre responsable), qui accepte ou refuse.

#### Q7 : Que se passe-t-il si les RH modifient l'un de mes pointages ?
> **Réponse** : Vous recevez automatiquement une notification vous informant de la régularisation, et la mention de la correction ainsi que le motif saisi par les RH apparaissent clairement dans votre historique.

---

*Guide officiel maintenu pour le personnel de SIM Assurances.*
