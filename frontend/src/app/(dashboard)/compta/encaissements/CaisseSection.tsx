import Link from "next/link";

import { TableCartesCpt } from "@/components/compta/TableCartesCpt";
import { formaterDateCpt, formaterMontantCpt } from "@/components/compta/libellesProduction";
import { Badge } from "@/components/ui";
import { chargerChequesEtEspecesCpt, chargerParametresCpt, chargerRemisesCpt, prisma, TYPES_COMPTE_DE_REMISE_CPT, type ChequeSuiviCpt, type RemiseSuivieCpt } from "backend";

import { ImpayeCheque, RapprocherLigne, RemiseForm, SaisieCaisseForm, type PieceARemettreVue } from "./CaisseForms";

const jourFr = (iso: string | null) => (iso ? formaterDateCpt(new Date(`${iso}T00:00:00.000Z`)) : "—");
const RAISON_SAISIE = "La saisie et la remise en banque sont réservées aux comptes qui importent les relevés d'encaissement.";
const RAISON_IMPAYE = "Un impayé est déclaré par les comptes qui classent une somme « pas une prime ».";

const VIDE = "rounded-lg border border-border bg-muted/40 px-4 py-4 text-center text-sm text-muted-foreground";
const CADRE = "overflow-x-auto rounded-xl border border-border bg-card shadow-elevated";
const TETE = "border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground";

/**
 * Chèques et espèces (lot GC-4f), dans l'écran « Encaissements » : saisie, bordereau de remise, remises non retrouvées sur un relevé,
 * chèques par statut. Lecture : `cpt.consulter` (vérifiée par la page). Les boutons sans droit restent visibles et grisés.
 */
