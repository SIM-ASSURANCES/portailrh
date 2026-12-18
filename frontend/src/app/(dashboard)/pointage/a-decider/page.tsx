import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { VARIANTE_STATUT_CONGE } from "@/components/conges/statutConge";
import { getSession } from "@/lib/auth";
import { estResponsableDecideur } from "@/lib/pointage/responsable";
import {
  LIBELLE_NATURE_CONGE,
  LIBELLE_STATUT_CONGE,
  LIBELLE_STATUT_JUSTIFICATION,
  PERMISSION_DG_CONGE,
  PERMISSION_ETAPE_RH_CONGE,
  ROUTE_A_DECIDER,
  dateCourte,
  descriptionAnomalie,
  presentationCollaborateur,
  routeConge,
} from "backend";
import {
  chargerComptesRH,
  chargerJustificationsDecideur,
  decideurDuCollaborateur,
  estDecideurJustifications,
  type JustificationAvecContexte,
} from "@/lib/justificationsPointage";
import { frDate, frDateInstant, libelleJours } from "@/lib/pointage/conges/format";
import { chargerFileDecisionConges } from "@/lib/pointage/conges/lecture";
import { VARIANTE_STATUT_JUSTIFICATION } from "@/components/pointage/justificationStatut";

import { DecisionJustification } from "./DecisionJustification";

/**
 * File UNIQUE « À décider » du module Pointage (fusion, lot 5) : deux sections, chacune alimentée par sa fonction de lecture d'origine, SANS
 * rien changer aux règles de visibilité :
 *   - « Justifications » (retards et départs anticipés) : celles dont le compte est le décideur ACTUEL (`chargerJustificationsDecideur`) ;
 *     onglet « Traitées » en lecture seule ;
 *   - « Congés » : les demandes qui attendent la décision de ce compte maintenant (`chargerFileDecisionConges`).
 * Une section vide est masquée ; le compteur du menu est la somme des deux. Remplace `/pointage/justifications` et `/pointage/conges/a-decider`
 * (redirections permanentes).
 */
