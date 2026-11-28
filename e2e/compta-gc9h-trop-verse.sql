-- Gestion Compta : contraintes et triggers du trop-versé (migration 20261202090000_compta_trop_verse, registre C-42).
-- À exécuter UNIQUEMENT sur une base jetable FRAÎCHE (étape 22 de compta-gc1a-schema.sh). Données 100 % synthétiques.

CREATE TEMP TABLE resultats (nom text NOT NULL, ok boolean NOT NULL, detail text);

CREATE FUNCTION pg_temp.doit_reussir(p_nom text, p_requete text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS ALL DEFERRED;
  EXECUTE p_requete;
  SET CONSTRAINTS ALL IMMEDIATE;
  INSERT INTO resultats VALUES (p_nom, true, NULL);
EXCEPTION WHEN OTHERS THEN
  INSERT INTO resultats VALUES (p_nom, false, 'erreur inattendue : ' || SQLERRM);
END;
$$;

CREATE FUNCTION pg_temp.doit_echouer(p_nom text, p_requete text, p_attendu text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS ALL DEFERRED;
  EXECUTE p_requete;
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE EXCEPTION 'AUCUN_REFUS';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM = 'AUCUN_REFUS' THEN
    INSERT INTO resultats VALUES (p_nom, false, 'aucune erreur alors qu''un refus était attendu');
  ELSIF position(p_attendu in SQLERRM) > 0 THEN
    INSERT INTO resultats VALUES (p_nom, true, NULL);
  ELSE
    INSERT INTO resultats VALUES (p_nom, false, 'mauvais message : ' || SQLERRM);
  END IF;
END;
$$;

INSERT INTO "Role" ("id", "name") VALUES ('r-test', 'Rôle de test');
INSERT INTO "User" ("id", "fullName", "email", "roleId", "updatedAt") VALUES
  ('u-test', 'Auteur', 'compta-tv@simassurances.test', 'r-test', now()),
  ('u-dir', 'Direction', 'compta-tv-dir@simassurances.test', 'r-test', now());
INSERT INTO "CptProduit" ("id", "code", "libelle", "branche", "majAt") VALUES ('pr-1', 'P1', 'Produit 1', 'SANTE', now());
INSERT INTO "CptClient" ("id", "nom", "majAt") VALUES ('cl-1', 'Client Un', now());
INSERT INTO "CptPartenaire" ("id", "nom", "majAt") VALUES ('pa-a', 'Courtier A', now()), ('pa-b', 'Courtier B', now());
INSERT INTO "CptConvention" ("id","partenaireId","nature","taux","base","faitGenerateur","modeReglement","dateEffet","creeParId")
  VALUES ('cv-a','pa-a','COMMISSION',0.1,'TTC','EMISSION','AU_PRORATA','2020-01-01','u-test'),
         ('cv-h','pa-a','HONORAIRES',0.05,'TTC','EMISSION','EN_UNE_FOIS','2020-01-01','u-test');
INSERT INTO "CptContrat" ("id","numPolice","produitId","natureContrat","clientId","dateEffet","dateEcheance","primeNetteHt","primeTtc","creeParId","majAt")
  VALUES ('k1','POL-1','pr-1','INDIVIDUEL','cl-1','2026-01-01','2026-12-31',20000,20000,'u-test',now());
INSERT INTO "CptEcheance" ("id","contratId","rang","periodeDebut","periodeFin","datePrevue","primeTtc","primeHt","montantDu","majAt")
  VALUES ('ec1','k1',1,'2026-01-01','2026-12-31','2026-01-01',20000,20000,20000,now());
INSERT INTO "CptLigneRemuneration" (id,"contratId","echeanceId","partenaireBeneficiaireId",nature,"conventionId",du,"creeParId")
  VALUES ('l1','k1','ec1','pa-a','COMMISSION','cv-a',1000,'u-test'), ('lh','k1','ec1','pa-a','HONORAIRES','cv-h',500,'u-test');
DO $d$ BEGIN
  INSERT INTO "CptReglementPartenaire" (id,reference,"partenaireId",nature,montant,date,mode,"referenceReglement","creeParId")
    VALUES ('r1','CPR-2026-000001','pa-a','COMMISSION',100,'2026-02-01','VIREMENT','V-1','u-test'),
           ('r2','CPR-2026-000002','pa-a','COMMISSION',50,'2026-02-01','VIREMENT','V-2','u-test');
  INSERT INTO "CptAffectationReglement" (id,"reglementId","ligneRemunerationId",montant) VALUES ('a1','r1','l1',100), ('a2','r2','l1',50);
END $d$;
INSERT INTO "CptCompte" ("id","libelle","type","majAt") VALUES ('co-1','Banque','BANQUE',now());
INSERT INTO "CptEncaissement" ("id","reference","compteId","referenceReleve","dateValeur","montant","typeFlux","resteARattacher","montantPasUnePrime","motifPasUnePrime","creeParId","majAt") VALUES
  ('e1','CPE-2026-000001','co-1','VIR-1','2026-03-02',30,'ENCAISSEMENT',10,20,'Remboursement du courtier','u-test',now());

-- 1. Annulation : un choix et un seul ; la créance naît avec lui.
SELECT pg_temp.doit_echouer('les deux cas à la fois : refusé', $q$INSERT INTO "CptAnnulationRemuneration" (id,"reglementId",date,motif,"sansVersement","versementEffectue","creeParId") VALUES ('x0','r1','2026-03-01','Montant saisi par erreur',true,true,'u-dir')$q$, 'CptAnnulationRemuneration_versement_check');
SELECT pg_temp.doit_echouer('aucun des deux cas : refusé', $q$INSERT INTO "CptAnnulationRemuneration" (id,"reglementId",date,motif,"creeParId") VALUES ('x0','r1','2026-03-01','Montant saisi par erreur','u-dir')$q$, 'CptAnnulationRemuneration_versement_check');
SELECT pg_temp.doit_echouer('versement fait sans sa créance : refusé à la validation de la transaction', $q$INSERT INTO "CptAnnulationRemuneration" (id,"reglementId",date,motif,"versementEffectue","creeParId") VALUES ('x1','r1','2026-03-01','Versé deux fois au courtier',true,'u-dir')$q$, 'CPT_TROP_VERSE_ORIGINE');
SELECT pg_temp.doit_echouer('créance d''un autre montant que le règlement : refusée', $q$DO $d$ BEGIN
  INSERT INTO "CptAnnulationRemuneration" (id,"reglementId",date,motif,"versementEffectue","creeParId") VALUES ('x1','r1','2026-03-01','Versé deux fois au courtier',true,'u-dir');
  INSERT INTO "CptTropVerse" (id,"partenaireId","annulationId",montant,date,"creeParId") VALUES ('t1','pa-a','x1',90,'2026-03-01','u-dir');
END $d$$q$, 'CPT_TROP_VERSE_ORIGINE');
SELECT pg_temp.doit_echouer('créance sur un autre partenaire : refusée', $q$DO $d$ BEGIN
  INSERT INTO "CptAnnulationRemuneration" (id,"reglementId",date,motif,"versementEffectue","creeParId") VALUES ('x1','r1','2026-03-01','Versé deux fois au courtier',true,'u-dir');
  INSERT INTO "CptTropVerse" (id,"partenaireId","annulationId",montant,date,"creeParId") VALUES ('t1','pa-b','x1',100,'2026-03-01','u-dir');
END $d$$q$, 'CPT_TROP_VERSE_ORIGINE');
SELECT pg_temp.doit_reussir('annulation « aucun versement » : sans créance', $q$INSERT INTO "CptAnnulationRemuneration" (id,"reglementId",date,motif,"sansVersement","creeParId") VALUES ('x2','r2','2026-03-01','Virement rejeté par la banque',true,'u-dir')$q$);
SELECT pg_temp.doit_echouer('pas de créance pour une annulation « aucun versement »', $q$INSERT INTO "CptTropVerse" (id,"partenaireId","annulationId",montant,date,"creeParId") VALUES ('t2','pa-a','x2',50,'2026-03-01','u-dir')$q$, 'CPT_TROP_VERSE_ORIGINE');
SELECT pg_temp.doit_reussir('versement fait : annulation et créance de 100 dans la même transaction', $q$DO $d$ BEGIN
  INSERT INTO "CptAnnulationRemuneration" (id,"reglementId",date,motif,"versementEffectue","creeParId") VALUES ('x1','r1','2026-03-01','Versé deux fois au courtier',true,'u-dir');
  INSERT INTO "CptTropVerse" (id,"partenaireId","annulationId",montant,date,"creeParId") VALUES ('t1','pa-a','x1',100,'2026-03-01','u-dir');
END $d$$q$);
SELECT pg_temp.doit_echouer('une seule créance par annulation', $q$INSERT INTO "CptTropVerse" (id,"partenaireId","annulationId",montant,date,"creeParId") VALUES ('t3','pa-a','x1',100,'2026-03-01','u-dir')$q$, 'CptTropVerse_annulationId_key');
SELECT pg_temp.doit_echouer('une créance ne se modifie pas (SQL direct)', $q$UPDATE "CptTropVerse" SET montant = 1 WHERE id = 't1'$q$, 'CPT_REMUNERATION_IMMUABLE');
SELECT pg_temp.doit_echouer('une créance ne se supprime pas, même avant la mise en service', $q$DELETE FROM "CptTropVerse" WHERE id = 't1'$q$, 'CPT_REMUNERATION_IMMUABLE');

-- 2. Réimputation (net payable : le contrôle « payable » est applicatif ; la base garde le dû de la ligne).
SELECT pg_temp.doit_echouer('l''auteur du règlement d''origine ne réimpute pas', $q$INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,nature,"creeParId") VALUES ('p0','t1','REIMPUTATION',10,'2026-03-02','Part réellement due','COMMISSION','u-test')$q$, 'CPT_TROP_VERSE_AUTEUR');
SELECT pg_temp.doit_echouer('réimputation sans affectation : refusée', $q$INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,nature,"creeParId") VALUES ('p0','t1','REIMPUTATION',10,'2026-03-02','Part réellement due','COMMISSION','u-dir')$q$, 'CPT_TROP_VERSE_AFFECTATION');
SELECT pg_temp.doit_echouer('réimputation sur une ligne d''une autre nature : refusée', $q$DO $d$ BEGIN
  INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,nature,"creeParId") VALUES ('p0','t1','REIMPUTATION',10,'2026-03-02','Part réellement due','COMMISSION','u-dir');
  INSERT INTO "CptAffectationReimputation" (id,"recuperationId","ligneRemunerationId",montant) VALUES ('ar0','p0','lh',10);
