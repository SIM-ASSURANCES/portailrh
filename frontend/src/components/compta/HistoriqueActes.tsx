import { formaterDateCpt, formaterMontantCpt } from "@/components/compta/libellesProduction";
import { Badge, type BadgeVariant } from "@/components/ui";
import type { EtatPeriodeCpt, HistoriqueActesCpt } from "backend";

const VARIANTE_ETAT_PERIODE: Record<EtatPeriodeCpt, BadgeVariant> = {
  A_VENIR: "info",
  EN_COURS: "success",
  TERMINEE: "neutral",
  RESILIEE: "danger",
};

const jour = (texte: string) => formaterDateCpt(new Date(`${texte}T00:00:00Z`));

/**
 * Historique des actes d'un contrat (lot GC-3d) : une carte par période (dates, état, dû, réglé, abandonné) et ses actes (type, date,
 * montants signés, acte d'origine). Lecture seule : un acte ne vient que d'un bordereau de production. Les chiffres sont ceux de
 * `vueHistoriqueActesCpt`, rien n'est recalculé ici. Pas de tableau : lisible à 390 px.
 */
export function HistoriqueActes({ historique }: { historique: HistoriqueActesCpt }) {
  return (
    <div className="space-y-2" data-historique-actes>
      {Number(historique.aRendre) > 0 && (
        <p className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-warning" data-ristourne-a-rendre>
          Ristournes à rendre au client : <span className="font-bold tabular-nums">{formaterMontantCpt(historique.aRendre)} FCFA</span> (montant du bordereau ; aucun mouvement d&apos;argent
          n&apos;est enregistré par l&apos;application).
        </p>
      )}
      {historique.periodes.map((p) => (
        <div key={p.debut} className="space-y-1 rounded-lg border border-border bg-muted/20 px-3 py-2" data-periode={p.debut} data-etat-periode={p.etat}>
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
            Période du {jour(p.debut)} au {jour(p.fin)}
            <Badge variant={VARIANTE_ETAT_PERIODE[p.etat]}>{p.libelleEtat}</Badge>
          </p>
          <p className="text-xs text-muted-foreground">
            Dû {formaterMontantCpt(p.du)} FCFA · réglé {formaterMontantCpt(p.regle)} FCFA
            {Number(p.abandonne) > 0 ? ` · échéances abandonnées ${formaterMontantCpt(p.abandonne)} FCFA` : ""}
          </p>
          {p.actes.length === 0 ? (
            <p className="text-xs text-muted-foreground">Aucun acte enregistré pour cette période.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {p.actes.map((a) => (
                <li key={a.id} className="flex flex-wrap items-baseline gap-x-2" data-acte={a.type} data-acte-date={a.date}>
                  <span className="tabular-nums">{jour(a.date)}</span>
                  <span className="font-semibold">{a.libelle}</span>
                  {a.dateOrigine && (
                    <span className="text-xs text-muted-foreground" data-acte-date-origine>
                      (effet d&apos;origine le {jour(a.dateOrigine)}, mois clôturé)
                    </span>
                  )}
                  <span className="font-semibold tabular-nums" data-acte-prime>
                    {formaterMontantCpt(a.primeTtc)} FCFA TTC
                  </span>
                  <span className="text-xs text-muted-foreground">
                    hors taxe {formaterMontantCpt(a.primeNetteHt)} · accessoires {formaterMontantCpt(a.accessoiresHt)} · taxe {formaterMontantCpt(a.taxe)}
                  </span>
                  {a.origine && (
                    <span className="text-xs text-muted-foreground" data-acte-origine>
                      · acte d&apos;origine : {a.origine.libelle} du {jour(a.origine.date)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
