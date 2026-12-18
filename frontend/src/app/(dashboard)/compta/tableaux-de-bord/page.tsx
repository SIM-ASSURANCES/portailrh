import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { BarresCpt } from "@/components/compta/BarresCpt";
import { montantCentimesCpt as montant, dateIsoAfficheeCpt as dateFr } from "@/components/compta/libellesRemuneration";
import { formaterMontantCpt } from "@/components/compta/libellesProduction";
import { TableCartesCpt } from "@/components/compta/TableCartesCpt";
import { Button, Input, PageHeader } from "@/components/ui";
import { getSession, hasPermission } from "@/lib/auth";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";
import {
  calculerEcartTechniqueReelCpt,
  cartesVisiblesCpt,
  chargerAnomaliesPilotageCpt,
  chargerCloturePilotageCpt,
  chargerCommerciauxPilotageCpt,
  chargerCreancesPilotageCpt,
  chargerEncaisseParCanalCpt,
  chargerEncaisseParPartenaireCpt,
  chargerProductionPilotageCpt,
  chargerRemunerationPilotageCpt,
  chargerTaxePilotageCpt,
  compterSansContratPeriodeCpt,
  libelleMoisClotureCpt,
  LIBELLE_NATURE_REMUNERATION_CPT,
  LIBELLE_TRANCHE_CREANCE_CPT,
  LIBELLE_TYPE_COMPTE_CPT,
  libelleTypeAnomalieCpt,
  lirePeriodePilotageCpt,
  prisma,
  totalCanauxCpt,
  type CodeCarteCpt,
  type TypeCompteCpt,
} from "backend";

const THEAD = "border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground";
const fcfa = (c: bigint) => `${montant(c)} FCFA`;

function Carte({ code, titre, lien, texteLien, portee, children }: { code: CodeCarteCpt; titre: string; lien: string; texteLien: string; portee: string; children: ReactNode }) {
  return (
    <section data-carte={code} className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 shadow-elevated">
      <div>
        <h2 className="text-base font-bold text-foreground">{titre}</h2>
        <p className="text-xs text-muted-foreground">{portee}</p>
      </div>
      {children}
      <Link href={lien} className="inline-block text-sm font-semibold text-primary underline">
        {texteLien}
      </Link>
    </section>
  );
}

function Chiffre({ cle, libelle, valeur }: { cle: string; libelle: string; valeur: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <dt className="text-sm text-muted-foreground">{libelle}</dt>
      <dd className="text-lg font-black tabular-nums text-foreground" data-chiffre={cle}>
        {valeur}
      </dd>
    </div>
  );
}