END $d$$q$, 'CPT_TROP_VERSE_AFFECTATION');
SELECT pg_temp.doit_echouer('motif trop court : refusé', $q$INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,nature,"creeParId") VALUES ('p0','t1','REIMPUTATION',10,'2026-03-02','court','COMMISSION','u-dir')$q$, 'CptRecuperationTropVerse_motif_check');
SELECT pg_temp.doit_reussir('réimputation de 70 sur la ligne de commission', $q$DO $d$ BEGIN
  INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,nature,"creeParId") VALUES ('p1','t1','REIMPUTATION',70,'2026-03-02','Part réellement due','COMMISSION','u-dir');
  INSERT INTO "CptAffectationReimputation" (id,"recuperationId","ligneRemunerationId",montant) VALUES ('ar1','p1','l1',70);
END $d$$q$);
SELECT pg_temp.doit_echouer('la réimputation compte dans le payé : un règlement qui dépasserait le dû est refusé', $q$DO $d$ BEGIN
  INSERT INTO "CptReglementPartenaire" (id,reference,"partenaireId",nature,montant,date,mode,"referenceReglement","creeParId") VALUES ('r3','CPR-2026-000003','pa-a','COMMISSION',931,'2026-03-03','VIREMENT','V-3','u-test');
  INSERT INTO "CptAffectationReglement" (id,"reglementId","ligneRemunerationId",montant) VALUES ('a3','r3','l1',931);
END $d$$q$, 'CPT_LIGNE_REMUNERATION_PAYE');

