# Gestion Compta — questions pour le Responsable Finances, Comptabilité & RH

> Document prêt à être envoyé. Il est écrit en langage métier, sans terme technique. Il accompagne le cahier des charges
> `SIM-XX-XX` v1.0 et le plan de développement (`PLAN_GESTION_COMPTA.md`). Les réponses sont à reporter dans
> `compta-conception.md` (section 1.3) avec la date.

## Ce qui est déjà décidé (pour information)

1. Le module s'appelle **« Gestion Compta »** et fonctionne **indépendamment** des autres modules du portail.
2. Un rattachement d'encaissement à un contrat se fait **en deux étapes** : le commercial **confirme** avec le reçu, puis le RFCRH **valide**. Un rattachement qui s'appuie sur une preuve directe (référence exacte ou référence incomplète avec même montant) n'a pas besoin de la confirmation du commercial et passe directement à la validation du RFCRH.
3. Tant qu'un rattachement n'est pas **validé**, le contrat n'est pas considéré comme payé et aucune taxe ni commission n'est calculée sur lui.

## Questions à traiter en premier (elles bloquent la préparation des accès)

| # | Question | Pourquoi nous en avons besoin |
|---|---|---|
| **Q4** | Le cahier dit que le **Directeur général « tranche les litiges »**. De quels litiges s'agit-il (par exemple un désaccord sur un rattachement, un écart avec un partenaire, un écart avec Odoo) ? Que doit-il pouvoir faire à l'écran (donner une décision écrite, valider un montant, autre) ? | Prévoir l'écran et la trace de sa décision |
| **Q5** | Qui occupe chaque profil ? **Responsable Finances, Comptabilité & RH** ; **responsable commercial** et **3 managers** ; **actuaire** et **chargée des études techniques** ; **stagiaire comptable** ; **Directeur général**. Quelqu'un cumule-t-il plusieurs profils (par exemple le RFCRH est aussi chargé de la RH) ? | Dans le portail, une personne a **un seul rôle** : les cumuls demandent un rôle combiné préparé à l'avance |
| **Q3 bis** | Si le commercial est absent, le RFCRH peut-il **confirmer à sa place** un rattachement (avec un motif écrit), ou le dossier attend-il le retour du commercial ? Le commercial qui confirme doit-il être celui du partenaire concerné, ou n'importe lequel des quatre ? | Définir qui peut faire l'étape 1 |

## Questions à traiter avant le lot concerné

### Production et contrats

