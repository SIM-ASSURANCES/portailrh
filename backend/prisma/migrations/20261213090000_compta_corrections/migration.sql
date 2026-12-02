-- Gestion Compta, GC-CORR (C-82) : la référence et la date de paiement déclarées sur la ligne d'un ACTE du bordereau sont enregistrées.
-- Colonnes facultatives, sans reprise : ces valeurs n'étaient pas gardées avant ce lot (rien n'est reconstitué ni inventé).
-- Les triggers d'ajout seul de "CptActe" et la garde de "CptActeAttente" couvrent ces colonnes sans modification. Rejouable.
ALTER TABLE "CptActe" ADD COLUMN IF NOT EXISTS "referencePaiementDeclaree" TEXT;
ALTER TABLE "CptActe" ADD COLUMN IF NOT EXISTS "datePaiementDeclaree" DATE;
ALTER TABLE "CptActeAttente" ADD COLUMN IF NOT EXISTS "referencePaiementDeclaree" TEXT;
ALTER TABLE "CptActeAttente" ADD COLUMN IF NOT EXISTS "datePaiementDeclaree" DATE;

CREATE INDEX IF NOT EXISTS "CptActe_referencePaiementDeclaree_idx" ON "CptActe"("referencePaiementDeclaree");
CREATE INDEX IF NOT EXISTS "CptActeAttente_referencePaiementDeclaree_idx" ON "CptActeAttente"("referencePaiementDeclaree");