-- 3. Remboursement et plafonds.
SELECT pg_temp.doit_echouer('remboursement au-delà de la part « pas une prime » (20) : refusé', $q$INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,"encaissementId","creeParId") VALUES ('p2','t1','REMBOURSEMENT',25,'2026-03-03','Virement du courtier','e1','u-dir')$q$, 'CPT_TROP_VERSE_ENCAISSEMENT');
SELECT pg_temp.doit_echouer('remboursement sans encaissement : refusé', $q$INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,"creeParId") VALUES ('p2','t1','REMBOURSEMENT',5,'2026-03-03','Virement du courtier','u-dir')$q$, 'CptRecuperationTropVerse_type_check');
SELECT pg_temp.doit_reussir('remboursement de 20 lié à l''encaissement', $q$INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,"encaissementId","creeParId") VALUES ('p2','t1','REMBOURSEMENT',20,'2026-03-03','Virement du courtier','e1','u-dir')$q$);
SELECT pg_temp.doit_echouer('récupérations au-delà de la créance (70 + 20 + 11 > 100) : refusées', $q$DO $d$ BEGIN
  INSERT INTO "CptRecuperationTropVerse" (id,"tropVerseId",type,montant,date,motif,nature,"creeParId") VALUES ('p3','t1','REIMPUTATION',11,'2026-03-04','Part réellement due','COMMISSION','u-dir');
  INSERT INTO "CptAffectationReimputation" (id,"recuperationId","ligneRemunerationId",montant) VALUES ('ar3','p3','l1',11);
END $d$$q$, 'CPT_TROP_VERSE_DEPASSE');
SELECT pg_temp.doit_echouer('la part « pas une prime » liée ne peut pas redescendre', $q$UPDATE "CptEncaissement" SET "montantPasUnePrime" = 10, "resteARattacher" = 20 WHERE id = 'e1'$q$, 'CPT_TROP_VERSE_ENCAISSEMENT');
SELECT pg_temp.doit_echouer('une récupération ne se modifie pas (SQL direct)', $q$UPDATE "CptRecuperationTropVerse" SET montant = 1 WHERE id = 'p2'$q$, 'CPT_REMUNERATION_IMMUABLE');
SELECT pg_temp.doit_echouer('une récupération ne se supprime pas', $q$DELETE FROM "CptRecuperationTropVerse" WHERE id = 'p2'$q$, 'CPT_REMUNERATION_IMMUABLE');
SELECT pg_temp.doit_echouer('l''affectation d''une réimputation ne se modifie pas', $q$UPDATE "CptAffectationReimputation" SET montant = 1 WHERE id = 'ar1'$q$, 'CPT_REMUNERATION_IMMUABLE');
SELECT pg_temp.doit_echouer('l''affectation d''une réimputation ne se supprime pas', $q$DELETE FROM "CptAffectationReimputation" WHERE id = 'ar1'$q$, 'CPT_REMUNERATION_IMMUABLE');
SELECT pg_temp.doit_echouer('le caractère « versement fait » d''une annulation ne se modifie pas', $q$UPDATE "CptAnnulationRemuneration" SET "versementEffectue" = false, "sansVersement" = true WHERE id = 'x1'$q$, 'CPT_REMUNERATION_IMMUABLE');

