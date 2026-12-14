import Link from "next/link";
import { redirect } from "next/navigation";

import { formaterDateCpt, formaterMontantCpt } from "@/components/compta/libellesProduction";
import { Button, Input, PageHeader, Select } from "@/components/ui";
import { peutAccederRubriqueCompta } from "@/components/layout/navCompta";
import { getSession, hasPermission } from "@/lib/auth";
import { peutTraiterAnomalieCpt, raisonSansDroitAnomalieCpt } from "@/lib/compta/droitsAnomalies";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";
import {
  chargerVueAnomaliesCpt,
  libelleTypeAnomalieCpt,
  lireFiltresAnomaliesCpt,
  PREFIXE_TYPE_IMPORT_CPT,
  prisma,
  requeteAnomaliesCpt,
  TAILLE_PAGE_ANOMALIES_CPT,
} from "backend";

import { ListeAnomalies, type AnomalieLigne } from "./ListeAnomalies";

const date = (j: string) => formaterDateCpt(new Date(`${j.slice(0, 10)}T00:00:00.000Z`));

/** Vue d'ensemble des anomalies (GC-10 10a). `cpt.consulter` ; les écarts avec les conventions seulement avec la lecture de la rémunération. */
export default async function AnomaliesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getSession();
  if (!session || !peutAccederRubriqueCompta("anomalies", (p) => hasPermission(session, p))) redirect("/?error=acces_refuse_compta");

  const filtres = lireFiltresAnomaliesCpt(await searchParams);
  const [vue, comptes, partenaires] = await Promise.all([
    chargerVueAnomaliesCpt(prisma, filtres, { avecEcarts: peutVoirRemunerationCpt(session) }),
    prisma.cptCompte.findMany({ orderBy: { libelle: "asc" }, select: { id: true, libelle: true } }),
    prisma.cptPartenaire.findMany({ where: { estApporteur: true }, orderBy: { nom: "asc" }, select: { id: true, nom: true } }),
  ]);

  // Une anomalie d'import de relevé n'a pas le même droit qu'une anomalie de production.
  const idsImport = vue.lignes.filter((l) => l.type.startsWith(PREFIXE_TYPE_IMPORT_CPT)).map((l) => l.cle);
  const deReleve = new Set(
    (idsImport.length
      ? await prisma.cptAnomalie.findMany({ where: { id: { in: idsImport }, import: { type: { not: "PRODUCTION" } } }, select: { id: true } })
      : []
    ).map((a) => a.id),
  );
  const lignes: AnomalieLigne[] = vue.lignes.map((a) => ({
    type: a.type,
    typeLibelle: libelleTypeAnomalieCpt(a.type),
    cle: a.cle,
    libelle: a.libelle,
    detail: a.detail,
    date: date(a.date),
    montant: a.montant ? `${formaterMontantCpt(a.montant)} FCFA` : null,
    liens: a.liens,
    traitement: a.traitement ? `le ${date(a.traitement.le)} par ${a.traitement.par}` : null,
    motif: a.traitement?.motif ?? null,
    blocage: peutTraiterAnomalieCpt(session, a.type, deReleve.has(a.cle)) ? null : raisonSansDroitAnomalieCpt(a.type, deReleve.has(a.cle)),
  }));

  const pages = Math.max(1, Math.ceil(vue.total / TAILLE_PAGE_ANOMALIES_CPT));
  const tous = vue.comptes.reduce((s, c) => s + c.total, 0);
  const lienPage = (page: number) => `/compta/anomalies${requeteAnomaliesCpt(filtres, { page: page > 1 ? String(page) : null })}`;
  const puce = (actif: boolean) => `rounded-full border px-3 py-1 text-sm ${actif ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader title="Anomalies" description="Tout ce qui demande un regard : imports, doubles comptages possibles, remises, taxe, listes du contrôle hebdomadaire." />

      <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6" data-filtres-anomalies>
        <Select name="etat" label="État" defaultValue={filtres.etat} options={[{ value: "OUVERTE", label: "Ouvertes" }, { value: "TRAITEE", label: "Traitées" }]} />
        <Select name="type" label="Type" defaultValue={filtres.type ?? ""} options={[{ value: "", label: "Tous" }, ...vue.comptes.map((c) => ({ value: c.type, label: `${libelleTypeAnomalieCpt(c.type)} (${c.total})` }))]} />
        <Input name="du" label="Du" type="date" defaultValue={filtres.du ?? ""} />
        <Input name="au" label="Au" type="date" defaultValue={filtres.au ?? ""} />
        <Select name="compte" label="Compte" defaultValue={filtres.compteId ?? ""} options={[{ value: "", label: "Tous" }, ...comptes.map((c) => ({ value: c.id, label: c.libelle }))]} />
        <Select name="partenaire" label="Partenaire" defaultValue={filtres.partenaireId ?? ""} options={[{ value: "", label: "Tous" }, ...partenaires.map((p) => ({ value: p.id, label: p.nom }))]} />
        <div className="flex flex-wrap items-end gap-3 sm:col-span-2 lg:col-span-6">
          <Button type="submit" variant="secondary">
            Filtrer
          </Button>
          <a href={`/api/compta/export/anomalies${requeteAnomaliesCpt(filtres, { format: "csv" })}`} className="text-sm font-semibold text-primary underline" data-export-csv>
            Export CSV
          </a>
          <a href={`/api/compta/export/anomalies${requeteAnomaliesCpt(filtres, { format: "xlsx" })}`} className="text-sm font-semibold text-primary underline" data-export-xlsx>
            Export Excel
          </a>
        </div>
      </form>

      <nav className="flex flex-wrap gap-2" aria-label="Compteur par type" data-compteurs-anomalies>
        <Link href={`/compta/anomalies${requeteAnomaliesCpt(filtres, { type: null })}`} className={puce(!filtres.type)}>
          Tous <strong data-total-anomalies>{tous}</strong>
        </Link>
        {vue.comptes.map((c) => (
          <Link key={c.type} href={`/compta/anomalies${requeteAnomaliesCpt(filtres, { type: c.type })}`} className={`${puce(filtres.type === c.type)} [overflow-wrap:anywhere]`} data-compteur-type={c.type}>
            {libelleTypeAnomalieCpt(c.type)} <strong data-compteur-total>{c.total}</strong>
          </Link>
        ))}
      </nav>

      <p className="text-sm text-muted-foreground" data-nombre-anomalies>
        {vue.total} anomalie(s){filtres.etat === "TRAITEE" ? " traitée(s)" : " ouverte(s)"} · page {Math.min(filtres.page, pages)} sur {pages}
      </p>
      <ListeAnomalies lignes={lignes} vide={filtres.etat === "TRAITEE" ? "Aucune anomalie traitée pour ces filtres." : "Aucune anomalie ouverte pour ces filtres."} />
      {pages > 1 && (
        <nav className="flex gap-4 text-sm font-semibold text-primary" data-pagination>
          {filtres.page > 1 && <Link href={lienPage(filtres.page - 1)}>Page précédente</Link>}
          {filtres.page < pages && <Link href={lienPage(filtres.page + 1)}>Page suivante</Link>}
        </nav>
      )}
    </div>
  );
}
