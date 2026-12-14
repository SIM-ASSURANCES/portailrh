import Link from "next/link";
import { redirect } from "next/navigation";

import { LiensExportCpt } from "@/components/compta/LiensExportCpt";
import { formaterDateCpt, formaterMontantCpt } from "@/components/compta/libellesProduction";
import { TableCartesCpt } from "@/components/compta/TableCartesCpt";
import { Badge, PageHeader } from "@/components/ui";
import { peutAccederRubriqueCompta } from "@/components/layout/navCompta";
import { getSession, hasPermission } from "@/lib/auth";
import {
  changementsDepuisClotureCpt,
  chargerEtatClotureCpt,
  chargerPhotoPrimeCpt,
  libelleMoisClotureCpt,
  listerPeriodesClosesCpt,
  MENTION_METHODE_PRIME_CPT,
  PERMISSION_CLOTURE_CPT,
  PRIMES_PAR_PAGE_CPT,
  prisma,
  texteDepuisCentimes,
} from "backend";

import { ClotureBouton } from "./ClotureBouton";

const jour = (d: string) => formaterDateCpt(new Date(`${d}T00:00:00.000Z`));
const CADRE = "overflow-x-auto rounded-xl border border-border bg-card shadow-elevated";
const THEAD = "border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground";
const total = (c: bigint) => formaterMontantCpt(c < BigInt(0) ? `-${texteDepuisCentimes(-c)}` : texteDepuisCentimes(c));