-- 3 bis. Dates d'abandon posées par la base (C-43, migration 20261203090000_compta_dates_abandon).
CREATE FUNCTION pg_temp.attendre(p_condition boolean, p_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_condition IS NOT TRUE THEN RAISE EXCEPTION '%', p_message; END IF; END; $$;
SELECT pg_temp.doit_reussir('échéance annulée : date du jour posée par la base, gardée ensuite, effacée au retour', $q$DO $d$ BEGIN
  UPDATE "CptEcheance" SET etat = 'ANNULEE' WHERE id = 'ec1';
  PERFORM pg_temp.attendre((SELECT "abandonneeLe" = (now() AT TIME ZONE 'UTC')::date FROM "CptEcheance" WHERE id = 'ec1'), 'date du jour absente');
  UPDATE "CptEcheance" SET "abandonneeLe" = '2020-01-01', "majAt" = now() WHERE id = 'ec1';
  PERFORM pg_temp.attendre((SELECT "abandonneeLe" = (now() AT TIME ZONE 'UTC')::date FROM "CptEcheance" WHERE id = 'ec1'), 'la première date doit être gardée');
  UPDATE "CptEcheance" SET etat = 'OUVERTE' WHERE id = 'ec1';
  PERFORM pg_temp.attendre((SELECT "abandonneeLe" IS NULL FROM "CptEcheance" WHERE id = 'ec1'), 'date non effacée');
END $d$$q$);
SELECT pg_temp.doit_reussir('contrat résilié puis annulé : la première date reste ; retour en cours : effacée', $q$DO $d$ BEGIN
  UPDATE "CptContrat" SET statut = 'RESILIE', "abandonneLe" = '2026-03-15' WHERE id = 'k1';
  UPDATE "CptContrat" SET statut = 'ANNULE' WHERE id = 'k1';
  PERFORM pg_temp.attendre((SELECT "abandonneLe" = '2026-03-15' FROM "CptContrat" WHERE id = 'k1'), 'date fournie non gardée');
  UPDATE "CptContrat" SET statut = 'EN_COURS' WHERE id = 'k1';
  PERFORM pg_temp.attendre((SELECT "abandonneLe" IS NULL FROM "CptContrat" WHERE id = 'k1'), 'date non effacée');
END $d$$q$);

-- 3 ter. Alerte d'écart marquée traitée (C-44, migration 20261204090000_compta_ecarts_traites).
INSERT INTO "CptAlerteControle" (id,objet,"objetId",palier,detail) VALUES ('al1','ECART_REMUNERATION','k1|COMMISSION|50000','ALERTE','{}'), ('al2','ENCAISSEMENT_SANS_CONTRAT','e1','RELANCE',NULL);
SELECT pg_temp.doit_echouer('traitement incomplet (sans auteur) refusé', $q$UPDATE "CptAlerteControle" SET "traiteeAt" = now(), "motifTraitement" = 'Convention vérifiée' WHERE id = 'al1'$q$, 'CptAlerteControle_traitement_check');
SELECT pg_temp.doit_echouer('motif de traitement trop court refusé', $q$UPDATE "CptAlerteControle" SET "traiteeAt" = now(), "traiteeParId" = 'u-dir', "motifTraitement" = 'ok' WHERE id = 'al1'$q$, 'CptAlerteControle_traitement_check');
SELECT pg_temp.doit_echouer('seule une alerte d''écart se traite', $q$UPDATE "CptAlerteControle" SET "traiteeAt" = now(), "traiteeParId" = 'u-dir', "motifTraitement" = 'Convention vérifiée' WHERE id = 'al2'$q$, 'CptAlerteControle_traitement_check');
SELECT pg_temp.doit_reussir('alerte marquée traitée', $q$UPDATE "CptAlerteControle" SET "traiteeAt" = now(), "traiteeParId" = 'u-dir', "motifTraitement" = 'Convention vérifiée' WHERE id = 'al1'$q$);
SELECT pg_temp.doit_echouer('une alerte traitée ne redevient pas « à traiter »', $q$UPDATE "CptAlerteControle" SET "traiteeAt" = NULL, "traiteeParId" = NULL, "motifTraitement" = NULL WHERE id = 'al1'$q$, 'CPT_ALERTE_TRAITEE');
SELECT pg_temp.doit_echouer('la même alerte (contrat, nature, écart) n''est jamais recréée', $q$INSERT INTO "CptAlerteControle" (id,objet,"objetId",palier) VALUES ('al3','ECART_REMUNERATION','k1|COMMISSION|50000','ALERTE')$q$, 'CptAlerteControle_objet_objetId_palier_key');

-- 4. Après la mise en service, TRUNCATE aussi est interdit.
INSERT INTO "CptMiseEnService" ("activeeParId", "sauvegardeSha256") VALUES ('u-test', 'sha-synthetique');
SELECT pg_temp.doit_echouer('créances : TRUNCATE interdit après la mise en service', $q$TRUNCATE "CptTropVerse" CASCADE$q$, 'CPT_IMMUABLE');
SELECT pg_temp.doit_echouer('récupérations : TRUNCATE interdit après la mise en service', $q$TRUNCATE "CptRecuperationTropVerse" CASCADE$q$, 'CPT_IMMUABLE');
SELECT pg_temp.doit_echouer('affectations : TRUNCATE interdit après la mise en service', $q$TRUNCATE "CptAffectationReimputation"$q$, 'CPT_IMMUABLE');

SELECT CASE WHEN ok THEN 'OK ' ELSE 'KO ' END || nom || coalesce('  -> ' || detail, '') AS resultat FROM resultats;

DO $$
DECLARE n_ko int; n_total int;
BEGIN
  SELECT count(*) FILTER (WHERE NOT ok), count(*) INTO n_ko, n_total FROM resultats;
  IF n_ko > 0 THEN
    RAISE EXCEPTION 'Trop-versé : % contrôle(s) en échec sur %', n_ko, n_total;
  END IF;
  RAISE NOTICE 'Trop-versé : % contrôles réussis', n_total;
END $$;
