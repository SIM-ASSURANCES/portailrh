import { redirect } from "next/navigation";

import { PageHeader } from "@/components/ui";
import { peutAccederRubriqueCompta } from "@/components/layout/navCompta";
import { getSession, hasPermission } from "@/lib/auth";
import { CHAMPS_PRODUCTION_CPT, CHAMPS_RELEVE_CPT, chargerParametresCpt, CPT_PARAMETRES, FORMATS_DATE_CPT, LIBELLE_TYPE_IMPORT_CPT, prisma, TYPES_RELEVE_CPT, type TypeImportCpt } from "backend";

import { DelaiRemise } from "./DelaiRemise";
import { FormatsImport, type FormatRow } from "./FormatsImport";
import { FormatsRelevesProposes } from "./FormatsRelevesProposes";
import { NouveauFormatProduction } from "./NouveauFormatProduction";
import { ToleranceEcart } from "./ToleranceEcart";

/**
 * Paramètres de Gestion Compta : formats d'import (lot GC-3i) et tolérance des écarts de rémunération (C-44). Lecture : `cpt.consulter` (layout, revérifiée ici). Écriture :
 * `cpt.parametrer`, revérifiée par chaque Server Action — le formulaire et les boutons masqués ne sont qu'un confort. Les taux de
 * taxe, comptes et conventions se règlent dans « Référentiels ».
 */
export default async function ParametresPage() {
  const session = await getSession();
  if (!session || !peutAccederRubriqueCompta("parametres", (p) => hasPermission(session, p))) {
    redirect("/?error=acces_refuse_compta");
  }
  const peutEcrire = hasPermission(session, "cpt.parametrer");

  const formats = await prisma.cptFormatImport.findMany({ orderBy: [{ type: "asc" }, { parDefaut: "desc" }, { nom: "asc" }] });
  const parametres = await chargerParametresCpt(prisma);
  const tolerance = parametres["remuneration.tolerance_ecart_fcfa"];
  const delaiRemise = parametres["remise.delai_alerte_jours"];
  const libelleTolerance = CPT_PARAMETRES.find((p) => p.cle === "remuneration.tolerance_ecart_fcfa")!.libelle;
  const rows: FormatRow[] = formats.map((f) => ({
    id: f.id,
    typeLibelle: LIBELLE_TYPE_IMPORT_CPT[f.type as TypeImportCpt] ?? f.type,
    nom: f.nom,
    ligneEntete: f.ligneEntete,
    nbColonnes: Array.isArray(f.colonnes) ? f.colonnes.length : 0,
    parDefaut: f.parDefaut,
    actif: f.actif,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        title="Paramètres"
        description="Formats d'import des fichiers (quelle colonne alimente quel champ) et tolérance des écarts avec les conventions. Ces réglages se font ici, jamais dans le code."
      />

      <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-elevated" data-parametre-tolerance>
        <h2 className="text-base font-bold text-foreground">Écarts avec les conventions</h2>
        <p className="text-sm text-muted-foreground">
          {libelleTolerance}. Un écart couvert par la tolérance ne crée plus d&apos;alerte à l&apos;import et sort de la liste « à traiter » du contrôle hebdomadaire, sans être
          effacé.
        </p>
        <ToleranceEcart valeur={tolerance} peutEcrire={peutEcrire} key={tolerance} />
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-elevated" data-parametre-delai-remise>
        <h2 className="text-base font-bold text-foreground">Remises en banque</h2>
        <p className="text-sm text-muted-foreground">
          Une remise de chèques ou un dépôt d&apos;espèces qu&apos;aucune ligne de relevé n&apos;a rejoint au bout de ce délai est signalé au contrôle hebdomadaire et sur l&apos;écran
          « Encaissements ».
        </p>
        <DelaiRemise valeur={delaiRemise} peutEcrire={peutEcrire} key={delaiRemise} />
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-foreground">Formats d&apos;import</h2>
        <FormatsImport rows={rows} peutEcrire={peutEcrire} />
      </section>

      <FormatsRelevesProposes
        peutEcrire={peutEcrire}
        types={TYPES_RELEVE_CPT.map((type) => ({
          type,
          libelle: LIBELLE_TYPE_IMPORT_CPT[type],
          nbFormats: formats.filter((f) => f.type === type).length,
        }))}
      />

      {peutEcrire ? (
        <>
          <NouveauFormatProduction
            champs={CHAMPS_PRODUCTION_CPT.map((c) => ({ champ: c.champ, libelle: c.libelle, type: c.type, obligatoire: c.obligatoire }))}
            formatsDate={[...FORMATS_DATE_CPT]}
          />
          <NouveauFormatProduction
            champs={CHAMPS_RELEVE_CPT.map((c) => ({ champ: c.champ, libelle: c.libelle, type: c.type, obligatoire: c.obligatoire }))}
            formatsDate={[...FORMATS_DATE_CPT]}
            typesReleve={TYPES_RELEVE_CPT.map((type) => ({ type, libelle: LIBELLE_TYPE_IMPORT_CPT[type] }))}
          />
        </>
      ) : (
        <p className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          La création et la modification des formats sont réservées aux comptes qui paramètrent le module.
        </p>
      )}
    </div>
  );
}