| # | Question | Lot |
|---|---|---|
| **Q7** | Pour le produit **SECURPRO** (incendie, plusieurs garanties), le taux de taxe est « lu au contrat ». Où le trouve-t-on : dans une colonne du bordereau de production, ou faut-il le saisir sur le contrat ? | Taxe |
| **Q8** | **Prime acquise et non acquise à la clôture** : quelle méthode utilise-t-on (au prorata des jours courus, sur 360 jours, autre) ? Quels sont exactement « les éléments nécessaires aux écritures de fin de période » ? | Production, clôture |
| **Q9** | **Retrait d'assurés avec ristourne** : comment est fixé le « taux de ristourne » (valeur unique, par produit, par contrat) et qui le décide ? | Production |
| **Q30** | **Lignes d'actes du bordereau** (réponse provisoire C-50) : sur une ligne de retrait, de ristourne, d'annulation, de tranche ou d'avenant, que contient la « date d'effet » : la date de l'acte (notre lecture) ou celle du contrat ? Les montants d'un retrait sont-ils bien écrits en négatif ? Peut-il y avoir deux actes de même type à la même date sur une police ? Un renouvellement peut-il commencer avant la fin de la période précédente ? Un renouvellement d'une police jamais importée doit-il créer le contrat (comme aujourd'hui) ? Merci de joindre un bordereau portant des actes. | Actes |
| **Q31** | **Échéancier après un avenant ou un retrait** (réponses provisoires C-51, C-52) : la prime d'un avenant d'incorporation est-elle due en une fois à sa date (notre défaut) ou répartie sur les échéances restantes ? La réduction d'un retrait se répartit-elle sur les échéances à venir (notre lecture) ? Si elle les dépasse, ou si l'échéance visée est déjà payée, que fait-on du surplus : à rendre au client, à déduire d'une échéance déjà due, à reporter sur le renouvellement ? **Chèques** (réponse provisoire C-57) : quand un retrait ou une annulation abandonne une échéance qu'un chèque non encore retrouvé en banque devait payer, que devient ce chèque : à rattacher à l'échéance réduite, à rendre au client, à conserver en attente ? L'application ne change rien au chèque et demande le rejet du rattachement. | Actes |
| **Q32** | **Ristourne** (réponse provisoire C-53, complète Q9) : une ligne de ristourne baisse-t-elle aussi la prime due, ou seul le retrait le fait-il (notre lecture) ? Comment et par qui le remboursement au client est-il fait et prouvé ? Tant qu'on ne le sait pas, le montant reste affiché « à rendre ». | Actes |
| **Q33** | **Annulation d'un contrat** (réponse provisoire C-54) : toute annulation est-elle une résiliation (les échéances déjà dues restent dues), ou existe-t-il des annulations « sans effet depuis l'origine » qui effacent aussi les échéances dues ? Comment les distinguer dans le bordereau ? Que faire d'une échéance à venir payée d'avance, en entier ou en partie ? | Actes |
| **Q34** | **Taxe d'une ristourne ou d'un retrait après déclaration** (réponse provisoire C-56, complète Q15) : un crédit de taxe est-il dû ? De quel montant (taxe indiquée sur le bordereau, ou taxe réellement déclarée sur la somme rendue) et à quel moment (date de l'acte, ou date du remboursement) ? Aujourd'hui l'application ne déduit **rien** et le signale. | Actes |
| **Q43** | **Résiliation d'un contrat renouvelé** (réponse provisoire C-55) : après la résiliation de la période en cours, la rémunération des primes **impayées des périodes antérieures** (qui restent dues par le client) est-elle encore due au partenaire ? Aujourd'hui l'application la limite à la part encaissée, et ce qui avait déjà été versé à l'émission sur ces primes devient une avance. | Actes |
| **Q15** | L'état de déclaration de la taxe demande les **primes remboursées**. Où ces remboursements sont-ils enregistrés aujourd'hui (ristourne, annulation, autre) ? | Taxe |

### Encaissements et rattachement

| # | Question | Lot |
|---|---|---|
| **Q11** | Quand un client paie **plus** que l'échéance la plus ancienne, que fait-on par défaut de l'excédent : l'affecter à l'échéance suivante, ou le laisser « à rattacher » en attendant la décision du RFCRH ? *Notre proposition : l'application propose l'échéance suivante, et ce qui reste attend.* | Rattachement |
| **Q16** | Les seuils du rapprochement automatique (même montant à 1 FCFA près ; entre 3 jours avant et 5 jours après ; ±2 % sur ±45 jours ; 12 premiers caractères de la référence) sont-ils **fixes** ou le RFCRH doit-il pouvoir les **modifier** ? *Notre proposition : modifiables par le RFCRH, avec une trace.* | Rattachement |
| **Q40** | **Réponse provisoire (2026-11-30, C-70)** : une suggestion retenue crée une proposition que le commercial confirme ensuite avec le reçu (deux gestes). Faut-il plutôt demander le reçu au moment du choix et confirmer dans le même geste, comme pour l'identification saisie à la main ? Et faut-il que le commercial puisse **retirer** une suggestion retenue par erreur (aujourd'hui, seul le RFCRH peut la rejeter) ? | Rattachement |
| **Q41** | **Réponse provisoire (2026-11-30, C-71)** : les suggestions ne portent que sur les contrats **en cours**. Faut-il proposer aussi un contrat **échu** (ou résilié) qui garde une échéance impayée, pour un paiement en retard ? | Rattachement |
| **Q42** | **Réponse provisoire (2026-11-30, C-71)** : une suggestion correspond au reste dû d'**une** échéance parmi les 3 plus anciennes ouvertes. Le cahier parle aussi de « solde ou fraction de prime » : faut-il proposer un contrat dont le **solde total** (plusieurs échéances) égale le montant ? Et une suggestion déjà rejetée par le RFCRH doit-elle rester proposée ? | Rattachement |

