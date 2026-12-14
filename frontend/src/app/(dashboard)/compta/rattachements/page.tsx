import { redirect } from "next/navigation";

import { LiensExportCpt } from "@/components/compta/LiensExportCpt";
import { formaterDateCpt, formaterMontantCpt } from "@/components/compta/libellesProduction";
import { dateIsoAfficheeCpt, montantCentimesCpt } from "@/components/compta/libellesRemuneration";
import { Button, Input, PageHeader, StatCard } from "@/components/ui";
import { peutAccederRubriqueCompta } from "@/components/layout/navCompta";
import { getSession, hasPermission } from "@/lib/auth";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";
import {
  chargerTropVersesCpt,
  cleRattachementCpt,
  controlePayeurTropVerseCpt,
  mentionDateOrigineCpt,
  LIBELLE_METHODE_RATTACHEMENT_CPT,
  LIBELLE_NIVEAU_PREUVE_CPT,
  listerContratsACreerCpt,
  listerRattachementsValidesCpt,
  PERMISSION_ANNULATION_RATTACHEMENT_CPT,
  raisonBlocageAnnulationRattachementCpt,
  RATTACHEMENTS_VALIDES_AFFICHES_CPT,
  prisma,
  ENCAISSEMENTS_SANS_PROPOSITION_WHERE_CPT,
  RATTACHEMENTS_A_CONFIRMER_WHERE_CPT,
  RATTACHEMENTS_A_VALIDER_WHERE_CPT,
  refusLignesCouvertesCpt,
  refusValidationChequesCpt,
  type RattachementValideCpt,
} from "backend";

import { EncaissementsSansProposition } from "./EncaissementsSansProposition";
import { LancerRapprochementBouton } from "./LancerRapprochementBouton";
import { RattachementsValides, type RattachementValideLigne } from "./RattachementsValides";
import { TableRattachements, type LigneRattachementCpt } from "./TableRattachements";

const LIGNES_MAX = 100;
const SANS_PROPOSITION_MAX = 50;

const A_CONFIRMER = RATTACHEMENTS_A_CONFIRMER_WHERE_CPT;
const A_VALIDER = RATTACHEMENTS_A_VALIDER_WHERE_CPT;
const SANS_PROPOSITION = ENCAISSEMENTS_SANS_PROPOSITION_WHERE_CPT;

/**
 * Rattachements (lot GC-5d, docs/PLAN_GESTION_COMPTA.md) : le moteur propose, le commercial confirme avec le reçu (étape 1), le RFCRH
 * valide ou rejette (étape 2). Seul un rattachement VALIDÉ rend la prime payée. Lecture : `cpt.consulter` (layout, revérifiée ici) ;
 * chaque action est reverifiée côté serveur par sa propre permission, les boutons masqués ne sont qu'un confort.
 */
