import {
  changementsDepuisClotureCpt,
  chargerControleMensuelReleves,
  chargerOptionsFiltresSuiviCpt,
  chargerPrevisionCpt,
  chargerRemunerationPartenaireCpt,
  chargerSuiviTaxeCpt,
  contratsSansEncaissementWhere,
  declarationDuContratLuCpt,
  encaissementsSansContratWhere,
  ENCAISSEMENTS_NON_COMPTABILISES_WHERE_CPT,
  ENCAISSEMENTS_SANS_PROPOSITION_WHERE_CPT,
  LIBELLE_BASE_CONVENTION_CPT,
  LIBELLE_BRANCHE_CPT,
  LIBELLE_ETAT_SUIVI_TAXE_CPT,
  LIBELLE_FAIT_GENERATEUR_CPT,
  LIBELLE_METHODE_RATTACHEMENT_CPT,
  LIBELLE_MODE_REGLEMENT_CPT,
  LIBELLE_NATURE_CONTRAT_CPT,
  LIBELLE_NATURE_REMUNERATION_CPT,
  LIBELLE_NIVEAU_PREUVE_CPT,
  LIBELLE_TYPE_COMPTE_CPT,
  lireFiltresEncaissementsCpt,
  lireFiltresSuiviCpt,
  listerClientsCpt,
  listerPartenairesRemuneresCpt,
  NATURES_REMUNERATION_CPT,
  prisma,
  QUITTANCES_NON_COMPTABILISEES_WHERE_CPT,
  RATTACHEMENTS_A_CONFIRMER_WHERE_CPT,
  RATTACHEMENTS_A_VALIDER_WHERE_CPT,
  rechercherCpt,
  REGLEMENTS_NON_COMPTABILISES_WHERE_CPT,
  SELECTION_DECLARATIONS_CONTRAT_CPT,
  whereListeEncaissementsCpt,
  whereRattachementsValidesCpt,
  type ColonneExportCpt,
  type LigneExportCpt,
  type Prisma,
} from "backend";

import { LIBELLE_STATUT_RATTACHEMENT_CPT } from "@/components/compta/libellesCreances";
import { LIBELLE_STATUT_ENCAISSEMENT_CPT, LIBELLE_TYPE_FLUX_CPT } from "@/components/compta/libellesEncaissements";
import { LIBELLE_STATUT_CONTRAT_CPT } from "@/components/compta/libellesProduction";
import { getSession, hasPermission } from "@/lib/auth";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;
type Params = Record<string, string>;
type Lignes = AsyncGenerator<LigneExportCpt>;

/**
 * Les listes exportables de Gestion Compta (GC-10 10d). Chaque liste dit : qui peut la lire (le droit de SON écran), ses colonnes, et
 * ses lignes, lues par lots avec les filtres de l'écran. Tout passe par `GET /api/compta/export/listes/[liste]`.
 */
export interface ListeExportCpt {
  feuille: string;
  autorise(session: Session): boolean;
  colonnes: ColonneExportCpt[];
  lignes(params: Params): Lignes;
}

const LOT = 1000;
const consulter = (s: Session) => hasPermission(s, "cpt.consulter");
const remuneration = (s: Session) => peutVoirRemunerationCpt(s);
const comptabilite = (s: Session) => hasPermission(s, "cpt.consulter") && hasPermission(s, "cpt.preparer_ecritures");

const texte = (cle: string, titre: string, largeur?: number): ColonneExportCpt => ({ cle, titre, type: "texte", largeur });
const montant = (cle: string, titre: string): ColonneExportCpt => ({ cle, titre, type: "montant" });
const date = (cle: string, titre: string): ColonneExportCpt => ({ cle, titre, type: "date" });
const entier = (cle: string, titre: string): ColonneExportCpt => ({ cle, titre, type: "entier" });
const euros = (c: bigint) => Number(c) / 100;
const nombre = (d: { toString(): string } | null | undefined) => (d === null || d === undefined ? null : Number(d.toString()));
const libelle = (table: Record<string, string>, cle: string | null | undefined) => (cle ? (table[cle] ?? cle) : "");