### Contrôle hebdomadaire

| # | Question | Lot |
|---|---|---|
| **Q17** | **Écart entre le « technique » et le « réel » depuis le 1er janvier** : que doit comparer exactement cet indicateur (par exemple les primes que la production déclare payées, contre les encaissements validés par vous) ? Le cahier ne le définit pas. *Notre lecture provisoire (C-19) : le technique est la prime TTC des contrats déclarés payés depuis le 1er janvier ; le réel est la somme des rattachements validés sur ces mêmes contrats ; seuls les contrats payés **en une fois** sont comparés.* Que faire des contrats **fractionnés** (mensuel, trimestriel…) : « déclaré payé » ne dit pas quelle échéance est payée, donc nous ne les comparons pas aujourd'hui. Faut-il comparer par échéance (dès que la production indique laquelle est payée), ou garder les seuls contrats payés en une fois ? | Contrôle hebdomadaire |
| **Q18** | **Créances** : (1) un contrat n'a aujourd'hui aucun **commercial** rattaché : faut-il en désigner un (par partenaire, ou par contrat) pour filtrer les créances et les relances par commercial ? (2) Qui est le **débiteur** quand un partenaire paie pour ses clients ? *Notre lecture provisoire (C-20) : le partenaire apporteur marqué « client » est le débiteur de tous ses contrats ; sinon le client du contrat.* Est-ce la bonne règle ? | Créances |
| **Q19** | **Réponse provisoire (2026-11-27, C-39)** : les montants de commission et de gestion du bordereau sont désormais enregistrés (contrats nouveaux) et un écart avec les conventions est signalé sur le contrôle hebdomadaire. **Complément (C-44)** : une alerte se marque « traitée » avec un motif (par qui gère les conventions), et la tolérance se règle dans les paramètres. Quelle tolérance retenez-vous (0 FCFA aujourd'hui) ? **Rémunération des partenaires** : le bordereau de production contient des colonnes de commission et de frais de gestion, que l'application lit sans les enregistrer. Faut-il les enregistrer pour être alerté quand le taux appliqué par le technique diffère de la convention signée ? | Rémunération |
| **Q20** | **Réponse provisoire (2026-11-27)** : le comportement actuel est confirmé (C-31) ; pour un contrat renouvelé, la convention est celle de la date d'effet de la période en cours (un renouvellement sous le même numéro de police n'est pas encore traité, voir C-31). **Rémunération** : à quelle date choisit-on la convention (date d'effet du contrat, de l'échéance, de l'encaissement) ? Une convention de commission sans apporteur désigné vaut-elle pour tous les contrats ? Après une résiliation, la rémunération des primes jamais encaissées disparaît-elle, même pour la période déjà courue ? *Lecture provisoire : C-31 de la conception.* | Rémunération |
| **Q21** | **Réponse provisoire (2026-11-27)** : le comportement actuel est confirmé (C-32). **Honoraires** : la séparation « sur primes encaissées » / « sur primes non encaissées » doit-elle porter sur les honoraires exigibles (notre lecture) ou sur la totalité des honoraires dus, même non exigibles ? | Rémunération |
| **Q22** | **Réponse provisoire (2026-11-27, C-37 et C-38)** : aucun versement au-delà du montant payable ; une erreur de saisie se corrige par une annulation tracée, jamais par l'auteur de la saisie (la Direction annule les saisies du RFCRH). **Règlements aux partenaires** : un versement supérieur au montant payable doit-il être impossible, ou accepté comme avance avec motif, dans la limite du reste dû (notre lecture) ? Comment voulez-vous corriger un règlement saisi par erreur ? | Rémunération |
| **Q23** | **Réponse provisoire (2026-11-27)** : le comportement actuel est confirmé (C-34) ; depuis C-37, une avance ne naît plus que d'une prime abandonnée. **Compensation** : l'application reprend une avance versée sur une nature (par exemple la commission) pour l'imputer sur ce qu'il reste à verser sur une autre (les honoraires). Est-ce bien la compensation que vous attendez ? Faut-il aussi pouvoir compenser la rémunération d'un partenaire avec ce qu'il doit comme client, et comment les primes concernées seraient-elles alors prouvées payées ? | Rémunération |
| **Q24** | **Réponse provisoire (2026-11-27, C-40)** : le relevé porte sur une période, par défaut le trimestre en cours, avec solde d'ouverture ; « tout l'historique » reste possible. La transmission au partenaire n'est pas traitée. **Complément (C-43)** : le relevé d'une période passée est calculé tel qu'il était à sa date de fin ; une prime annulée ou résiliée **après** n'y change rien. La date retenue est celle de l'enregistrement dans l'application : faut-il plutôt la date d'effet de l'annulation ou de la résiliation ? **Relevés des partenaires** : le relevé doit-il porter sur une période (mois, trimestre) ou sur tout l'historique (notre lecture actuelle) ? Faut-il le transmettre au partenaire, et sous quelle forme ? | Rémunération |
| **Q25** | **Réponse provisoire (2026-11-27, C-36)** : seuls le Responsable Finances, Comptabilité & RH et la Direction voient la rémunération des partenaires (commissions, accessoires reversés, honoraires, conventions, règlements). **Question** : est-ce bien la liste voulue ? Le stagiaire comptable doit-il voir les règlements des partenaires pour préparer les écritures Odoo ? | Rémunération |
| **Q26** | **Réponse provisoire (2026-11-27, C-42)** : créance « trop-versé » à récupérer sur le partenaire (remboursement par la banque, ou réimputation sur ce qui lui est payable le jour même) ; aucune retenue sur ses paiements futurs. **Versement parti par erreur** : l'application n'annule un règlement que si aucun argent n'est parti (ou s'il a été rejeté par la banque). Si un versement est **réellement** parti à tort chez un partenaire (mauvais montant, mauvais bénéficiaire), comment voulez-vous le suivre : créance à récupérer sur le partenaire, retenue sur un versement suivant, autre ? (Question posée avant la réponse provisoire.) | Rémunération |
| **Q27** | **Créance trop-versé irrécouvrable** : si le partenaire ne rend jamais la somme et qu'on ne lui doit plus rien, peut-on abandonner la créance (perte) ? Qui le décide, avec quelle pièce, et quelle écriture comptable ? **Non traité** : la créance reste ouverte. Faut-il aussi pouvoir annuler une réimputation saisie par erreur, ou lier après coup un virement déjà classé « pas une prime » ? Enfin, une seule personne règle aujourd'hui les partenaires : qui réimpute les créances nées de ses propres règlements ? | Rémunération |
| **Q45** | **Réponse provisoire (GC-CORR, C-80)** : un remboursement de trop-versé est daté du jour où il est lié à la créance, et la date de valeur du virement est affichée à côté. Faut-il plutôt le dater du virement, au risque de modifier un relevé déjà envoyé au partenaire ? | Rémunération |
| **Q46** | **Réponse provisoire (GC-CORR, C-81)** : à la liaison d'un virement à un trop-versé, l'application avertit si le payeur ne ressemble pas au partenaire, sans bloquer. Faut-il bloquer, ou exiger un motif écrit ? Le virement d'un tiers (société mère, dirigeant) est-il admis ? | Rémunération |
| **Q47** | **Réponse provisoire (GC-CORR, C-82)** : la référence de paiement écrite sur la ligne d'un acte (tranche, avenant, renouvellement) sert désormais au contrôle « référence déjà utilisée » et à la liste « déclaré payé sans encaissement ». Doit-elle aussi servir au rapprochement automatique des encaissements (référence exacte) ? Aujourd'hui non. | Actes, rattachement |
| **Q48** | **Annulation d'un rattachement validé (C-83, C-84, réponse provisoire à Q35)** : est-ce bien la Direction (jamais le validateur ni le confirmateur) qui annule, ou aussi le RFCRH pour les rattachements qu'il n'a pas validés ? Une annulation doit-elle être validée par une seconde personne ou signée ? Faut-il une pièce justificative obligatoire ? | Rattachement |
| **Q49** | **Taxe d'un rattachement annulé (C-85, à traiter avec Q36)** : comment la régulariser, qu'elle soit déjà déclarée ou non : ligne négative sur le premier mois ouvert, crédit à récupérer, déclaration rectificative ? Qui la décide ? **Aujourd'hui** : la ligne reste comptée telle quelle et elle est signalée « à régulariser » ; si le même argent est rattaché ailleurs, la nouvelle taxe s'ajoute. | Taxe |
| **Q50** | **Rattacher de nouveau le même paiement à la même échéance après annulation** (validation annulée par erreur) : doit-ce être possible, et qui le décide ? **Aujourd'hui** : refusé (C-86) ; la correction passe par une autre échéance ou reste en attente. | Rattachement |
| **Q51** | **Contrat introuvable (C-88)** : la production doit-elle recevoir une notification, ou la liste du contrôle hebdomadaire et de « Production » suffit-elle (appliqué) ? Quelles indications sont obligatoires (aujourd'hui au moins le produit, le client ou le partenaire) ? Un délai de saisie du contrat doit-il déclencher une relance ? | Encaissements, production |

### Chèques et espèces (GC-4f)

| # | Question | Lot |
|---|---|---|
| **Q35** | **Chèque impayé déjà rattaché et validé** : comment annuler un rattachement validé, et qui le décide (RFCRH seul, avec la Direction, jamais l'auteur de la validation) ? Que deviennent la taxe déjà calculée ou déclarée et la rémunération du partenaire calculée sur cet encaissement ? **Réponse provisoire (GC-CORR, C-83 à C-86)** : la Direction annule le rattachement validé (jamais le validateur ni le confirmateur), puis le chèque se marque impayé ; la taxe est signalée « à régulariser » (Q49) et ce qui a été versé au partenaire au-delà devient une avance. Voir aussi Q48 à Q50. | Rattachement |
| **Q36** | **Avance de taxe** sur un encaissement qui n'était finalement pas de l'argent (chèque impayé), ou sur la ligne de banque d'une remise : la ligne de taxe ne se retire pas. Faut-il une ligne de taxe négative, et qui la décide ? **Aujourd'hui** : les deux gestes sont refusés. | Taxe |
| **Q37** | **Saisie des chèques et des espèces** : qui les saisit chez vous (aujourd'hui les comptes qui importent les relevés, C-62) ? Faut-il enregistrer la **banque du tireur** (deux banques peuvent émettre le même numéro de chèque, aujourd'hui refusé sur un même compte de caisse) ? Un ou deux comptes de caisse (espèces, chèques à encaisser) ? Comment corriger une saisie erronée ? | Encaissements |
| **Q38** | **Remise en banque** : la banque crédite-t-elle une ligne par bordereau ou une ligne par chèque ? Sous quel délai (la reconnaissance automatique accepte 3 jours ; au-delà, rapprochement à la main) ? Au bout de combien de jours une remise absente du relevé doit-elle être signalée (7 jours par défaut, C-65) ? Comment le relevé présente-t-il un chèque rejeté ? Un relevé bancaire réel est nécessaire (Q6). **Double comptage (C-67)** : un client peut-il payer la même échéance par un chèque ET par un autre crédit du même montant (aujourd'hui bloqué tant que la remise n'est pas retrouvée) ? Faut-il bloquer aussi la validation de ce crédit sur une **autre** échéance ? Faut-il la même garde, et la même attente du relevé, pour les **dépôts d'espèces** ? | Encaissements |
| **Q39** | **Réponse provisoire (2026-11-30, C-60)** : la date retenue reste celle de la réception, mais un chèque n'est **validé payé** qu'une fois sa remise retrouvée sur un relevé importé ; la confirmation reste possible dès la réception ; les espèces ne changent pas. **À confirmer aussi** : le même choix doit-il s'appliquer aux espèces (valider seulement une fois le dépôt retrouvé) ? **Date et preuve d'un paiement par chèque** : la date à retenir (taxe, relances) est-elle celle de la réception (appliquée), de la remise ou du crédit en banque ? La prime peut-elle être **validée payée** avant que la banque ait crédité le chèque, ou la validation doit-elle attendre que la remise soit retrouvée sur le relevé (« le relevé fait foi », RG-01) ? | Encaissements, taxe |

### Relances, clôture et mise en service

| # | Question | Lot |
|---|---|---|
| **Q10** | **Relances** : les SMS sont-ils envoyés **hors de l'application** (l'application enregistre seulement « relance faite le … ») ou souhaite-t-on un **envoi automatique** par une passerelle SMS (fournisseur et coût à prévoir) ? Le relevé client « envoyé » doit-il partir par e-mail ? | Créances |
| **Q12** | **Escalade** : à 7 jours une relance, à 30 jours une alerte, à 60 jours une escalade. À qui va l'alerte à 30 jours et l'escalade à 60 jours ? *Notre proposition : RFCRH à 30 jours, Directeur général à 60 jours.* **Clôture mensuelle** : quels sont les contrôles qui doivent **bloquer** la clôture, et qui peut lever un blocage ? | Contrôle hebdomadaire, clôture |
| **Q13** | **Reprise de l'historique depuis 2025** : date exacte de départ, volumes approximatifs, et comment reconnaître les rattachements anciens faits « sans information précise sur décision du RFCRH » (liste, colonne, autre) ? | Reprise |
| **Q14** | **Odoo** : quelle version et quelle édition ? Quel plan comptable des assurances ? Quel **format d'import** utilise-t-on aujourd'hui (colonnes) ? Quels journaux et comptes faut-il associer à chaque compte d'encaissement, produit et nature de rémunération ? | Exports Odoo, lot 2 |

### Exploitation

| # | Question | Pourquoi |
|---|---|---|
| **E1** | Le portail contient déjà un module **« Encaissements, taxes »** qui calcule aussi la taxe sur les contrats. Pour la **mise en production**, quel module doit **faire foi** pour la déclaration de la taxe et les honoraires (un seul des deux, pour ne jamais déclarer ou payer deux fois) ? | Éviter un double paiement de la taxe |

## Documents à nous transmettre (anonymisés)

Les données clients (noms, numéros de téléphone) doivent être **remplacées** avant l'envoi ; elles ne sont **jamais** conservées dans le dépôt du projet, mais dans un dossier séparé sur le poste de développement.

| Document | Pour quoi faire |
|---|---|
| Un **relevé Wave Business** d'un mois | Définir les colonnes et reconnaître remboursements, tests et frais |
| Un relevé **Wave hors business** | Idem |
| Un relevé **BNI**, un d'une **autre banque**, un de **microfinance** | Idem |
| Un export **PeyaPay** | Idem |
| Le **bordereau de production** d'un mois | Définir les colonnes et les contrôles |
| **Deux bordereaux de partenaires** de formats différents | Définir l'import et la comparaison avec la production |
| Un **état de déclaration de la taxe** et sa **quittance** | Reproduire l'état par taux |
| Les **conventions** de deux partenaires (par exemple un courtier et NOVELIA) | Paramétrer commissions, accessoires et honoraires |

## Ce que nous ferons avec vos réponses

Les réponses aux questions du premier tableau déterminent les **rôles et comptes de départ** ; elles sont nécessaires avant le lot
« Permissions et rôles ». Les autres réponses sont attendues **avant le lot concerné** : le développement commence par le socle et
les référentiels, qui n'en dépendent pas.