export async function CaisseSection({ peutSaisir, peutImpaye }: { peutSaisir: boolean; peutImpaye: boolean }) {
  const delai = (await chargerParametresCpt(prisma))["remise.delai_alerte_jours"];
  const [comptes, pieces, remises] = await Promise.all([
    prisma.cptCompte.findMany({ where: { actif: true, type: { in: ["CAISSE", ...TYPES_COMPTE_DE_REMISE_CPT] } }, orderBy: { libelle: "asc" }, select: { id: true, libelle: true, type: true } }),
    chargerChequesEtEspecesCpt(prisma),
    chargerRemisesCpt(prisma, { delaiJours: delai, avecCandidates: true }),
  ]);
  const caisses = comptes.filter((c) => c.type === "CAISSE").map((c) => ({ value: c.id, label: c.libelle }));
  const banques = comptes.filter((c) => c.type !== "CAISSE").map((c) => ({ value: c.id, label: c.libelle }));
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const raisonCaisse = caisses.length === 0 ? "Créez d'abord un compte de type Caisse dans Référentiels > Comptes." : null;
  const raisonSaisie = !peutSaisir ? RAISON_SAISIE : raisonCaisse;
  const raisonRemise = !peutSaisir ? RAISON_SAISIE : (raisonCaisse ?? (banques.length === 0 ? "Créez d'abord un compte de banque dans Référentiels > Comptes." : null));

  const aRemettre: PieceARemettreVue[] = [
    ...pieces.recus.map((c) => ({
      encaissementId: c.encaissementId,
      genre: "CHEQUE" as const,
      compteId: c.compteId,
      libelle: `Chèque n° ${c.numero} · ${c.tireur} · reçu le ${jourFr(c.dateReception)}`,
      montant: `${formaterMontantCpt(c.montant)} FCFA`,
      valeur: Number(c.montant),
    })),
    ...pieces.especes.map((e) => ({
      encaissementId: e.encaissementId,
      genre: "ESPECES" as const,
      compteId: e.compteId,
      libelle: `Reçu n° ${e.numero} · ${e.payeur} · du ${jourFr(e.date)}`,
      montant: `${formaterMontantCpt(e.montant)} FCFA`,
      valeur: Number(e.montant),
    })),
  ];
  const nbOuvertes = remises.nbEnAttente + remises.nbNonRetrouvees;

  return (
    <section id="caisse" className="scroll-mt-24 space-y-4" data-caisse>
      <div>
        <h2 className="text-base font-bold text-foreground">Chèques et espèces</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Un chèque ou un reçu d&apos;espèces crée tout de suite un encaissement à rattacher. La remise en banque ne crée pas de seconde prime : la ligne du relevé de la banque est
          reconnue comme un virement interne (même montant, 3 jours au plus), sinon elle se rapproche à la main ici. Un chèque comme un reçu d&apos;espèces ne se valide qu&apos;une
          fois sa remise retrouvée sur un relevé.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SaisieCaisseForm genre="CHEQUE" caisses={caisses} aujourdhui={aujourdhui} raisonRefus={raisonSaisie} />
        <SaisieCaisseForm genre="ESPECES" caisses={caisses} aujourdhui={aujourdhui} raisonRefus={raisonSaisie} />
      </div>
      <RemiseForm caisses={caisses} banques={banques} pieces={aRemettre} aujourdhui={aujourdhui} raisonRefus={raisonRemise} />

      <div className="space-y-2" data-remises-ouvertes={nbOuvertes}>
        <h3 className="text-sm font-bold text-foreground">Remises non retrouvées sur un relevé ({nbOuvertes.toLocaleString("fr-FR")})</h3>
        <p className="text-sm text-muted-foreground">
          Signalées au bout de {delai} jours (aussi au contrôle hebdomadaire). Ne rattachez jamais à un contrat le crédit de la banque qui correspond à une remise : la prime serait
          comptée deux fois.
        </p>
        {remises.nonRetrouvees.length === 0 ? (
          <p className={VIDE}>Aucune remise en attente d&apos;un relevé.</p>
        ) : (
          <ul className="space-y-3">
            {remises.nonRetrouvees.map((r) => (
              <li key={r.id} className="space-y-2 rounded-xl border border-border bg-card p-4 shadow-elevated" data-remise={r.reference} data-remise-etat={r.etat}>
                <ResumeRemise r={r} />
                {r.candidates.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aucune ligne de ce montant sur le compte « {r.compteBanque} ».</p>
                ) : (
                  <ul className="space-y-2">
                    {r.candidates.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm" data-candidate={c.reference}>
                        <span className="min-w-0 break-all">
                          {c.reference} · {jourFr(c.date)} · {c.referenceReleve}
                          {c.libelle ? ` · ${c.libelle}` : ""}
                        </span>
                        <RapprocherLigne remiseId={r.id} encaissementId={c.id} raisonRefus={!peutSaisir ? RAISON_SAISIE : c.refus} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2" data-cheques-recus={pieces.nbRecus}>
        <h3 className="text-sm font-bold text-foreground">Chèques reçus, non remis ({pieces.nbRecus.toLocaleString("fr-FR")})</h3>
        <TableCheques cheques={pieces.recus} colonne="Remise" cellule={() => "À remettre en banque"} vide="Aucun chèque en attente de remise." />
      </div>

      <div className="space-y-2" data-cheques-remis={pieces.nbRemis}>
        <h3 className="text-sm font-bold text-foreground">Chèques remis en banque ({pieces.nbRemis.toLocaleString("fr-FR")})</h3>
        <TableCheques
          cheques={pieces.remis}
          colonne="Impayé"
          cellule={(c) => <ImpayeCheque chequeId={c.id} numero={c.numero} aujourdhui={aujourdhui} raisonRefus={!peutImpaye ? RAISON_IMPAYE : c.refusImpaye} />}
          vide="Aucun chèque remis."
        />
      </div>

      <div className="space-y-2" data-cheques-impayes={pieces.nbImpayes}>
        <h3 className="text-sm font-bold text-foreground">Chèques impayés ({pieces.nbImpayes.toLocaleString("fr-FR")})</h3>
        <TableCheques cheques={pieces.impayes} colonne="Impayé" cellule={(c) => `Le ${jourFr(c.dateImpaye)} : ${c.motifImpaye ?? ""}`} vide="Aucun chèque impayé." />
      </div>

      {remises.retrouvees.length > 0 && (
        <details data-remises-retrouvees={remises.nbRetrouvees}>
          <summary className="cursor-pointer text-sm font-semibold text-primary">Remises retrouvées sur un relevé ({remises.nbRetrouvees.toLocaleString("fr-FR")})</summary>
          <ul className="mt-2 space-y-2">
            {remises.retrouvees.map((r) => (
              <li key={r.id} className="rounded-xl border border-border bg-card p-3" data-remise={r.reference} data-remise-etat={r.etat}>
                <ResumeRemise r={r} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function ResumeRemise({ r }: { r: RemiseSuivieCpt }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="font-bold text-foreground">{r.reference}</span>
      <span>
        {r.type === "CHEQUES" ? "Remise de chèques" : "Dépôt d'espèces"} du {jourFr(r.date)}
        {r.numeroBordereau ? ` · bordereau ${r.numeroBordereau}` : ""}
      </span>
      <span className="font-semibold tabular-nums">{formaterMontantCpt(r.total)} FCFA</span>
      <span className="text-muted-foreground">
        {r.nbPieces} pièce(s) · {r.compteCaisse} → {r.compteBanque}
        {r.nbImpayes > 0 ? ` · dont ${r.nbImpayes} impayé(s)` : ""}
      </span>
      {r.etat === "RETROUVEE" ? (
        <Badge variant="success">{`Retrouvée : ${r.ligneReleve?.reference} du ${jourFr(r.ligneReleve?.date ?? null)}`}</Badge>
      ) : r.etat === "NON_RETROUVEE" ? (
        <Badge variant="danger">{`Non retrouvée depuis ${r.age} jours`}</Badge>
      ) : (
        <Badge variant="warning">En attente du relevé</Badge>
      )}
    </div>
  );
}

function TableCheques({ cheques, colonne, cellule, vide }: { cheques: ChequeSuiviCpt[]; colonne: string; cellule: (c: ChequeSuiviCpt) => React.ReactNode; vide: string }) {
  if (cheques.length === 0) return <p className={VIDE}>{vide}</p>;
  return (
    <TableCartesCpt className={CADRE}>
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className={TETE}>
          <tr>
            {["Chèque", "Tireur", "Reçu le", "Encaissement", "Montant", "Remis le", colonne].map((t) => (
              <th key={t} className="px-3 py-2">
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cheques.map((c) => (
            <tr key={c.id} className="border-b border-border align-top last:border-0" data-cheque={c.numero} data-cheque-statut={c.statut}>
              <td className="whitespace-nowrap px-3 py-2 font-semibold text-foreground">
                {c.numero}
                {c.avecPhoto && (
                  <Link href={`/api/compta/cheques/${c.id}/piece`} target="_blank" prefetch={false} className="block text-xs font-semibold text-primary hover:underline" data-photo-cheque>
                    Voir la photo
                  </Link>
                )}
              </td>
              <td className="px-3 py-2">
                {c.tireur}
                {c.referenceClient && <span className="block text-xs text-muted-foreground">{c.referenceClient}</span>}
              </td>
              <td className="whitespace-nowrap px-3 py-2">{jourFr(c.dateReception)}</td>
              <td className="whitespace-nowrap px-3 py-2">{c.encaissementReference}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{formaterMontantCpt(c.montant)}</td>
              <td className="whitespace-nowrap px-3 py-2">{jourFr(c.dateRemise)}</td>
              <td className="max-w-xs px-3 py-2">{cellule(c)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableCartesCpt>
  );
}
