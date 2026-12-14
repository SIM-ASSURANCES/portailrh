import Link from "next/link";
import { redirect } from "next/navigation";

import { LiensExportCpt } from "@/components/compta/LiensExportCpt";
import { TableCartesCpt } from "@/components/compta/TableCartesCpt";
import { formaterDateCpt, formaterMontantCpt } from "@/components/compta/libellesProduction";
import { Badge, Button, PageHeader, Select, StatCard } from "@/components/ui";
import { peutAccederRubriqueCompta } from "@/components/layout/navCompta";
import { getSession, hasPermission } from "@/lib/auth";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";
import {
  BRANCHES_CPT,
  chargerAvancesNonImputeesCpt,
  chargerIndicateursHebdoCpt,
  chargerOptionsFiltresSuiviCpt,
  chargerParametresCpt,
  chargerRemisesCpt,
  libelleAgeCpt,
  LIBELLE_BRANCHE_CPT,
  lireFiltresSuiviCpt,
  listerContratsACreerCpt,
  listerContratsSansEncaissementCpt,
  LIBELLE_NATURE_REMUNERATION_CPT,
  listerEcartsRemunerationCpt,
  listerEncaissementsSansContratCpt,
  pageDemandeeCpt,
  prisma,
  TAILLE_PAGE_SUIVI_CPT,
  totalTropVerseARecupererCpt,
  type FiltresSuiviCpt,
  type ListeEcartsRemunerationCpt,
  type RechercheBruteCpt,
  type RemiseSuivieCpt,
} from "backend";

import { TraiterEcart } from "./TraiterEcart";

/**
 * Contrôle hebdomadaire (lot GC-6, docs/PLAN_GESTION_COMPTA.md) : les deux listes de travail issues du rapprochement. Lecture :
 * `cpt.consulter` (layout, revérifiée ici). Aucune action n'est exposée sur cet écran : les lignes se traitent depuis « Rattachements »
 * (encaissements) et « Production » (contrats). Le filtre « compte » ne vise que les encaissements, « partenaire » et « branche » que
 * les contrats : une liste dont le filtre ne s'applique pas le dit.
 */