/** Lecture par curseur : la mémoire ne porte qu'un lot à la fois. */
async function* parCurseur<T extends { id: string }>(lire: (apres: { cursor: { id: string }; skip: 1 } | object) => Promise<T[]>): AsyncGenerator<T> {
  let apres: { cursor: { id: string }; skip: 1 } | object = {};
  for (;;) {
    const lus = await lire(apres);
    yield* lus;
    if (lus.length < LOT) return;
    apres = { cursor: { id: lus[lus.length - 1].id }, skip: 1 };
  }
}

// ---------- Encaissements ----------
const COLONNES_ENCAISSEMENTS = [
  texte("reference", "Référence", 18),
  texte("compte", "Compte", 22),
  date("dateValeur", "Date de valeur"),
  date("dateOrigine", "Date d'origine (mois clôturé)"),
  texte("nature", "Nature", 24),
  texte("statut", "Statut", 18),
  montant("montant", "Montant (FCFA)"),
  montant("frais", "Frais (FCFA)"),
  montant("reste", "Reste à rattacher (FCFA)"),
  montant("pasUnePrime", "« Pas une prime » (FCFA)"),
  texte("motif", "Motif « pas une prime »", 30),
  texte("payeur", "Payeur", 24),
  texte("telephone", "Téléphone"),
  texte("referenceClient", "Référence client"),
  texte("libelle", "Libellé", 30),
  texte("referenceReleve", "Référence du relevé", 22),
  texte("pieceOdoo", "Pièce Odoo"),
];

async function* lignesEncaissements(where: Prisma.CptEncaissementWhereInput, orderBy: Prisma.CptEncaissementOrderByWithRelationInput[]): Lignes {
  for await (const e of parCurseur((apres) => prisma.cptEncaissement.findMany({ where, orderBy: [...orderBy, { id: "asc" }], take: LOT, ...apres, include: { compte: { select: { libelle: true } } } }))) {
    yield {
      reference: e.reference,
      compte: e.compte.libelle,
      dateValeur: e.dateValeur,
      dateOrigine: e.dateOrigine,
      nature: libelle(LIBELLE_TYPE_FLUX_CPT, e.typeFlux),
      statut: libelle(LIBELLE_STATUT_ENCAISSEMENT_CPT, e.statut),
      montant: nombre(e.montant),
      frais: nombre(e.frais),
      reste: nombre(e.resteARattacher),
      pasUnePrime: nombre(e.montantPasUnePrime),
      motif: e.motifPasUnePrime,
      payeur: e.payeur,
      telephone: e.telephone,
      referenceClient: e.referenceClient,
      libelle: e.libelle,
      referenceReleve: e.referenceReleve,
      pieceOdoo: e.pieceOdoo,
    };
  }
}

// ---------- Rattachements ----------
const COLONNES_RATTACHEMENTS = [
  texte("encaissement", "Encaissement", 18),
  date("dateValeur", "Date de valeur"),
  texte("police", "Police", 18),
  texte("client", "Client", 28),
  entier("rang", "Échéance n°"),
  montant("montant", "Montant (FCFA)"),
  texte("statut", "Statut", 24),
  texte("methode", "Méthode", 28),
  texte("preuve", "Niveau de preuve"),
  texte("confirmePar", "Confirmé par", 22),
  date("confirmeLe", "Confirmé le"),
  texte("validePar", "Validé par", 22),
  date("valideLe", "Validé le"),
  date("annuleLe", "Annulé le"),
  texte("motifAnnulation", "Motif d'annulation", 30),
];