/** Tableaux de bord (GC-10 10c). Lecture seule. Chaque carte n'est chargée que si le compte a le droit de lire sa donnée. */
export default async function TableauxDeBordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getSession();
  if (!session || !hasPermission(session, "cpt.consulter")) redirect("/?error=acces_refuse_compta");
  const remuneration = peutVoirRemunerationCpt(session);
  const cartes = new Set(cartesVisiblesCpt({ consulter: true, remuneration }));
  const maintenant = new Date();
  const aujourdhui = maintenant.toISOString().slice(0, 10);
  const periode = lirePeriodePilotageCpt(await searchParams, aujourdhui);

  const [canaux, sansContrat, partenaires, creances, taxe, remu, ecart, production, commerciaux, anomalies, cloture] = await Promise.all([
    chargerEncaisseParCanalCpt(prisma, periode),
    compterSansContratPeriodeCpt(prisma, periode, maintenant),
    chargerEncaisseParPartenaireCpt(prisma, periode),
    chargerCreancesPilotageCpt(prisma, aujourdhui),
    chargerTaxePilotageCpt(prisma, periode),
    cartes.has("REMUNERATION") ? chargerRemunerationPilotageCpt(prisma, aujourdhui) : null,
    calculerEcartTechniqueReelCpt(prisma, maintenant),
    chargerProductionPilotageCpt(prisma, periode, maintenant),
    chargerCommerciauxPilotageCpt(prisma, periode),
    chargerAnomaliesPilotageCpt(prisma, periode, remuneration, maintenant),
    chargerCloturePilotageCpt(prisma, maintenant),
  ]);
  const total = totalCanauxCpt(canaux);
  const surPeriode = `Du ${dateFr(periode.du)} au ${dateFr(periode.au)}`;
  const aCeJour = `Situation au ${dateFr(aujourdhui)} (la période ne s'applique pas)`;
  const filtreAnomalies = `du=${periode.du}&au=${periode.au}`;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader title="Tableaux de bord" description="Lecture seule. Montants en FCFA. L'encaissé « prouvé » ne compte que les rattachements validés et non annulés." />
      <form method="get" className="flex flex-wrap items-end gap-3" data-periode data-du={periode.du} data-au={periode.au}>
        <Input name="du" label="Du" type="date" defaultValue={periode.du} />
        <Input name="au" label="Au" type="date" defaultValue={periode.au} />
        <Button type="submit" variant="secondary">
          Appliquer
        </Button>
      </form>

      <div className="grid gap-4 lg:grid-cols-2">
        {cartes.has("CANAL") && (
          <Carte code="CANAL" titre="Encaissé par canal" portee={surPeriode} lien="/compta/encaissements" texteLien="Voir les encaissements">
            <dl>
              <Chiffre cle="recu" libelle={`${total.nb} encaissement(s) reçu(s)`} valeur={fcfa(total.recu)} />
            </dl>
            <BarresCpt barres={canaux.map((c) => ({ cle: c.canal, libelle: LIBELLE_TYPE_COMPTE_CPT[c.canal as TypeCompteCpt] ?? c.canal, valeur: c.recu, texte: fcfa(c.recu) }))} />
          </Carte>
        )}
        {cartes.has("RATTACHEMENT") && (
          <Carte code="RATTACHEMENT" titre="Rattaché et sans contrat" portee={surPeriode} lien="/compta/controle" texteLien="Voir le contrôle hebdomadaire">
            <dl className="space-y-1">
              <Chiffre cle="rattache" libelle="Rattaché et validé" valeur={fcfa(total.rattache)} />
              <Chiffre cle="reste" libelle="Reste à rattacher" valeur={fcfa(total.reste)} />
              <Chiffre cle="pas-une-prime" libelle="Classé « pas une prime »" valeur={fcfa(total.pasUnePrime)} />
              <Chiffre cle="sans-contrat" libelle="Encaissements sans contrat" valeur={String(sansContrat)} />
            </dl>
          </Carte>
        )}
        {cartes.has("PARTENAIRE") && (
          <Carte code="PARTENAIRE" titre="Encaissé prouvé par partenaire et en vente directe" portee={surPeriode} lien="/compta/clients" texteLien="Voir les clients">
            <BarresCpt barres={partenaires.map((p) => ({ cle: p.partenaireId ?? "direct", libelle: p.nom, valeur: p.montant, texte: fcfa(p.montant) }))} vide="Aucun encaissement prouvé sur la période." />
          </Carte>
        )}
        {cartes.has("CREANCES") && (
          <Carte code="CREANCES" titre="Créances par ancienneté" portee={aCeJour} lien="/compta/creances" texteLien="Voir les créances">
            <dl className="space-y-1">
              <Chiffre cle="reste-du" libelle={`Reste dû (${creances.totaux.nbDebiteurs} débiteur(s))`} valeur={fcfa(creances.totaux.resteDu)} />
              <Chiffre cle="reste-echu" libelle="Dont échu" valeur={fcfa(creances.totaux.resteEchu)} />
            </dl>
            <BarresCpt barres={creances.repartition.map((r) => ({ cle: r.tranche, libelle: `${LIBELLE_TRANCHE_CREANCE_CPT[r.tranche]} (${r.nbDebiteurs})`, valeur: r.resteEchu, texte: fcfa(r.resteEchu) }))} vide="Aucune créance échue." />
          </Carte>
        )}
        {cartes.has("TAXE") && (
          <Carte code="TAXE" titre="Taxe sur les contrats" portee={`${surPeriode}, par mois d'imputation`} lien="/compta/tca" texteLien="Voir la taxe">
            <dl>
              <Chiffre cle="avances" libelle={`Payée d'avance non imputée (${taxe.avancesNonImputees.nbAvances})`} valeur={fcfa(taxe.avancesNonImputees.montant)} />
            </dl>
            <TableCartesCpt className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className={THEAD}>
                  <tr>
                    <th className="px-2 py-1">Mois</th>
                    <th className="px-2 py-1 text-right">Imputée</th>
                    <th className="px-2 py-1 text-right">Déclarée</th>
                    <th className="px-2 py-1 text-right">À payer</th>
                    <th className="px-2 py-1 text-right">Payée</th>
                  </tr>
                </thead>
                <tbody>
                  {taxe.mois.map((m) => (
                    <tr key={m.mois} className="border-b border-border last:border-0" data-taxe-mois={m.mois} data-imputee={m.imputee.toString()} data-payee={m.payee?.toString() ?? ""}>
                      <td className="px-2 py-1">{libelleMoisClotureCpt(m.mois)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{montant(m.imputee)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{montant(m.declaree)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{m.aPayer === null ? "—" : montant(m.aPayer)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{m.payee === null ? "—" : montant(m.payee)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableCartesCpt>
          </Carte>
        )}
        {cartes.has("REMUNERATION") && remu && (
          <Carte code="REMUNERATION" titre="Dû aux partenaires par nature" portee={`${aCeJour} — ${remu.nbPartenaires} partenaire(s)`} lien="/compta/partenaires" texteLien="Voir les partenaires">
            <TableCartesCpt className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className={THEAD}>
                  <tr>
                    <th className="px-2 py-1">Nature</th>
                    <th className="px-2 py-1 text-right">Net à verser</th>
                    <th className="px-2 py-1 text-right">Reste dû</th>
                    <th className="px-2 py-1 text-right">Avances</th>
                  </tr>
                </thead>
                <tbody>
                  {remu.natures.map((n) => (
                    <tr key={n.nature} className="border-b border-border last:border-0" data-nature={n.nature} data-net={n.netAVerser.toString()} data-reste-du={n.resteDu.toString()}>
                      <td className="px-2 py-1">{LIBELLE_NATURE_REMUNERATION_CPT[n.nature]}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{montant(n.netAVerser)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{montant(n.resteDu)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{montant(n.avance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableCartesCpt>
          </Carte>
        )}
        {cartes.has("ECART") && (
          <Carte code="ECART" titre="Écart entre production et encaissé" portee="Contrats à effet dans la période ; encaissé prouvé à ce jour" lien="/compta/production" texteLien="Voir la production">
            <dl className="space-y-1">
              <Chiffre cle="prime-emise" libelle={`Prime TTC émise (${production.nbEffet} contrat(s))`} valeur={fcfa(production.primeEmise)} />
              <Chiffre cle="encaisse-prouve" libelle="Encaissé prouvé sur ces contrats" valeur={fcfa(production.encaisseProuve)} />
              <Chiffre cle="ecart" libelle="Écart" valeur={fcfa(production.primeEmise - production.encaisseProuve)} />
              <Chiffre cle="ecart-technique" libelle={`Déclaré payé non prouvé depuis le ${dateFr(ecart.depuis)} (comptant)`} valeur={`${formaterMontantCpt(ecart.ecart)} FCFA`} />
            </dl>
          </Carte>
        )}
        {cartes.has("COMMERCIAL") && (
          <Carte code="COMMERCIAL" titre="Activité par commercial" portee={`${surPeriode} — rattachements confirmés par chacun (aucun commercial n'est rattaché aux contrats)`} lien="/compta/rattachements" texteLien="Voir les rattachements">
            {commerciaux.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun rattachement confirmé sur la période.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {commerciaux.map((c) => (
                  <li key={c.userId} data-commercial={c.nom} data-confirmes={c.nbConfirmes} data-valides={c.nbValides} className="break-words">
                    <span className="font-semibold">{c.nom}</span> : {c.nbConfirmes} confirmé(s) ({fcfa(c.montantConfirme)}), dont {c.nbValides} validé(s) ({fcfa(c.montantValide)})
                  </li>
                ))}
              </ul>
            )}
          </Carte>
        )}
        {cartes.has("PRODUCTION") && (
          <Carte code="PRODUCTION" titre="Production" portee={`${surPeriode} ; anomalies ouvertes à ce jour`} lien="/compta/production" texteLien="Voir la production">
            <dl className="space-y-1">
              <Chiffre cle="contrats-saisis" libelle="Contrats enregistrés" valeur={String(production.nbSaisis)} />
              <Chiffre cle="imports" libelle="Bordereaux importés" valeur={String(production.nbImports)} />
              <Chiffre cle="anomalies-production" libelle="Anomalies de bordereau à traiter" valeur={String(production.anomaliesOuvertes)} />
              <Chiffre cle="payes-sans-encaissement" libelle="Déclarés payés sans encaissement" valeur={String(production.payesSansEncaissement)} />
            </dl>
          </Carte>
        )}
        {cartes.has("ANOMALIES") && (
          <Carte code="ANOMALIES" titre="Anomalies ouvertes" portee={surPeriode} lien={`/compta/anomalies?${filtreAnomalies}`} texteLien="Voir les anomalies">
            {anomalies.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune anomalie ouverte sur la période.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {anomalies.map((a) => (
                  <li key={a.type} data-anomalie-type={a.type} data-total={a.total} className="flex flex-wrap justify-between gap-x-3">
                    <Link href={`/compta/anomalies?type=${encodeURIComponent(a.type)}&${filtreAnomalies}`} className="min-w-0 break-words text-primary underline">
                      {libelleTypeAnomalieCpt(a.type)}
                    </Link>
                    <span className="font-bold tabular-nums">{a.total}</span>
                  </li>
                ))}
              </ul>
            )}
          </Carte>
        )}
        {cartes.has("CLOTURE") && (
          <Carte code="CLOTURE" titre="État de la clôture" portee={aCeJour} lien="/compta/cloture" texteLien="Voir la clôture">
            <dl className="space-y-1">
              <Chiffre cle="derniere" libelle="Dernier mois clôturé" valeur={cloture.derniere ? libelleMoisClotureCpt(cloture.derniere.mois) : "aucun"} />
              <Chiffre cle="prochain" libelle="Mois à clôturer" valeur={libelleMoisClotureCpt(cloture.prochain)} />
              <Chiffre cle="bloquantes" libelle="Contrôles bloquants ouverts" valeur={String(cloture.bloquantes)} />
            </dl>
          </Carte>
        )}
      </div>
    </div>
  );
}