/** Clôture mensuelle (GC-10 10b). Lecture avec `cpt.consulter` ; le bouton seulement avec `cpt.cloturer_periode` (revérifié par l'action). */
export default async function CloturePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getSession();
  if (!session || !peutAccederRubriqueCompta("cloture", (p) => hasPermission(session, p))) redirect("/?error=acces_refuse_compta");
  const peutCloturer = hasPermission(session, PERMISSION_CLOTURE_CPT);
  const q = await searchParams;
  const [etat, periodes] = await Promise.all([chargerEtatClotureCpt(prisma), listerPeriodesClosesCpt(prisma)]);
  const demande = typeof q.mois === "string" ? `${q.mois.slice(0, 7)}-01` : "";
  const choisie = periodes.find((p) => p.mois === demande) ?? null;
  const page = Math.max(1, Math.floor(Number(q.page)) || 1);
  const [changements, photo] = choisie ? await Promise.all([changementsDepuisClotureCpt(prisma, choisie.mois), chargerPhotoPrimeCpt(prisma, choisie.id, page)]) : [null, null];
  const bloquantes = etat.taches.filter((t) => t.bloquante && t.etat === "A_FAIRE").length;

  return (
    <div className="space-y-8">
      <PageHeader title="Clôture du mois" description="Les mois se clôturent dans l'ordre. Une période clôturée ne se rouvre pas : une correction s'écrit dans la période ouverte." />

      <section className="space-y-3" data-cloture-prochaine data-mois={etat.mois}>
        <h2 className="text-base font-bold text-foreground">
          Mois à clôturer : {libelleMoisClotureCpt(etat.mois)} {bloquantes > 0 && <Badge variant="warning">{bloquantes} contrôle(s) bloquant(s)</Badge>}
        </h2>
        <ul className="divide-y divide-border rounded-xl border border-border bg-card shadow-elevated">
          {etat.taches.map((t) => (
            <li key={t.code} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3" data-tache={t.code} data-etat={t.etat} data-reste={t.reste}>
              <span className="text-sm text-foreground">{t.libelle}</span>
              <span className="flex flex-wrap items-center gap-2">
                <Badge variant={t.bloquante ? "outline" : "neutral"}>{t.bloquante ? "Bloquant" : "Pour information"}</Badge>
                {t.etat === "FAITE" ? (
                  <Badge variant="success">Fait</Badge>
                ) : (
                  <>
                    <Badge variant={t.bloquante ? "danger" : "warning"}>{t.reste} à traiter</Badge>
                    <Link href={t.href} className="text-sm font-semibold text-primary underline">
                      Voir
                    </Link>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
        {peutCloturer ? (
          <ClotureBouton mois={etat.mois} libelle={libelleMoisClotureCpt(etat.mois)} raison={etat.refus} />
        ) : (
          <p className="text-sm text-muted-foreground">La clôture est réservée au compte qui porte le droit de clôturer un mois.</p>
        )}
      </section>

      <section className="space-y-3" data-cloture-historique>
        <h2 className="text-base font-bold text-foreground">Mois clôturés</h2>
        {periodes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun mois n&apos;est clôturé.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card shadow-elevated">
            {periodes.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3" data-periode-close={p.mois}>
                <span className="text-sm text-foreground">
                  <span className="font-bold">{libelleMoisClotureCpt(p.mois)}</span> — clôturé le {formaterDateCpt(p.clotureeLe)} par {p.clotureePar}
                </span>
                <Link href={`/compta/cloture?mois=${p.mois.slice(0, 7)}`} className="text-sm font-semibold text-primary underline">
                  Changements et prime acquise
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {choisie && changements && (
        <section className="space-y-3" data-cloture-changements data-mois={choisie.mois}>
          <h2 className="text-base font-bold text-foreground">Changements depuis la clôture de {libelleMoisClotureCpt(choisie.mois)}</h2>
          <LiensExportCpt liste="changements-cloture" filtres={{ mois: choisie.mois.slice(0, 7) }} />
          {changements.every((r) => r.total === 0) ? (
            <p className="text-sm text-muted-foreground">Rien n&apos;a été enregistré sur ce mois depuis sa clôture.</p>
          ) : (
            changements
              .filter((r) => r.total > 0)
              .map((r) => (
                <div key={r.code} className="space-y-2 rounded-xl border border-border bg-card p-4 shadow-elevated" data-rubrique={r.code} data-total={r.total}>
                  <h3 className="text-sm font-bold text-foreground">
                    {r.libelle} : {r.total}
                  </h3>
                  <ul className="space-y-1 text-sm">
                    {r.lignes.map((l, i) => (
                      <li key={i} className="break-words">
                        <span className="text-muted-foreground tabular-nums">{jour(l.le)}</span> ·{" "}
                        <Link href={l.href} className="text-primary underline">
                          {l.libelle}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {r.total > r.lignes.length && <p className="text-xs text-muted-foreground">Les {r.lignes.length} premières sont affichées.</p>}
                </div>
              ))
          )}
        </section>
      )}

      {choisie && photo && (
        <section className="space-y-3" data-prime-acquise>
          <h2 className="text-base font-bold text-foreground">Prime acquise et non acquise à la clôture de {libelleMoisClotureCpt(choisie.mois)}</h2>
          <LiensExportCpt liste="prime-acquise" filtres={{ mois: choisie.mois.slice(0, 7) }} />
          <p className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-warning" data-methode-provisoire>
            {MENTION_METHODE_PRIME_CPT}
          </p>
          <p className="text-sm text-foreground">
            {photo.total} contrat(s) · acquise <span className="font-bold tabular-nums" data-total-acquise>{total(photo.acquise)} FCFA</span> · non acquise{" "}
            <span className="font-bold tabular-nums" data-total-non-acquise>{total(photo.nonAcquise)} FCFA</span> (prime nette hors taxe)
          </p>
          {photo.lignes.length > 0 && (
            <TableCartesCpt className={CADRE}>
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className={THEAD}>
                  <tr>
                    <th className="px-3 py-2">Police</th>
                    <th className="px-3 py-2">Client</th>
                    <th className="px-3 py-2 text-right">Acquise (FCFA)</th>
                    <th className="px-3 py-2 text-right">Non acquise (FCFA)</th>
                  </tr>
                </thead>
                <tbody>
                  {photo.lignes.map((l) => (
                    <tr key={l.numPolice} className="border-b border-border last:border-0" data-prime-police={l.numPolice} data-acquise={l.acquise} data-non-acquise={l.nonAcquise}>
                      <td className="px-3 py-2 font-semibold">{l.numPolice}</td>
                      <td className="px-3 py-2">{l.client}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formaterMontantCpt(l.acquise)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formaterMontantCpt(l.nonAcquise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableCartesCpt>
          )}
          {photo.total > PRIMES_PAR_PAGE_CPT && (
            <p className="flex items-center gap-3 text-sm">
              {page > 1 && (
                <Link href={`/compta/cloture?mois=${choisie.mois.slice(0, 7)}&page=${page - 1}`} className="text-primary underline">
                  Précédent
                </Link>
              )}
              <span className="text-muted-foreground">
                Page {page} / {Math.ceil(photo.total / PRIMES_PAR_PAGE_CPT)}
              </span>
              {page * PRIMES_PAR_PAGE_CPT < photo.total && (
                <Link href={`/compta/cloture?mois=${choisie.mois.slice(0, 7)}&page=${page + 1}`} className="text-primary underline">
                  Suivant
                </Link>
              )}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