async function* lignesRattachements(where: Prisma.CptRattachementWhereInput): Lignes {
  const lire = (apres: object) =>
    prisma.cptRattachement.findMany({
      where,
      orderBy: [{ creeAt: "asc" }, { id: "asc" }],
      take: LOT,
      ...apres,
      include: {
        encaissement: { select: { reference: true, dateValeur: true } },
        echeance: { select: { rang: true, contrat: { select: { numPolice: true, client: { select: { nom: true } } } } } },
        confirmePar: { select: { fullName: true } },
        validePar: { select: { fullName: true } },
        annulation: { select: { date: true, motif: true } },
      },
    });
  for await (const r of parCurseur(lire)) {
    yield {
      encaissement: r.encaissement.reference,
      dateValeur: r.encaissement.dateValeur,
      police: r.echeance.contrat.numPolice,
      client: r.echeance.contrat.client.nom,
      rang: r.echeance.rang,
      montant: nombre(r.montant),
      statut: r.annulation ? "Annulé" : libelle(LIBELLE_STATUT_RATTACHEMENT_CPT, r.statut),
      methode: libelle(LIBELLE_METHODE_RATTACHEMENT_CPT, r.methode),
      preuve: libelle(LIBELLE_NIVEAU_PREUVE_CPT, r.niveauPreuve),
      confirmePar: r.confirmePar?.fullName,
      confirmeLe: r.confirmeAt,
      validePar: r.validePar?.fullName,
      valideLe: r.valideAt,
      annuleLe: r.annulation?.date,
      motifAnnulation: r.annulation?.motif,
    };
  }
}

const filtresSuivi = async (params: Params) => {
  const options = await chargerOptionsFiltresSuiviCpt(prisma);
  return lireFiltresSuiviCpt(params, { comptesIds: options.comptes.map((c) => c.id), partenairesIds: options.partenaires.map((p) => p.id) });
};

