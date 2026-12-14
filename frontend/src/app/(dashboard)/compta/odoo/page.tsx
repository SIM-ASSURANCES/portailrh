import { redirect } from "next/navigation";

import { LiensExportCpt } from "@/components/compta/LiensExportCpt";
import { formaterDateCpt, formaterMontantCpt } from "@/components/compta/libellesProduction";
import { TableCartesCpt } from "@/components/compta/TableCartesCpt";
import { PageHeader } from "@/components/ui";
import { peutAccederRubriqueCompta } from "@/components/layout/navCompta";
import { getSession, hasPermission } from "@/lib/auth";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";
import { ENCAISSEMENTS_NON_COMPTABILISES_WHERE_CPT, prisma, QUITTANCES_NON_COMPTABILISEES_WHERE_CPT, REGLEMENTS_NON_COMPTABILISES_WHERE_CPT } from "backend";

const LIGNES = 50;
const CADRE = "overflow-x-auto rounded-xl border border-border bg-card shadow-elevated";
const THEAD = "border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground";

/** Non comptabilisés (GC-10 10d) : ce qui n'a pas de numéro de pièce Odoo. Liste et export seulement ; le format Odoo viendra en 10e. */
export default async function NonComptabilisesPage() {
  const session = await getSession();
  if (!session || !peutAccederRubriqueCompta("odoo", (p) => hasPermission(session, p))) redirect("/?error=acces_refuse_compta");
  const remuneration = peutVoirRemunerationCpt(session);
  const [nbEnc, encaissements, nbQuittances, quittances, nbReglements, reglements] = await Promise.all([
    prisma.cptEncaissement.count({ where: ENCAISSEMENTS_NON_COMPTABILISES_WHERE_CPT }),
    prisma.cptEncaissement.findMany({ where: ENCAISSEMENTS_NON_COMPTABILISES_WHERE_CPT, orderBy: [{ dateValeur: "asc" }, { reference: "asc" }], take: LIGNES, include: { compte: { select: { libelle: true } } } }),
    prisma.cptDeclarationTca.count({ where: QUITTANCES_NON_COMPTABILISEES_WHERE_CPT }),
    prisma.cptDeclarationTca.findMany({ where: QUITTANCES_NON_COMPTABILISEES_WHERE_CPT, orderBy: { mois: "asc" }, take: LIGNES }),
    remuneration ? prisma.cptReglementPartenaire.count({ where: REGLEMENTS_NON_COMPTABILISES_WHERE_CPT }) : 0,
    remuneration ? prisma.cptReglementPartenaire.findMany({ where: REGLEMENTS_NON_COMPTABILISES_WHERE_CPT, orderBy: [{ date: "asc" }, { id: "asc" }], take: LIGNES, include: { partenaire: { select: { nom: true } } } }) : [],
  ]);

  const bloc = (code: string, titre: string, total: number, entetes: string[], lignes: { cle: string; valeurs: string[] }[]) => (
    <section className="space-y-2" data-non-comptabilises={code} data-total={total}>
      <h2 className="text-base font-bold text-foreground">
        {titre} : {total.toLocaleString("fr-FR")}
      </h2>
      <LiensExportCpt liste={`non-comptabilises-${code}`} />
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">Rien à comptabiliser.</p>
      ) : (
        <TableCartesCpt className={CADRE}>
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className={THEAD}>
              <tr>
                {entetes.map((e) => (
                  <th key={e} className="px-3 py-2">
                    {e}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l.cle} className="border-b border-border last:border-0">
                  {l.valeurs.map((v, i) => (
                    <td key={i} className="px-3 py-2">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableCartesCpt>
      )}
      {total > lignes.length && <p className="text-xs text-muted-foreground">Les {lignes.length} plus anciennes sont affichées ; l&apos;export les contient toutes.</p>}
    </section>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader title="Comptabilité (Odoo) — non comptabilisés" description="Encaissements, règlements aux partenaires et quittances de taxe sans numéro de pièce Odoo. Les écritures au format Odoo ne sont pas encore construites." />
      {bloc("encaissements", "Encaissements", nbEnc, ["Référence", "Date", "Compte", "Montant (FCFA)"], encaissements.map((e) => ({ cle: e.id, valeurs: [e.reference, formaterDateCpt(e.dateValeur), e.compte.libelle, formaterMontantCpt(e.montant)] })))}
      {remuneration ? (
        bloc("reglements", "Règlements aux partenaires", nbReglements, ["Référence", "Date", "Partenaire", "Montant (FCFA)"], reglements.map((r) => ({ cle: r.id, valeurs: [r.reference, formaterDateCpt(r.date), r.partenaire.nom, formaterMontantCpt(r.montant)] })))
      ) : (
        <p className="text-sm text-muted-foreground" data-reglements-reserves>
          Les règlements aux partenaires sont réservés aux comptes qui lisent la rémunération.
        </p>
      )}
      {bloc("quittances", "Quittances de taxe", nbQuittances, ["Déclaration", "Mois", "Quittance", "Montant (FCFA)"], quittances.map((d) => ({ cle: d.id, valeurs: [d.reference, formaterDateCpt(d.mois), d.quittanceNumero ?? "—", formaterMontantCpt(d.quittanceMontant)] })))}
    </div>
  );
}