export default async function ControleHebdomadairePage({ searchParams }: { searchParams: Promise<RechercheBruteCpt> }) {
  const session = await getSession();
  if (!session || !peutAccederRubriqueCompta("controle", (p) => hasPermission(session, p))) redirect("/?error=acces_refuse_compta");

  const recherche = await searchParams;
  const options = await chargerOptionsFiltresSuiviCpt(prisma);
  const filtres = lireFiltresSuiviCpt(recherche, { comptesIds: options.comptes.map((c) => c.id), partenairesIds: options.partenaires.map((p) => p.id) });
  const pageEnc = pageDemandeeCpt(recherche.page);
  const pageCon = pageDemandeeCpt(recherche.pageContrats);
  const maintenant = new Date();
  const avancesNonImputees = await chargerAvancesNonImputeesCpt(prisma);
  // Montants de rémunération : lus seulement avec la lecture réservée (C-36) ; sans elle, la liste n'est même pas chargée.
  const ecarts = peutVoirRemunerationCpt(session) ? await listerEcartsRemunerationCpt(prisma) : null;
  const tropVerse = peutVoirRemunerationCpt(session) ? await totalTropVerseARecupererCpt(prisma) : null;
  const delaiRemise = (await chargerParametresCpt(prisma))["remise.delai_alerte_jours"];
  const remises = await chargerRemisesCpt(prisma, { maintenant, delaiJours: delaiRemise });

  const aCreer = await listerContratsACreerCpt(prisma);

  const [indicateurs, encaissements, contrats] = await Promise.all([
    chargerIndicateursHebdoCpt(prisma, maintenant),
    listerEncaissementsSansContratCpt(prisma, filtres, maintenant, pageEnc),
    listerContratsSansEncaissementCpt(prisma, filtres, maintenant, pageCon),
  ]);

  const lien = (f: FiltresSuiviCpt, pages: { page: number; pageContrats: number }) => {
    const p = new URLSearchParams();
    if (f.du) p.set("du", f.du);
    if (f.au) p.set("au", f.au);
    if (f.compteId) p.set("compte", f.compteId);
    if (f.partenaireId) p.set("partenaire", f.partenaireId);
    if (f.branche) p.set("branche", f.branche);
    if (pages.page > 1) p.set("page", String(pages.page));
    if (pages.pageContrats > 1) p.set("pageContrats", String(pages.pageContrats));
    const q = p.toString();
    return `/compta/controle${q ? `?${q}` : ""}`;
  };
  const nbPagesEnc = Math.max(1, Math.ceil(encaissements.total / TAILLE_PAGE_SUIVI_CPT));
  const nbPagesCon = Math.max(1, Math.ceil(contrats.total / TAILLE_PAGE_SUIVI_CPT));
  const filtresExport = { du: filtres.du, au: filtres.au, compte: filtres.compteId, partenaire: filtres.partenaireId, branche: filtres.branche };
  const champ = "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground";

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        title="Contrôle hebdomadaire"
        description="Ce qui reste à traiter : l'argent reçu qu'aucun contrat n'a encore absorbé, et les contrats déclarés payés dont on ne voit pas l'argent."
      />
      <div className="flex flex-col gap-1">
        <LiensExportCpt liste="controle-encaissements" libelle="Encaissements sans contrat" filtres={filtresExport} />
        <LiensExportCpt liste="controle-contrats" libelle="Déclarés payés sans encaissement" filtres={filtresExport} />
      </div>

      <section className="space-y-2" data-indicateurs-hebdo>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div data-indicateur="encaissements-relance">
            <StatCard
              icon="wallet"
              label={`Encaissements sans contrat depuis ${indicateurs.seuils.relanceJours} jours ou plus`}
              value={indicateurs.encaissementsDepuisRelance.toLocaleString("fr-FR")}
              hint={`Dont ${indicateurs.encaissementsDepuisAlerte.toLocaleString("fr-FR")} depuis ${indicateurs.seuils.alerteJours} jours ou plus · ${indicateurs.encaissementsSansContrat.toLocaleString("fr-FR")} au total`}
              tone={indicateurs.encaissementsDepuisAlerte > 0 ? "danger" : indicateurs.encaissementsDepuisRelance > 0 ? "warning" : "success"}
            />
          </div>
          <div data-indicateur="contrats-sans-encaissement">
            <StatCard
              icon="file-text"
              label="Contrats déclarés payés sans encaissement"
              value={indicateurs.contratsSansEncaissement.toLocaleString("fr-FR")}
              hint={`Dont ${indicateurs.contratsDepuisRelance.toLocaleString("fr-FR")} depuis ${indicateurs.seuils.relanceJours} jours ou plus et ${indicateurs.contratsDepuisAlerte.toLocaleString("fr-FR")} depuis ${indicateurs.seuils.alerteJours} jours ou plus`}
              tone={indicateurs.contratsDepuisAlerte > 0 ? "danger" : indicateurs.contratsSansEncaissement > 0 ? "warning" : "success"}
            />
          </div>
          <div data-indicateur="taxe-payee-avance">
            <StatCard
              icon="scroll-text"
              label="Taxe payée d'avance non encore imputée"
              value={`${formaterMontantCpt(Number(avancesNonImputees.montant) / 100)} FCFA`}
              hint={`${avancesNonImputees.nbAvances.toLocaleString("fr-FR")} encaissement(s) taxé(s) avant leur rattachement, taxe déjà déclarée`}
              tone={avancesNonImputees.montant > BigInt(0) ? "warning" : "success"}
              href="/compta/tca/suivi"
            />
          </div>
          <div data-indicateur="ecart-technique-reel" className="sm:col-span-2 lg:col-span-3">
            <StatCard
              icon="alert-triangle"
              label={`Écart technique / réel depuis le 1er janvier (${indicateurs.ecartTechniqueReel.nbContrats.toLocaleString("fr-FR")} contrats payés en une fois)`}
              value={`${formaterMontantCpt(indicateurs.ecartTechniqueReel.ecart)} FCFA`}
              hint={`Déclaré payé par la production : ${formaterMontantCpt(indicateurs.ecartTechniqueReel.technique)} FCFA · prouvé par un rattachement validé : ${formaterMontantCpt(indicateurs.ecartTechniqueReel.reel)} FCFA. Définition provisoire : les contrats payés en plusieurs fois sont exclus.`}
              tone={Number(indicateurs.ecartTechniqueReel.ecart) === 0 ? "success" : "warning"}
            />
          </div>
          {tropVerse && (
            <div data-indicateur="trop-verse" className="sm:col-span-2 lg:col-span-3">
              <StatCard
                icon="alert-triangle"
                label="Trop-versé aux partenaires encore à récupérer"
                value={`${formaterMontantCpt(Number(tropVerse.reste) / 100)} FCFA`}
                hint={`${tropVerse.creances.toLocaleString("fr-FR")} créance(s) ouverte(s) : détail sur la fiche de chaque partenaire`}
                tone={tropVerse.reste > BigInt(0) ? "danger" : "success"}
                href="/compta/partenaires"
              />
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Les chiffres ci-dessus portent sur toutes les lignes, sans tenir compte des filtres des listes.</p>
      </section>

      {ecarts && <EcartsRemuneration ecarts={ecarts} autorise={hasPermission(session, "cpt.gerer_conventions")} />}

      <RemisesNonRetrouvees remises={remises.nonRetrouvees.filter((r) => r.etat === "NON_RETROUVEE")} total={remises.nbNonRetrouvees} delai={delaiRemise} />

      <form method="get" className="flex flex-wrap items-end gap-3" data-filtres-controle>
        <label className="block w-full text-sm sm:w-40">
          <span className="mb-1 block font-semibold text-foreground">Du</span>
          <input type="date" name="du" defaultValue={filtres.du ?? ""} className={champ} />
        </label>
        <label className="block w-full text-sm sm:w-40">
          <span className="mb-1 block font-semibold text-foreground">Au</span>
          <input type="date" name="au" defaultValue={filtres.au ?? ""} className={champ} />
        </label>
        <div className="w-full sm:w-56">
          <Select
            label="Compte (encaissements)"
            name="compte"
            defaultValue={filtres.compteId ?? ""}
            placeholder="Tous les comptes"
            options={options.comptes.map((c) => ({ value: c.id, label: c.libelle }))}
          />
        </div>
        <div className="w-full sm:w-56">
          <Select
            label="Partenaire (contrats)"
            name="partenaire"
            defaultValue={filtres.partenaireId ?? ""}
            placeholder="Tous les partenaires"
            options={options.partenaires.map((p) => ({ value: p.id, label: p.nom }))}
          />
        </div>
        <div className="w-full sm:w-44">
          <Select
            label="Branche (contrats)"
            name="branche"
            defaultValue={filtres.branche ?? ""}
            placeholder="Toutes les branches"
            options={BRANCHES_CPT.map((b) => ({ value: b, label: LIBELLE_BRANCHE_CPT[b] }))}
          />
        </div>
        <Button type="submit" variant="secondary">
          Filtrer
        </Button>
        <p className="w-full text-xs text-muted-foreground">
          La période porte sur la date de valeur de l&apos;encaissement et sur la date de paiement déclarée du contrat. Le compte ne filtre que les
          encaissements ; le partenaire et la branche ne filtrent que les contrats.
        </p>
      </form>

      <section className="space-y-3" data-liste-encaissements-sans-contrat>
        <h2 className="text-base font-bold text-foreground">
          Encaissements sans contrat <span className="text-sm font-normal text-muted-foreground">({encaissements.total.toLocaleString("fr-FR")})</span>
        </h2>
        <p className="text-sm text-muted-foreground">
          Argent reçu dont aucune part n&apos;est encore rattachée à une échéance par une validation. À traiter par le commercial depuis « Rattachements ». L&apos;âge compte
          depuis la date de valeur.
        </p>
        {encaissements.lignes.length === 0 ? (
          <p className="rounded-lg border border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground" data-liste-vide>
            Aucun encaissement sans contrat.
          </p>
        ) : (
          <TableCartesCpt className="overflow-x-auto rounded-xl border border-border bg-card shadow-elevated">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Âge</th>
                  <th className="px-3 py-2">Encaissement</th>
                  <th className="px-3 py-2">Date de valeur</th>
                  <th className="px-3 py-2">Compte</th>
                  <th className="px-3 py-2">Payeur</th>
                  <th className="px-3 py-2">Référence client</th>
                  <th className="px-3 py-2 text-right">Reste à rattacher</th>
                  <th className="px-3 py-2">Rapprochement</th>
                </tr>
              </thead>
              <tbody>
                {encaissements.lignes.map((e) => (
                  <tr key={e.id} className="border-b border-border last:border-0" data-encaissement-sans-contrat={e.reference} data-age={e.age}>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums">{libelleAgeCpt(e.age)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold text-foreground">{e.reference}</td>
                    <td className="whitespace-nowrap px-3 py-2">{formaterDateCpt(e.dateValeur)}</td>
                    <td className="px-3 py-2">{e.compteLibelle}</td>
                    <td className="px-3 py-2">
                      {e.payeur ?? "—"}
                      {e.telephone && <span className="block text-xs text-muted-foreground">{e.telephone}</span>}
                    </td>
                    <td className="px-3 py-2">{e.referenceClient ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{formaterMontantCpt(e.resteARattacher)}</td>
                    <td className="px-3 py-2">
                      {e.propositionEnCours ? <Badge variant="info">Proposition en cours</Badge> : <Badge variant="warning">Aucune proposition</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableCartesCpt>
        )}
        <Pagination
          nom="encaissement(s)"
          total={encaissements.total}
          page={Math.min(pageEnc, nbPagesEnc)}
          nbPages={nbPagesEnc}
          precedent={pageEnc > 1 ? lien(filtres, { page: pageEnc - 1, pageContrats: pageCon }) : null}
          suivant={pageEnc < nbPagesEnc ? lien(filtres, { page: pageEnc + 1, pageContrats: pageCon }) : null}
        />
      </section>

      <section className="space-y-3" data-contrats-a-creer={aCreer.total}>
        <h2 className="text-base font-bold text-foreground">
          Contrats à créer <span className="text-sm font-normal text-muted-foreground">({aCreer.total.toLocaleString("fr-FR")})</span>
        </h2>
        <p className="text-sm text-muted-foreground">
          Encaissements dont le commercial n&apos;a pas trouvé le contrat. La production le saisit ou l&apos;importe, puis marque l&apos;anomalie traitée depuis « Production ».
        </p>
        {aCreer.lignes.length === 0 ? (
          <p className="rounded-lg border border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground" data-liste-vide>
            Aucun contrat signalé à créer.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card shadow-elevated">
            {aCreer.lignes.map((s) => (
              <li key={s.id} className="space-y-1 px-3 py-2 text-sm [overflow-wrap:anywhere]" data-contrat-a-creer={s.encaissement}>
                <div className="font-semibold text-foreground">
                  {s.encaissement}
                  {s.reste !== null && <span className="tabular-nums"> · {formaterMontantCpt(s.reste)} à rattacher</span>}
                </div>
                <div className="text-foreground">
                  {[s.produit && `Produit : ${s.produit}`, s.client && `Client : ${s.client}`, s.partenaire && `Partenaire : ${s.partenaire}`].filter(Boolean).join(" · ")}
                </div>
                <div className="text-xs text-muted-foreground">
                  {s.justification} — signalé le {formaterDateCpt(s.signaleLe)}
                  {s.signalePar ? ` par ${s.signalePar}` : ""}
                  {s.payeur ? ` · payeur ${s.payeur}` : ""}
                  {s.telephone ? ` (${s.telephone})` : ""}
                </div>
              </li>
            ))}
          </ul>
        )}
        {aCreer.total > aCreer.lignes.length && <p className="text-xs text-muted-foreground">Les {aCreer.lignes.length} plus anciens sont affichés.</p>}
      </section>

      <section className="space-y-3" data-liste-contrats-sans-encaissement>
        <h2 className="text-base font-bold text-foreground">
          Contrats déclarés payés sans encaissement <span className="text-sm font-normal text-muted-foreground">({contrats.total.toLocaleString("fr-FR")})</span>
        </h2>
        <p className="text-sm text-muted-foreground">
          Contrats que la production déclare payés et qu&apos;aucun rattachement (proposé, confirmé ou validé) n&apos;appuie. À traiter par la production depuis « Production ». L&apos;âge
          compte depuis la date de paiement déclarée, à défaut depuis l&apos;import du contrat ; les contrats sans date déclarée sont listés à la fin.
        </p>
        {contrats.lignes.length === 0 ? (
          <p className="rounded-lg border border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground" data-liste-vide>
            Aucun contrat déclaré payé sans encaissement.
          </p>
        ) : (
          <TableCartesCpt className="overflow-x-auto rounded-xl border border-border bg-card shadow-elevated">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Âge</th>
                  <th className="px-3 py-2">Police</th>
                  <th className="px-3 py-2">Client</th>
                  <th className="px-3 py-2">Partenaire</th>
                  <th className="px-3 py-2">Produit</th>
                  <th className="px-3 py-2">Paiement déclaré</th>
                  <th className="px-3 py-2">Référence déclarée</th>
                  <th className="px-3 py-2 text-right">Prime TTC</th>
                </tr>
              </thead>
              <tbody>
                {contrats.lignes.map((c) => (
                  <tr key={c.id} className="border-b border-border last:border-0" data-contrat-sans-encaissement={c.numPolice} data-age={c.age}>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums">{libelleAgeCpt(c.age)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold text-foreground">{c.numPolice}</td>
                    <td className="px-3 py-2">
                      <Link href={`/compta/clients/${c.clientId}`} className="font-semibold text-primary hover:underline" data-lien-fiche-client>
                        {c.clientNom}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{c.partenaireNom ?? "—"}</td>
                    <td className="px-3 py-2">
                      {c.produitLibelle}
                      <span className="block text-xs text-muted-foreground">{LIBELLE_BRANCHE_CPT[c.branche as keyof typeof LIBELLE_BRANCHE_CPT] ?? c.branche}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {formaterDateCpt(c.datePaiement)}
                      {c.dateParDefaut && <span className="block text-xs text-muted-foreground">date d&apos;import</span>}
                    </td>
                    <td className="px-3 py-2">{c.referencePaiementDeclaree ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formaterMontantCpt(c.primeTtc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableCartesCpt>
        )}
        <Pagination
          nom="contrat(s)"
          total={contrats.total}
          page={Math.min(pageCon, nbPagesCon)}
          nbPages={nbPagesCon}
          precedent={pageCon > 1 ? lien(filtres, { page: pageEnc, pageContrats: pageCon - 1 }) : null}
          suivant={pageCon < nbPagesCon ? lien(filtres, { page: pageEnc, pageContrats: pageCon + 1 }) : null}
        />
      </section>
    </div>
  );
}

/** Remises en banque sans ligne de relevé au-delà du délai (GC-4f). Toutes, sans tenir compte des filtres des listes. */
function RemisesNonRetrouvees({ remises, total, delai }: { remises: RemiseSuivieCpt[]; total: number; delai: number }) {
  return (
    <section className="space-y-2" data-remises-non-retrouvees={total}>
      <h2 className="text-base font-bold text-foreground">
        Remises en banque non retrouvées sur un relevé <span className="text-sm font-normal text-muted-foreground">({total.toLocaleString("fr-FR")})</span>
      </h2>
      <p className="text-sm text-muted-foreground">
        Chèques remis ou espèces déposées depuis {delai} jours ou plus qu&apos;aucune ligne de relevé n&apos;a rejoints. Importez le relevé de la banque, ou rapprochez la remise depuis
        « Encaissements ».
      </p>
      {remises.length === 0 ? (
        <p className="rounded-lg border border-border bg-muted/40 px-4 py-4 text-center text-sm text-muted-foreground">Aucune remise à signaler.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card shadow-elevated">
          {remises.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm" data-remise-signalee={r.reference}>
              <span className="font-semibold tabular-nums">{libelleAgeCpt(r.age)}</span>
              <Link href="/compta/encaissements" className="font-semibold text-primary hover:underline">
                {r.reference}
              </Link>
              <span>
                {r.type === "CHEQUES" ? "Remise de chèques" : "Dépôt d'espèces"} du {formaterDateCpt(new Date(`${r.date}T00:00:00.000Z`))} vers {r.compteBanque}
              </span>
              <span className="font-semibold tabular-nums">{formaterMontantCpt(r.total)} FCFA</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TableEcarts({
  lignes,
  etat,
  autorise = false,
}: {
  lignes: ListeEcartsRemunerationCpt["aTraiter"];
  etat: "a-traiter" | "traitee" | "sous-tolerance";
  autorise?: boolean;
}) {
  return (
    <TableCartesCpt className="overflow-x-auto rounded-xl border border-border bg-card shadow-elevated">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            {["Police", "Nature", "Bordereau", "D'après les conventions", "Écart", "Relevé le", ...(etat === "a-traiter" ? ["Traitement"] : etat === "traitee" ? ["Traitée"] : [])].map((t) => (
              <th key={t} className="px-3 py-2">
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((e) => {
            const cle = `${e.numPolice}-${e.nature}`;
            return (
              <tr
                key={e.id}
                className="border-b border-border last:border-0 align-top"
                {...(etat === "a-traiter" ? { "data-ecart": cle } : etat === "traitee" ? { "data-ecart-traite": cle } : { "data-ecart-sous-tolerance": cle })}
              >
                <td className="whitespace-nowrap px-3 py-2 font-semibold text-foreground">{e.numPolice}</td>
                <td className="px-3 py-2">{LIBELLE_NATURE_REMUNERATION_CPT[e.nature]}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formaterMontantCpt(e.declare)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formaterMontantCpt(e.attendu)}</td>
                <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums" data-montant-ecart>
                  {formaterMontantCpt(e.ecart)}
                </td>
                <td className="whitespace-nowrap px-3 py-2">{formaterDateCpt(e.detecteLe)}</td>
                {etat === "a-traiter" && (
                  <td className="px-3 py-2">
                    <TraiterEcart alerteId={e.id} autorise={autorise} />
                  </td>
                )}
                {etat === "traitee" && e.traitement && (
                  <td className="px-3 py-2">
                    {formaterDateCpt(e.traitement.le)} · {e.traitement.par}
                    <span className="block text-xs text-muted-foreground">{e.traitement.motif}</span>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableCartesCpt>
  );
}

function EcartsRemuneration({ ecarts, autorise }: { ecarts: ListeEcartsRemunerationCpt; autorise: boolean }) {
  return (
    <section className="space-y-3" data-ecarts-remuneration>
      <h2 className="text-base font-bold text-foreground">
        Écarts de commission et de frais de gestion à traiter{" "}
        <span className="text-sm font-normal text-muted-foreground">({ecarts.nbATraiter.toLocaleString("fr-FR")})</span>
      </h2>
      <p className="text-sm text-muted-foreground">
        Montants du bordereau de production différents du total calculé avec les conventions, relevés à l&apos;import. Montants en FCFA, au moment de la détection. Tolérance
        actuelle : {formaterMontantCpt(ecarts.toleranceFcfa)} FCFA (réglable dans « Paramètres »).
      </p>
      {ecarts.aTraiter.length === 0 ? (
        <p className="rounded-lg border border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground" data-aucun-ecart>
          Aucun écart à traiter.
        </p>
      ) : (
        <TableEcarts lignes={ecarts.aTraiter} etat="a-traiter" autorise={autorise} />
      )}
      {ecarts.nbATraiter > ecarts.aTraiter.length && <p className="text-xs text-muted-foreground">Les {ecarts.aTraiter.length} plus récents sont affichés.</p>}
      {ecarts.nbTraitees > 0 && (
        <details data-ecarts-traites>
          <summary className="cursor-pointer text-sm font-semibold text-primary">Alertes traitées ({ecarts.nbTraitees.toLocaleString("fr-FR")})</summary>
          <div className="mt-2">
            <TableEcarts lignes={ecarts.traitees} etat="traitee" />
          </div>
        </details>
      )}
      {ecarts.nbSousTolerance > 0 && (
        <details data-ecarts-sous-tolerance>
          <summary className="cursor-pointer text-sm font-semibold text-primary">
            Écarts couverts par la tolérance actuelle, non traités ({ecarts.nbSousTolerance.toLocaleString("fr-FR")})
          </summary>
          <div className="mt-2">
            <TableEcarts lignes={ecarts.sousTolerance} etat="sous-tolerance" />
          </div>
        </details>
      )}
    </section>
  );
}

function Pagination({ nom, total, page, nbPages, precedent, suivant }: { nom: string; total: number; page: number; nbPages: number; precedent: string | null; suivant: string | null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <span data-pagination-total>
        {total.toLocaleString("fr-FR")} {nom} · page {page} sur {nbPages}
      </span>
      <span className="flex gap-3">
        {precedent && (
          <Link href={precedent} className="font-semibold text-primary hover:underline">
            ← Précédente
          </Link>
        )}
        {suivant && (
          <Link href={suivant} className="font-semibold text-primary hover:underline">
            Suivante →
          </Link>
        )}
      </span>
    </div>
  );
}
