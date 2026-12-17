import Link from "next/link";

import { Badge } from "@/components/ui";
import { Icon } from "@/components/icons";
import {
  LIBELLE_ETAT_PLAGE_CONGE,
  etatCongeDuJour,
  formatJourCivil,
  jourCivilDepuisColonneDate,
  prisma,
  routeConge,
  syntheseCongesPeriode,
  type EtatPlageConge,
} from "backend";
import { frDate } from "@/lib/pointage/conges/format";

const VARIANTE_ETAT: Record<EtatPlageConge, "success" | "warning" | "neutral"> = {
  EN_CONGE: "success",
  EN_ATTENTE: "warning",
  PROTEGE: "neutral",
};

/**
 * Jours de congé de l'agent dans « Mon historique » (fusion, lot 5) — LECTURE SEULE, aucun calcul nouveau : l'état de chaque jour est celui de
 * `etatCongeDuJour`, le nombre de jours ouvrés en congé celui de `syntheseCongesPeriode` (les mêmes fonctions que « Présence du jour », « Mon équipe » et le
 * reporting). Période : celle des filtres de la page ; sans filtre, l'année en cours (une plage existe pour CHAQUE jour d'un congé, la liste serait sinon sans fin).
 */
export async function HistoriqueConges({ userId, du, au }: { userId: string; du?: string; au?: string }) {
  const debut = du ? new Date(du) : new Date(new Date().getFullYear(), 0, 1);
  debut.setHours(0, 0, 0, 0);
  const fin = au ? new Date(au) : null;
  fin?.setHours(23, 59, 59, 999);

  const [plages, feries] = await Promise.all([
    prisma.plageAbsenceAutorisee.findMany({
      where: { userId, source: "CONGE", date: { gte: debut, ...(fin ? { lte: fin } : {}) } },
      orderBy: { date: "asc" },
      select: { date: true, source: true, heureDebut: true, heureFin: true, provisoire: true, demandeConge: { select: { id: true, statut: true, reference: true } } },
    }),
    prisma.jourFerie.findMany({ where: { date: { gte: debut, ...(fin ? { lte: fin } : {}) } }, select: { date: true } }),
  ]);

  // Une ligne par demande (référence), avec ses jours ; les plages sans demande (antérieures au module) forment une ligne à part.
  const parDemande = new Map<string, { id: string | null; reference: string; plages: typeof plages }>();
  for (const p of plages) {
    const cle = p.demandeConge?.reference ?? "—";
    const ligne = parDemande.get(cle) ?? { id: p.demandeConge?.id ?? null, reference: cle, plages: [] };
    ligne.plages.push(p);
    parDemande.set(cle, ligne);
  }
  const synthese = syntheseCongesPeriode({
    plages: plages.map((p) => ({ date: p.date, source: p.source, provisoire: p.provisoire, demandeConge: p.demandeConge })),
    arrivees: [],
    joursFeries: feries.map((f) => jourCivilDepuisColonneDate(f.date)),
  });

  return (
    <div className="space-y-2 rounded-2xl border border-border bg-surface p-3 shadow-xs md:space-y-3 md:p-6" data-section="conges">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="calendar" className="size-4 text-primary md:size-5" />
          <h2 className="text-sm font-bold text-foreground md:text-base">Mes congés ({parDemande.size})</h2>
        </div>
        <span className="text-xs text-muted-foreground" data-jours-conge={synthese.joursConge}>
          {synthese.joursConge} jour{synthese.joursConge > 1 ? "s" : ""} ouvré{synthese.joursConge > 1 ? "s" : ""} en congé
          {du || au ? "" : ` en ${debut.getFullYear()}`}
        </span>
      </div>
      {parDemande.size === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">Aucun congé sur la période.</p>
      ) : (
        <ul className="divide-y divide-border">
          {[...parDemande.values()].map((l) => {
            const jours = [...new Set(l.plages.map((p) => formatJourCivil(p.date)))];
            const etat = etatCongeDuJour(l.plages);
            return (
              <li key={l.reference} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">
                    du {frDate(jours[0])} au {frDate(jours[jours.length - 1])}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {jours.length} jour{jours.length > 1 ? "s" : ""} au calendrier
                    </span>
                  </p>
                  {l.id ? (
                    <Link href={routeConge(l.id)} className="text-xs text-primary hover:underline">
                      {l.reference}
                    </Link>
                  ) : (
                    <span className="text-xs text-muted-foreground">Congé enregistré avant la demande en ligne</span>
                  )}
                </div>
                {etat ? <Badge variant={VARIANTE_ETAT[etat]}>{LIBELLE_ETAT_PLAGE_CONGE[etat]}</Badge> : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