const idsTrouves = async (params: Params, entite: "CONTRAT" | "PARTENAIRE" | "PRODUIT") => {
  const q = (params.q ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  return q ? (await rechercherCpt(prisma, q, { entite, limite: 500 })).map((t) => t.entiteId) : null;
};

const moisParam = (v: string | undefined) => (/^\d{4}-(0[1-9]|1[0-2])/.test(v ?? "") ? `${v!.slice(0, 7)}-01` : `${new Date().toISOString().slice(0, 7)}-01`);

export const LISTES_EXPORT_CPT: Record<string, ListeExportCpt> = {
  encaissements: {
    feuille: "Encaissements",
    autorise: consulter,
    colonnes: COLONNES_ENCAISSEMENTS,
    async *lignes(params) {
      const comptes = await prisma.cptCompte.findMany({ select: { id: true } });
      yield* lignesEncaissements(whereListeEncaissementsCpt(lireFiltresEncaissementsCpt(params, comptes.map((c) => c.id))), [{ dateValeur: "desc" }, { reference: "desc" }]);
    },
  },
  "sans-proposition": {
    feuille: "Sans proposition",
    autorise: consulter,
    colonnes: COLONNES_ENCAISSEMENTS,
    lignes: () => lignesEncaissements(ENCAISSEMENTS_SANS_PROPOSITION_WHERE_CPT, [{ dateValeur: "asc" }, { reference: "asc" }]),
  },
  rattachements: {
    feuille: "Rattachements",
    autorise: consulter,
    colonnes: COLONNES_RATTACHEMENTS,
    lignes(params) {
      const q = (params.q ?? "").slice(0, 60);
      const where =
        params.vue === "a-confirmer"
          ? RATTACHEMENTS_A_CONFIRMER_WHERE_CPT
          : params.vue === "a-valider"
            ? RATTACHEMENTS_A_VALIDER_WHERE_CPT
            : params.vue === "valides"
              ? whereRattachementsValidesCpt({ annules: false, q })
              : params.vue === "annules"
                ? whereRattachementsValidesCpt({ annules: true, q })
                : {};
      return lignesRattachements(where);
    },
  },
  contrats: {
    feuille: "Contrats",
    autorise: consulter,
    colonnes: [
      texte("police", "Police", 18),
      texte("client", "Client", 28),
      texte("apporteur", "Partenaire apporteur", 24),
      texte("produit", "Produit"),
      date("effet", "Date d'effet"),
      date("echeance", "Date d'échéance"),
      texte("statut", "Statut"),
      montant("primeTtc", "Prime TTC (FCFA)"),
      montant("regle", "Encaissé prouvé (FCFA)"),
      texte("declare", "Déclaré payé"),
      texte("reference", "Référence déclarée", 22),
    ],
    async *lignes(params) {
      const ids = await idsTrouves(params, "CONTRAT");
      const lire = (apres: object) =>
        prisma.cptContrat.findMany({
          where: ids ? { id: { in: ids } } : {},
          orderBy: [{ creeAt: "desc" }, { numPolice: "asc" }, { id: "asc" }],
          take: LOT,
          ...apres,
          include: { client: { select: { nom: true } }, produit: { select: { code: true } }, partenaireApporteur: { select: { nom: true } }, echeances: { select: { montantRegle: true } } },
        });
      for await (const c of parCurseur(lire)) {
        yield {
          police: c.numPolice,
          client: c.client.nom,
          apporteur: c.partenaireApporteur?.nom,
          produit: c.produit.code,
          effet: c.dateEffet,
          echeance: c.dateEcheance,
          statut: libelle(LIBELLE_STATUT_CONTRAT_CPT, c.statut),
          primeTtc: nombre(c.primeTtc),
          regle: c.echeances.reduce((s, e) => s + Math.round(Number(e.montantRegle) * 100), 0) / 100,
          declare: c.declarePaye ? "Oui" : "Non",
          reference: c.referencePaiementDeclaree,
        };
      }
    },
  },
  "controle-encaissements": {
    feuille: "Sans contrat",
    autorise: consulter,
    colonnes: COLONNES_ENCAISSEMENTS,
    async *lignes(params) {
      yield* lignesEncaissements(encaissementsSansContratWhere(await filtresSuivi(params), new Date()), [{ dateValeur: "asc" }, { reference: "asc" }]);
    },
  },
  "controle-contrats": {
    feuille: "Payés sans encaissement",
    autorise: consulter,
    colonnes: [texte("police", "Police", 18), texte("client", "Client", 28), texte("partenaire", "Partenaire", 24), texte("produit", "Produit", 24), texte("reference", "Référence déclarée", 22), date("datePaiement", "Paiement déclaré le"), montant("primeTtc", "Prime TTC (FCFA)")],
    async *lignes(params) {
      const where = contratsSansEncaissementWhere(await filtresSuivi(params), new Date());
      const lire = (apres: object) =>
        prisma.cptContrat.findMany({
          where,
          orderBy: [{ datePaiementDeclaree: { sort: "asc", nulls: "last" } }, { creeAt: "asc" }, { id: "asc" }],
          take: LOT,
          ...apres,
          select: { ...SELECTION_DECLARATIONS_CONTRAT_CPT, id: true, numPolice: true, primeTtc: true, client: { select: { nom: true } }, partenaireApporteur: { select: { nom: true } }, produit: { select: { libelle: true } } },
        });
      for await (const c of parCurseur(lire)) {
        const d = declarationDuContratLuCpt(c);
        yield { police: c.numPolice, client: c.client.nom, partenaire: c.partenaireApporteur?.nom, produit: c.produit.libelle, reference: d.reference, datePaiement: d.date, primeTtc: nombre(c.primeTtc) };
      }
    },
  },
  "controle-releves": {
    feuille: "Contrôle mensuel",
    autorise: consulter,
    colonnes: [texte("compte", "Compte", 24), date("periode", "Mois"), entier("releves", "Relevés"), montant("credits", "Crédits du relevé"), montant("rattachees", "Primes rattachées"), montant("aRattacher", "Primes à rattacher"), montant("autres", "Autres crédits"), montant("virements", "Virements internes reçus"), montant("ecart", "Écart")],
    async *lignes() {
      const comptes = new Map((await prisma.cptCompte.findMany({ select: { id: true, libelle: true } })).map((c) => [c.id, c.libelle]));
      for (const l of await chargerControleMensuelReleves(prisma)) {
        yield { compte: comptes.get(l.compteId), periode: l.periode.slice(0, 10), releves: l.nbReleves, credits: euros(l.creditsReleve), rattachees: euros(l.primesRattachees), aRattacher: euros(l.primesARattacher), autres: euros(l.autresCredits), virements: euros(l.virementsInternesRecus), ecart: euros(l.ecart) };
      }
    },
  },
  clients: {
    feuille: "Clients",
    autorise: consulter,
    colonnes: [texte("nom", "Client", 32), texte("telephone", "Téléphone"), texte("partenaire", "Partenaire d'origine", 24), entier("contrats", "Contrats")],
    async *lignes(params) {
      const q = (params.q ?? "").slice(0, 120);
      for (let page = 1, lus = 0; ; page++) {
        const r = await listerClientsCpt(prisma, q, page);
        for (const c of r.clients) yield { nom: c.nom, telephone: c.telephone, partenaire: c.partenaireOrigine, contrats: c.nbContrats };
        lus += r.clients.length;
        if (r.clients.length === 0 || lus >= r.total) return;
      }
    },
  },
  previsions: {
    feuille: "Prévision",
    autorise: consulter,
    colonnes: [date("debut", "Du"), date("fin", "Au"), montant("prevu", "Prévu (FCFA)"), montant("reste", "Reste à encaisser (FCFA)"), montant("reel", "Encaissé prouvé (FCFA)"), montant("promesses", "Promesses en cours (FCFA)"), montant("ecart", "Écart (FCFA)")],
    async *lignes(params) {
      for (const l of await chargerPrevisionCpt(prisma, params.vue === "mois" ? "MOIS" : "SEMAINE", new Date().toISOString().slice(0, 10))) {
        yield { debut: l.debut, fin: l.fin, prevu: euros(l.prevu), reste: euros(l.resteAEncaisser), reel: euros(l.reel), promesses: euros(l.promesses), ecart: euros(l.ecart) };
      }
    },
  },
  "tca-suivi": {
    feuille: "Suivi de la taxe",
    autorise: consulter,
    colonnes: [texte("police", "Police", 18), texte("client", "Client", 28), montant("emise", "Émise (FCFA)"), montant("exigible", "Exigible (FCFA)"), montant("imputee", "Avance imputée (FCFA)"), montant("nette", "Nette (FCFA)"), montant("declaree", "Déclarée (FCFA)"), montant("payee", "Payée (FCFA)"), texte("etat", "État")],
    async *lignes(params) {
      const r = await chargerSuiviTaxeCpt(prisma, { mois: moisParam(params.mois), q: (params.q ?? "").trim().slice(0, 60), toutes: true });
      for (const l of r.lignes) {
        yield { police: l.numPolice, client: l.clientNom, emise: euros(l.taxeEmise), exigible: euros(l.taxeExigible), imputee: euros(l.taxeImputee), nette: euros(l.taxeNette), declaree: euros(l.taxeDeclaree), payee: euros(l.taxePayee), etat: libelle(LIBELLE_ETAT_SUIVI_TAXE_CPT, l.etat) };
      }
    },
  },
  partenaires: {
    feuille: "Soldes des partenaires",
    autorise: remuneration,
    colonnes: [texte("partenaire", "Partenaire", 28), texte("nature", "Nature", 24), montant("net", "Net à verser (FCFA)"), montant("resteDu", "Reste dû (FCFA)"), montant("paye", "Payé (FCFA)"), montant("avance", "Avance (FCFA)"), montant("creance", "Créance du partenaire (FCFA)")],
    async *lignes() {
      const aujourdhui = new Date().toISOString().slice(0, 10);
      for (const p of await listerPartenairesRemuneresCpt(prisma)) {
        const e = (await chargerRemunerationPartenaireCpt(prisma, p.id, aujourdhui))!;
        for (const n of NATURES_REMUNERATION_CPT) {
          const s = e.soldes[n];
          yield { partenaire: p.nom, nature: LIBELLE_NATURE_REMUNERATION_CPT[n], net: euros(s.montantReglable), resteDu: euros(s.resteDu), paye: euros(s.paye), avance: euros(s.avanceNette), creance: e.partenaire.estClient ? euros(e.creance.resteDu) : null };
        }
      }
    },
  },
  "referentiel-partenaires": {
    feuille: "Partenaires",
    autorise: consulter,
    colonnes: [texte("nom", "Nom", 32), texte("roles", "Rôles", 36), texte("coordonnees", "Coordonnées", 36), texte("tiersOdoo", "Tiers Odoo"), texte("actif", "Actif")],
    async *lignes(params) {
      const ids = await idsTrouves(params, "PARTENAIRE");
      for (const p of await prisma.cptPartenaire.findMany({ where: ids ? { id: { in: ids } } : {}, orderBy: { nom: "asc" } })) {
        const roles = [p.estApporteur && "Apporteur", p.estBeneficiaire && "Bénéficiaire", p.estGestionnaire && "Gestionnaire", p.estClient && "Client"].filter(Boolean).join(", ");
        yield { nom: p.nom, roles, coordonnees: p.coordonnees, tiersOdoo: p.tiersOdoo, actif: p.actif ? "Oui" : "Non" };
      }
    },
  },
  "referentiel-produits": {
    feuille: "Produits",
    autorise: consulter,
    colonnes: [texte("code", "Code"), texte("libelle", "Libellé", 32), texte("branche", "Branche", 24), montant("tarif", "Tarif de référence (FCFA)"), texte("compteOdoo", "Compte Odoo"), texte("actif", "Actif")],
    async *lignes(params) {
      const ids = await idsTrouves(params, "PRODUIT");
      for (const p of await prisma.cptProduit.findMany({ where: ids ? { id: { in: ids } } : {}, orderBy: { code: "asc" } })) {
        yield { code: p.code, libelle: p.libelle, branche: libelle(LIBELLE_BRANCHE_CPT, p.branche), tarif: nombre(p.tarifReference), compteOdoo: p.compteOdoo, actif: p.actif ? "Oui" : "Non" };
      }
    },
  },
  "referentiel-comptes": {
    feuille: "Comptes",
    autorise: consulter,
    colonnes: [texte("libelle", "Compte", 28), texte("type", "Type", 22), texte("journalOdoo", "Journal Odoo"), texte("compteOdoo", "Compte Odoo"), texte("actif", "Actif")],
    async *lignes() {
      for (const c of await prisma.cptCompte.findMany({ orderBy: { libelle: "asc" } })) {
        yield { libelle: c.libelle, type: libelle(LIBELLE_TYPE_COMPTE_CPT, c.type), journalOdoo: c.journalOdoo, compteOdoo: c.compteOdoo, actif: c.actif ? "Oui" : "Non" };
      }
    },
  },
  "referentiel-taux": {
    feuille: "Taux de taxe",
    autorise: consulter,
    colonnes: [texte("branche", "Branche", 24), texte("produit", "Produit"), texte("nature", "Nature du contrat"), texte("taux", "Taux (%)"), date("dateEffet", "Date d'effet")],
    async *lignes() {
      for (const t of await prisma.cptTauxTca.findMany({ orderBy: [{ branche: "asc" }, { dateEffet: "desc" }] })) {
        yield { branche: libelle(LIBELLE_BRANCHE_CPT, t.branche), produit: t.produitCode, nature: libelle(LIBELLE_NATURE_CONTRAT_CPT, t.natureContrat), taux: (Number(t.taux) * 100).toLocaleString("fr-FR", { maximumFractionDigits: 4 }), dateEffet: t.dateEffet };
      }
    },
  },
  "referentiel-conventions": {
    feuille: "Conventions",
    autorise: remuneration,
    colonnes: [texte("partenaire", "Partenaire", 28), texte("produit", "Produit"), texte("nature", "Nature", 22), texte("taux", "Taux (%)"), texte("base", "Base", 18), texte("fait", "Fait générateur", 22), texte("mode", "Mode de règlement", 22), texte("apporteur", "Apporteur", 24), texte("beneficiaire", "Bénéficiaire", 24), date("dateEffet", "Date d'effet"), date("dateFin", "Date de fin")],
    async *lignes() {
      const lues = await prisma.cptConvention.findMany({ orderBy: [{ partenaire: { nom: "asc" } }, { dateEffet: "desc" }], include: { partenaire: { select: { nom: true } }, apporteur: { select: { nom: true } }, beneficiaire: { select: { nom: true } } } });
      for (const c of lues) {
        yield { partenaire: c.partenaire.nom, produit: c.produitCode, nature: libelle(LIBELLE_NATURE_REMUNERATION_CPT, c.nature), taux: (Number(c.taux) * 100).toLocaleString("fr-FR", { maximumFractionDigits: 4 }), base: libelle(LIBELLE_BASE_CONVENTION_CPT, c.base), fait: libelle(LIBELLE_FAIT_GENERATEUR_CPT, c.faitGenerateur), mode: libelle(LIBELLE_MODE_REGLEMENT_CPT, c.modeReglement), apporteur: c.apporteur?.nom, beneficiaire: c.beneficiaire?.nom, dateEffet: c.dateEffet, dateFin: c.dateFin };
      }
    },
  },
  "prime-acquise": {
    feuille: "Prime acquise (provisoire Q8)",
    autorise: consulter,
    colonnes: [texte("police", "Police", 18), texte("client", "Client", 28), montant("acquise", "Acquise (FCFA, méthode provisoire Q8)"), montant("nonAcquise", "Non acquise (FCFA, méthode provisoire Q8)")],
    async *lignes(params) {
      const periode = await prisma.cptPeriode.findFirst({ where: { mois: new Date(`${moisParam(params.mois)}T00:00:00.000Z`), statut: "CLOTUREE" }, select: { id: true } });
      if (!periode) return;
      const lire = (apres: object) => prisma.cptPrimeAcquise.findMany({ where: { periodeId: periode.id }, orderBy: [{ contrat: { numPolice: "asc" } }, { id: "asc" }], take: LOT, ...apres, include: { contrat: { select: { numPolice: true, client: { select: { nom: true } } } } } });
      for await (const l of parCurseur(lire)) yield { police: l.contrat.numPolice, client: l.contrat.client.nom, acquise: nombre(l.acquise), nonAcquise: nombre(l.nonAcquise) };
    },
  },
  "changements-cloture": {
    feuille: "Changements depuis la clôture",
    autorise: consulter,
    colonnes: [texte("rubrique", "Rubrique", 50), date("le", "Enregistré le"), texte("libelle", "Détail", 80)],
    async *lignes(params) {
      for (const r of (await changementsDepuisClotureCpt(prisma, moisParam(params.mois), 1_000_000)) ?? []) {
        for (const l of r.lignes) yield { rubrique: r.libelle, le: l.le, libelle: l.libelle };
      }
    },
  },
  "non-comptabilises-encaissements": {
    feuille: "Encaissements sans pièce",
    autorise: comptabilite,
    colonnes: COLONNES_ENCAISSEMENTS,
    lignes: () => lignesEncaissements(ENCAISSEMENTS_NON_COMPTABILISES_WHERE_CPT, [{ dateValeur: "asc" }, { reference: "asc" }]),
  },
  "non-comptabilises-reglements": {
    feuille: "Règlements sans pièce",
    autorise: (s) => comptabilite(s) && remuneration(s),
    colonnes: [texte("reference", "Référence", 18), date("date", "Date"), texte("partenaire", "Partenaire", 28), texte("nature", "Nature", 22), montant("montant", "Montant (FCFA)"), texte("referenceReglement", "Référence du paiement", 24)],
    async *lignes() {
      const lire = (apres: object) => prisma.cptReglementPartenaire.findMany({ where: REGLEMENTS_NON_COMPTABILISES_WHERE_CPT, orderBy: [{ date: "asc" }, { id: "asc" }], take: LOT, ...apres, include: { partenaire: { select: { nom: true } } } });
      for await (const r of parCurseur(lire)) yield { reference: r.reference, date: r.date, partenaire: r.partenaire.nom, nature: libelle(LIBELLE_NATURE_REMUNERATION_CPT, r.nature), montant: nombre(r.montant), referenceReglement: r.referenceReglement };
    },
  },
  "non-comptabilises-quittances": {
    feuille: "Quittances sans pièce",
    autorise: comptabilite,
    colonnes: [texte("reference", "Déclaration", 18), date("mois", "Mois"), texte("quittance", "Quittance", 22), date("quittanceDate", "Date de la quittance"), montant("montant", "Montant (FCFA)"), date("datePaiement", "Payée le")],
    async *lignes() {
      for (const d of await prisma.cptDeclarationTca.findMany({ where: QUITTANCES_NON_COMPTABILISEES_WHERE_CPT, orderBy: { mois: "asc" } })) {
        yield { reference: d.reference, mois: d.mois, quittance: d.quittanceNumero, quittanceDate: d.quittanceDate, montant: nombre(d.quittanceMontant), datePaiement: d.datePaiement };
      }
    },
  },
};