export default async function ADeciderPage({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");

  // Mêmes conditions d'accès que les deux anciennes files : décideur de justifications, ou décideur de congés (RH / DG par le rôle, ou responsable de service).
  const accesJustifications = await estDecideurJustifications(session);
  const peutDeciderCongesParRole =
    session.rolePermissions.includes(PERMISSION_ETAPE_RH_CONGE) || session.rolePermissions.includes(PERMISSION_DG_CONGE);
  const accesConges = peutDeciderCongesParRole || (await estResponsableDecideur(session));
  if (!accesJustifications && !accesConges) redirect("/?error=acces_refuse_justifications");

  const { onglet } = await searchParams;
  const traitees = accesJustifications && onglet === "traitees";

  const [aTraiter, dejaTraitees, comptesRH, congesFile] = await Promise.all([
    accesJustifications ? chargerJustificationsDecideur(session, ["SOUMISE"]) : Promise.resolve([]),
    traitees
      ? chargerJustificationsDecideur(session, ["ACCEPTEE", "REFUSEE"], { inclureDecideesPar: true, ordre: "desc", limite: 300 })
      : Promise.resolve([]),
    accesJustifications ? chargerComptesRH() : Promise.resolve([] as string[]),
    accesConges && !traitees ? chargerFileDecisionConges(session) : Promise.resolve([]),
  ]);

  const lignesJustifications = traitees ? dejaTraitees.slice(0, 100) : aTraiter;
  const afficherJustifications = accesJustifications && (traitees || aTraiter.length > 0);
  const afficherConges = accesConges && !traitees && congesFile.length > 0;
  const total = aTraiter.length + congesFile.length;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        title="À décider"
        description="Justifications de retard ou de départ anticipé et demandes de congé qui attendent votre décision, des plus anciennes aux plus récentes."
      />

      {accesJustifications ? (
        <nav className="flex gap-2 border-b border-border" aria-label="Onglets">
          <Onglet href={ROUTE_A_DECIDER} actif={!traitees}>
            À traiter ({total})
          </Onglet>
          <Onglet href={`${ROUTE_A_DECIDER}?onglet=traitees`} actif={traitees}>
            Justifications traitées
          </Onglet>
        </nav>
      ) : null}

      {!afficherJustifications && !afficherConges ? (
        <EmptyState icon="check-circle" message="Rien à décider : vous êtes à jour." />
      ) : null}

      {afficherJustifications ? (
        <section className="space-y-3" data-section="justifications" id="justifications">
          <h2 className="text-lg font-bold text-foreground">
            Justifications {traitees ? "traitées" : `à traiter (${aTraiter.length})`}
          </h2>
          {lignesJustifications.length === 0 ? (
            <EmptyState icon="check-circle" message="Aucune justification traitée pour le moment." />
          ) : (
            <ul className="space-y-4">
              {lignesJustifications.map((j) => (
                <li key={j.id}>
                  <CarteJustification justification={j} lectureSeule={traitees} comptesRH={comptesRH} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {afficherConges ? (
        <section className="space-y-3" data-section="conges" id="conges">
          <h2 className="text-lg font-bold text-foreground">Congés à décider ({congesFile.length})</h2>
          <ul className="space-y-3">
            {congesFile.map((demande) => (
              <li key={demande.id}>
                <Link href={routeConge(demande.id)} className="block">
                  <Card className="card-shadow-hover space-y-2 p-4 transition-transform motion-safe:hover:-translate-y-0.5 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-foreground">{demande.demandeurNom}</p>
                        <p className="text-xs text-muted-foreground">
                          {demande.serviceNom ?? "Aucun service"} · {demande.reference}
                        </p>
                      </div>
                      <Badge variant={VARIANTE_STATUT_CONGE[demande.statut]}>{LIBELLE_STATUT_CONGE[demande.statut]}</Badge>
                    </div>
                    <p className="text-sm text-foreground">
                      {LIBELLE_NATURE_CONGE[demande.nature]} · du {frDate(demande.dateDebut)} au {frDate(demande.dateFin)} ·{" "}
                      {libelleJours(demande.nbJoursOuvres)}
                    </p>
                    <p className="text-xs text-muted-foreground">En attente depuis le {frDateInstant(demande.etapeDepuis)}</p>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Onglet({ href, actif, children }: { href: string; actif: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={actif ? "page" : undefined}
      className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
        actif ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </Link>
  );
}

function CarteJustification({
  justification: j,
  lectureSeule,
  comptesRH,
}: {
  justification: JustificationAvecContexte;
  lectureSeule: boolean;
  comptesRH: readonly string[];
}) {
  const collaborateur = j.pointage.user;
  const decideur = decideurDuCollaborateur(collaborateur, comptesRH);
  const serviceNom = collaborateur.service?.name ?? null;
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold text-foreground">
            {presentationCollaborateur(collaborateur.fullName, serviceNom, decideur).replace(/,$/, "")}
          </p>
          <p className="text-xs text-muted-foreground">
            {serviceNom ? `Service ${serviceNom}` : "Aucun service"}
            {decideur.type === "RH"
              ? " · décision RH"
              : decideur.type === "DG"
                ? " · décision DG (aucun autre compte RH)"
                : ""}
          </p>
        </div>
        <Badge variant={VARIANTE_STATUT_JUSTIFICATION[j.statut]}>{LIBELLE_STATUT_JUSTIFICATION[j.statut]}</Badge>
      </div>
      <p className="text-sm text-foreground">
        {descriptionAnomalie(j.pointage).replace(/^./, (c) => c.toUpperCase())}
      </p>
      <blockquote className="rounded-lg border border-border bg-app-bg p-3 text-sm text-foreground">
        « {j.motif} »
        {j.soumiseAt ? (
          <span className="mt-1 block text-xs text-muted-foreground">Envoyée le {dateCourte(j.soumiseAt)}</span>
        ) : null}
      </blockquote>
      {lectureSeule ? (
        <p className="text-sm text-muted-foreground">
          {j.statut === "ACCEPTEE" ? "Acceptée" : "Rejetée"}
          {j.decideur ? ` par ${j.decideur.fullName}` : ""}
          {j.decisionAt ? ` le ${dateCourte(j.decisionAt)}` : ""}
          {j.statut === "REFUSEE" && j.motifRefus ? `. Motif : ${j.motifRefus}` : "."}
        </p>
      ) : (
        <DecisionJustification justificationId={j.id} />
      )}
    </Card>
  );
}
