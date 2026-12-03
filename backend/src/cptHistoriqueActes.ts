// Gestion Compta, lot GC-3d : historique des actes d'un contrat tel que les écrans l'affichent (production et fiche client). Met en
// forme les lignes lues en base et délègue la répartition par période à cptActes.ts (aucun second calcul). Aucun accès base ici.
// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import { LIBELLE_ETAT_PERIODE_CPT, LIBELLE_TYPE_ACTE_CPT, vuePeriodesContratCpt, type ActeExistantCpt, type EtatPeriodeCpt } from "./cptActes";
import { enCentimesEcheancier, texteDepuisCentimes, type EtatBaseEcheance } from "./cptEcheancier";
import type { TypeActeProduction } from "./cptProduction";

interface MontantBase {
  toString(): string;
}

/** Ce qu'il faut lire d'un contrat (formes Prisma). */
export interface ContratHistoriqueEntreeCpt {
  statut: string;
  dateEffet: Date;
  dateEcheance: Date;
  abandonneLe: Date | null;
  actes: readonly {
    id: string;
    type: TypeActeProduction;
    date: Date;
    dateEffetOrigine?: Date | null;
    periodeFin: Date | null;
    primeTtc: MontantBase;
    primeNetteHt: MontantBase;
    accessoiresHt: MontantBase;
    taxe: MontantBase;
    acteOrigineId: string | null;
  }[];
  echeances: readonly { periodeEffet: Date | null; etat: EtatBaseEcheance; montantDu: MontantBase; montantRegle: MontantBase }[];
}

export interface ActeAfficheCpt {
  id: string;
  type: TypeActeProduction;
  libelle: string;
  /** AAAA-MM-JJ */
  date: string;
  /** Date d'effet du bordereau quand elle tombait dans un mois clôturé (GC-10 10b). */
  dateOrigine: string | null;
  /** Montants signés, deux décimales. */
  primeTtc: string;
  primeNetteHt: string;
  accessoiresHt: string;
  taxe: string;
  /** Acte d'origine : « Renouvellement du AAAA-MM-JJ », ou nul. */
  origine: { libelle: string; date: string } | null;
}

export interface PeriodeAfficheeCpt {
  debut: string;
  fin: string;
  etat: EtatPeriodeCpt;
  libelleEtat: string;
  du: string;
  regle: string;
  abandonne: string;
  actes: ActeAfficheCpt[];
}

export interface HistoriqueActesCpt {
  periodes: PeriodeAfficheeCpt[];
  nbActes: number;
  /** Σ des ristournes (positif) : à rendre au client ; « 0.00 » s'il n'y en a pas. */
  aRendre: string;
}

const jour = (d: Date) => d.toISOString().slice(0, 10);
const centimes = (m: MontantBase): bigint => {
  const t = m.toString();
  const negatif = t.startsWith("-");
  const c = enCentimesEcheancier(negatif ? t.slice(1) : t) ?? BigInt(0);
  return negatif ? -c : c;
};
const montant = (m: MontantBase) => texteDepuisCentimes(centimes(m));

export function vueHistoriqueActesCpt(contrat: ContratHistoriqueEntreeCpt, aujourdhui: string): HistoriqueActesCpt {
  const parId = new Map(contrat.actes.map((a) => [a.id, a]));
  const actes: (ActeExistantCpt & { affiche: ActeAfficheCpt })[] = contrat.actes.map((a) => {
    const origine = a.acteOrigineId ? parId.get(a.acteOrigineId) : undefined;
    return {
      id: a.id,
      type: a.type,
      date: jour(a.date),
      dateFin: a.periodeFin ? jour(a.periodeFin) : null,
      primeTtc: centimes(a.primeTtc),
      affiche: {
        id: a.id,
        type: a.type,
        libelle: LIBELLE_TYPE_ACTE_CPT[a.type],
        date: jour(a.date),
        dateOrigine: a.dateEffetOrigine ? jour(a.dateEffetOrigine) : null,
        primeTtc: montant(a.primeTtc),
        primeNetteHt: montant(a.primeNetteHt),
        accessoiresHt: montant(a.accessoiresHt),
        taxe: montant(a.taxe),
        origine: origine ? { libelle: LIBELLE_TYPE_ACTE_CPT[origine.type], date: jour(origine.date) } : null,
      },
    };
  });
  const vue = vuePeriodesContratCpt(
    {
      statut: contrat.statut,
      dateEffet: jour(contrat.dateEffet),
      dateEcheance: jour(contrat.dateEcheance),
      abandonneLe: contrat.abandonneLe ? jour(contrat.abandonneLe) : null,
      actes,
      echeances: contrat.echeances.map((e) => ({
        periodeEffet: e.periodeEffet ? jour(e.periodeEffet) : null,
        etat: e.etat,
        montantDu: centimes(e.montantDu),
        montantRegle: centimes(e.montantRegle),
      })),
    },
    aujourdhui
  );
  return {
    periodes: vue.periodes.map((p) => ({
      debut: p.debut,
      fin: p.fin,
      etat: p.etat,
      libelleEtat: LIBELLE_ETAT_PERIODE_CPT[p.etat],
      du: texteDepuisCentimes(p.du),
      regle: texteDepuisCentimes(p.regle),
      abandonne: texteDepuisCentimes(p.abandonne),
      actes: p.actes.map((a) => a.affiche),
    })),
    nbActes: actes.length,
    aRendre: texteDepuisCentimes(vue.aRendre),
  };
}