export default async function RattachementsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getSession();
  if (!session || !peutAccederRubriqueCompta("rattachements", (p) => hasPermission(session, p))) redirect("/?error=acces_refuse_compta");

  const peutConfirmer = hasPermission(session, "cpt.confirmer_rattachement");
  const peutValider = hasPermission(session, "cpt.valider_rattachement");
  const peutIdentifier = hasPermission(session, "cpt.identifier_encaissement") && peutConfirmer;
  const peutClasser = hasPermission(session, "cpt.classer_pas_une_prime");
  const peutSignaler = hasPermission(session, "cpt.identifier_encaissement");
  const peutLancer = hasPermission(session, "cpt.identifier_encaissement") || peutValider || hasPermission(session, "cpt.importer_releves");
  const peutAnnuler = hasPermission(session, PERMISSION_ANNULATION_RATTACHEMENT_CPT);
  const recherche = await searchParams;
  const q = typeof recherche.q === "string" ? recherche.q.slice(0, 60) : "";

  const inclusion = {
    encaissement: { select: { reference: true, dateValeur: true, dateOrigine: true, payeur: true } },
    echeance: { select: { rang: true, contrat: { select: { numPolice: true, client: { select: { nom: true } } } } } },
    confirmePar: { select: { fullName: true } },
  } as const;

  const [nbSansProposition, nbAConfirmer, nbAValider, aConfirmer, aValider, sansProposition] = await Promise.all([
    prisma.cptEncaissement.count({ where: SANS_PROPOSITION }),
    prisma.cptRattachement.count({ where: A_CONFIRMER }),
    prisma.cptRattachement.count({ where: A_VALIDER }),
    prisma.cptRattachement.findMany({ where: A_CONFIRMER, orderBy: [{ creeAt: "asc" }, { id: "asc" }], take: LIGNES_MAX, include: inclusion }),
    prisma.cptRattachement.findMany({ where: A_VALIDER, orderBy: [{ creeAt: "asc" }, { id: "asc" }], take: LIGNES_MAX, include: inclusion }),
    prisma.cptEncaissement.findMany({
      where: SANS_PROPOSITION,
      orderBy: [{ dateValeur: "asc" }, { reference: "asc" }],
      take: SANS_PROPOSITION_MAX,
      select: { id: true, reference: true, dateValeur: true, dateOrigine: true, payeur: true, libelle: true, telephone: true, montant: true, resteARattacher: true },
    }),
  ]);

  // Les créances trop-versé sont une information de rémunération (C-36) : proposées seulement à qui la voit.
  const creances = peutClasser && peutVoirRemunerationCpt(session) ? await chargerTropVersesCpt(prisma, { seulementOuvertes: true }) : [];

  // C-83 : rattachements validés (annulables) et annulés, les plus récents ; recherche par police ou référence.
  const [valides, annules] = await Promise.all([listerRattachementsValidesCpt(prisma, { annules: false, q }), listerRattachementsValidesCpt(prisma, { annules: true, q })]);
  const enCarte = (r: RattachementValideCpt): RattachementValideLigne => ({
    id: r.id,
    encaissement: r.encaissement,
    dateValeur: dateIsoAfficheeCpt(r.dateValeur),
    payeur: r.payeur ?? "payeur non indiqué",
    police: r.police,
    client: r.client,
    rang: r.rang,
    montant: `${montantCentimesCpt(r.montant)} FCFA`,
    valide: `le ${dateIsoAfficheeCpt(r.valideLe)}${r.validePar ? ` par ${r.validePar}` : ""}`,
    confirmePar: r.confirmePar,
    cheque: r.cheque,
    annulation: r.annulation ? `Annulé le ${dateIsoAfficheeCpt(r.annulation.date)} par ${r.annulation.auteur}` : null,
    motifAnnulation: r.annulation?.motif ?? null,
    taxe: r.taxe.lignes > 0 ? `${montantCentimesCpt(r.taxe.montant)} FCFA (${r.taxe.declarees > 0 ? "déjà déclarée" : "pas encore déclarée"})` : null,
    blocage: raisonBlocageAnnulationRattachementCpt({ statut: "VALIDE", annule: r.annulation !== null, valideParId: r.valideParId, confirmeParId: r.confirmeParId }, session.user.id),
  });

  // GC-4f : mêmes gardes que les actions serveur, pour griser le bouton avec la raison.
  const [chequesNonRetrouves, lignesCouvertes] = await Promise.all([
    refusValidationChequesCpt(prisma, aValider.map((r) => r.encaissementId)),
    refusLignesCouvertesCpt(prisma, [...aConfirmer, ...aValider]),
  ]);

  // C-88 : signalements « contrat à créer » des encaissements affichés, et produits proposés au formulaire.
  const [signales, produits] = await Promise.all([
    listerContratsACreerCpt(prisma, { encaissementIds: sansProposition.map((e) => e.id) }),
    peutSignaler ? prisma.cptProduit.findMany({ orderBy: { code: "asc" }, select: { code: true, libelle: true } }) : [],
  ]);

  const enLigne = (r: (typeof aConfirmer)[number]): LigneRattachementCpt => ({
    blocage:
      lignesCouvertes.get(cleRattachementCpt(r)) ?? (r.statut === "CONFIRME" || r.niveauPreuve === "PREUVE" ? (chequesNonRetrouves.get(r.encaissementId) ?? null) : null),
    id: r.id,
    groupe: r.groupe,
    encaissement: r.encaissement.reference,
    dateValeur: mentionDateOrigineCpt(formaterDateCpt(r.encaissement.dateValeur), r.encaissement.dateOrigine ? formaterDateCpt(r.encaissement.dateOrigine) : null),
    payeur: r.encaissement.payeur ?? "—",
    police: r.echeance.contrat.numPolice,
    client: r.echeance.contrat.client.nom,
    rang: r.echeance.rang,
    montant: formaterMontantCpt(r.montant),
    methode: LIBELLE_METHODE_RATTACHEMENT_CPT[r.methode],
    niveau: LIBELLE_NIVEAU_PREUVE_CPT[r.niveauPreuve],
    justification: r.justification,
    recu: r.recuReference ?? (r.recuPieceId ? "pièce jointe" : null),
    confirmePar: r.confirmePar?.fullName ?? null,
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        title="Rattachements"
        description="Le moteur propose, le commercial confirme avec le reçu, le RFCRH valide : seule une validation rend une prime payée."
        actions={peutLancer ? <LancerRapprochementBouton /> : undefined}
      />
      <div className="flex flex-col gap-1">
        <LiensExportCpt liste="rattachements" libelle="À confirmer" filtres={{ vue: "a-confirmer" }} />
        <LiensExportCpt liste="rattachements" libelle="À valider" filtres={{ vue: "a-valider" }} />
        <LiensExportCpt liste="sans-proposition" libelle="Sans proposition" />
        <LiensExportCpt liste="rattachements" libelle="Validés" filtres={{ vue: "valides", q }} />
        <LiensExportCpt liste="rattachements" libelle="Annulés" filtres={{ vue: "annules", q }} />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon="wallet" label="Encaissements sans proposition" value={nbSansProposition.toLocaleString("fr-FR")} tone={nbSansProposition > 0 ? "warning" : "success"} />
        <StatCard icon="check-circle" label="Propositions à confirmer" value={nbAConfirmer.toLocaleString("fr-FR")} tone={nbAConfirmer > 0 ? "warning" : "success"} />
        <StatCard icon="shield-check" label="Rattachements à valider" value={nbAValider.toLocaleString("fr-FR")} tone={nbAValider > 0 ? "warning" : "success"} />
      </div>

      <section className="space-y-3" data-rattachements-a-confirmer>
        <h2 className="text-base font-bold text-foreground">À confirmer par le commercial (étape 1)</h2>
        <p className="text-sm text-muted-foreground">Déductions, propositions probables et suggestions retenues : confirmez avec la référence du reçu.</p>
        <TableRattachements mode="confirmer" rows={aConfirmer.map(enLigne)} peutAgir={peutConfirmer} />
        {nbAConfirmer > LIGNES_MAX && <p className="text-xs text-muted-foreground">Les {LIGNES_MAX} plus anciennes sont affichées.</p>}
      </section>

      <section className="space-y-3" data-rattachements-a-valider>
        <h2 className="text-base font-bold text-foreground">À valider par le RFCRH (étape 2)</h2>
        <p className="text-sm text-muted-foreground">Preuves directes et propositions confirmées. Le compte qui a confirmé ne peut pas valider.</p>
        <TableRattachements mode="valider" rows={aValider.map(enLigne)} peutAgir={peutValider} />
        {nbAValider > LIGNES_MAX && <p className="text-xs text-muted-foreground">Les {LIGNES_MAX} plus anciens sont affichés.</p>}
      </section>

      <section className="space-y-3" data-rattachements-valides>
        <h2 className="text-base font-bold text-foreground">Rattachements validés</h2>
        <p className="text-sm text-muted-foreground">
          Une validation erronée s&apos;annule sans rien effacer (motif écrit) : l&apos;échéance redevient due. Jamais par la personne qui a validé ou confirmé.
        </p>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <Input name="q" label="Police ou référence d'encaissement" defaultValue={q} maxLength={60} />
          </div>
          <Button type="submit" variant="secondary">
            Chercher
          </Button>
        </form>
        <RattachementsValides rows={valides.lignes.map(enCarte)} peutAnnuler={peutAnnuler} vide="Aucun rattachement validé." />
        {valides.total > RATTACHEMENTS_VALIDES_AFFICHES_CPT && <p className="text-xs text-muted-foreground">Les {RATTACHEMENTS_VALIDES_AFFICHES_CPT} plus récents sur {valides.total} : précisez la recherche.</p>}
        {annules.total > 0 && (
          <div className="space-y-2" data-rattachements-annules>
            <h3 className="text-sm font-bold text-foreground">Annulés ({annules.total})</h3>
            <RattachementsValides rows={annules.lignes.map(enCarte)} peutAnnuler={false} vide="" />
          </div>
        )}
      </section>

      <section className="space-y-3" data-rattachements-sans-proposition>
        <h2 className="text-base font-bold text-foreground">Encaissements sans proposition</h2>
        <p className="text-sm text-muted-foreground">
          Aucune proposition en cours : demandez des suggestions, identifiez-les à la main, ou classez-les « pas une prime » avec un motif.
        </p>
        <EncaissementsSansProposition
          aujourdhui={formaterDateCpt(new Date())}
          peutIdentifier={peutIdentifier}
          peutClasser={peutClasser}
          peutSignaler={peutSignaler}
          produits={produits}
          creances={creances.map((c) => ({
            id: c.id,
            libelle: `${c.partenaireNom} · ${c.reglementReference} · reste ${montantCentimesCpt(c.reste)} FCFA`,
          }))}
          rows={sansProposition.map((e) => ({
            id: e.id,
            reference: e.reference,
            dateValeur: mentionDateOrigineCpt(formaterDateCpt(e.dateValeur), e.dateOrigine ? formaterDateCpt(e.dateOrigine) : null),
            payeur: e.payeur ?? "—",
            telephone: e.telephone ?? "",
            montant: formaterMontantCpt(e.montant),
            reste: formaterMontantCpt(e.resteARattacher),
            resteBrut: e.resteARattacher.toString(),
            contratSignale: signales.lignes
              .filter((s) => s.encaissementId === e.id)
              .map((s) => `Contrat signalé à créer le ${formaterDateCpt(s.signaleLe)}${s.signalePar ? ` par ${s.signalePar}` : ""} : la production ne l'a pas encore traité.`)[0] ?? null,
            // C-81 : contrôle du payeur calculé ici pour chaque créance proposée (avertissement, jamais un blocage).
            controlesPayeur: Object.fromEntries(creances.map((c) => [c.id, { partenaire: c.partenaireNom, ...controlePayeurTropVerseCpt(e, c.partenaireNom) }])),
          }))}
        />
        {nbSansProposition > SANS_PROPOSITION_MAX && <p className="text-xs text-muted-foreground">Les {SANS_PROPOSITION_MAX} plus anciens sont affichés.</p>}
      </section>
    </div>
  );
}
