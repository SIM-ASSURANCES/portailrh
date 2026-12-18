// Base « type production » pour la répétition de la fusion Pointage / Congés (lot 1, recette section A, base A2).
//
// À lancer sur une base JETABLE migrée et seedée AVANT la migration de fusion (anciennes clés `conges.*`) : elle y ajoute ce qu'une
// base de production a et qu'un seed n'a pas — rôles personnalisés portant des droits des DEUX modules, délégations actives et
// révoquées sur des permissions du Pointage, pointages, justifications dans tous les états, corrections, absences, jours fériés,
// congés dans les 6 statuts avec leurs plages (définitives et provisoires).
//
//   cd backend && DATABASE_URL=postgresql://postgres:pw@localhost:56500/a2_avant?schema=public npx tsx ../e2e/reference-fusion/preparer-base-production.ts
//
// Refus si le nom de la base ne contient ni « e2e », ni « jetable », ni « a2 ». Rejouable sans effet (identifiants fixes).
import "../../backend/prisma/chargerEnv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../backend/src/generated/prisma/client";

const url = process.env.DATABASE_URL ?? "";
const base = url.split("/").pop()?.split("?")[0] ?? "";
if (!/(e2e|jetable|a2)/i.test(base)) {
  console.error(`Refus : DATABASE_URL (${base || "absente"}) n'est pas une base jetable.`);
  process.exit(2);
}
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

/** Une permission sous son ancienne OU sa nouvelle clé (la base peut être avant ou après la migration). */
const AUTRE_CLE: Record<string, string> = {
  "conges.soumettre": "pointage.demander_conge",
  "conges.valider_rh": "pointage.valider_conge",
  "conges.annuler": "pointage.annuler_conge",
  "conges.consulter_tous": "pointage.consulter_conges",
};
async function permissionId(cle: string): Promise<string> {
  const p = (await prisma.permission.findUnique({ where: { key: cle } })) ?? (AUTRE_CLE[cle] ? await prisma.permission.findUnique({ where: { key: AUTRE_CLE[cle] } }) : null);
  if (!p) throw new Error(`Permission introuvable : ${cle}`);
  return p.id;
}
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;

async function main() {
  // --- Rôles personnalisés (créés à la main dans /admin/roles en production) ---------------------------------------------
  const roleAdjointe = await prisma.role.upsert({
    where: { name: "RH adjointe (fixture)" },
    update: {},
    create: { name: "RH adjointe (fixture)", description: "Rôle personnalisé : pointage, corrections et congés" },
  });
  const roleCombine = await prisma.role.upsert({
    where: { name: "Finance / RH combiné (fixture)" },
    update: {},
    create: { name: "Finance / RH combiné (fixture)", description: "Rôle combiné : décisions Trésorerie et droits des deux modules RH" },
  });
  const droits: Record<string, string[]> = {
    [roleAdjointe.id]: ["pointage.pointer", "pointage.consulter_historique", "pointage.corriger_pointage", "pointage.consulter_tous", "conges.soumettre", "conges.valider_rh", "conges.consulter_tous"],
    [roleCombine.id]: ["treso.valider_demande", "pointage.pointer", "pointage.corriger_pointage", "conges.soumettre", "conges.annuler"],
  };
  for (const [roleId, cles] of Object.entries(droits)) {
    for (const cle of cles) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId: await permissionId(cle) } },
        update: {},
        create: { roleId, permissionId: await permissionId(cle) },
      });
    }
  }
  const adjointe = await prisma.user.upsert({
    where: { email: "rh-adjointe@simassurances.test" },
    update: {},
    create: { email: "rh-adjointe@simassurances.test", fullName: "RH Adjointe", passwordHash: "x", roleId: roleAdjointe.id, isActive: true },
  });
  const combine = await prisma.user.upsert({
    where: { email: "combine@simassurances.test" },
    update: {},
    create: { email: "combine@simassurances.test", fullName: "Combiné Finance RH", passwordHash: "x", roleId: roleCombine.id, isActive: true },
  });

  const [collab, rh, resp] = await Promise.all(
    ["collaborateur@simassurances.test", "rh@simassurances.test", "responsable-commercial@simassurances.test"].map(userId)
  );

  // --- Délégations de permissions du Pointage (2 actives, 1 révoquée) ---------------------------------------------------
  const pointer = await permissionId("pointage.pointer");
  const corriger = await permissionId("pointage.corriger_pointage");
  const histo = await permissionId("pointage.consulter_historique");
  await prisma.permissionDelegation.upsert({
    where: { id: "fixture-deleg-1" },
    update: {},
    create: { id: "fixture-deleg-1", donneurId: rh, beneficiaireId: collab, permissionId: corriger, estActive: true },
  });
  await prisma.permissionDelegation.upsert({
    where: { id: "fixture-deleg-2" },
    update: {},
    create: { id: "fixture-deleg-2", donneurId: adjointe.id, beneficiaireId: resp, permissionId: histo, estActive: true },
  });
  await prisma.permissionDelegation.upsert({
    where: { id: "fixture-deleg-3" },
    update: {},
    create: { id: "fixture-deleg-3", donneurId: combine.id, beneficiaireId: collab, permissionId: pointer, estActive: false, revokedAt: new Date("2026-11-20T10:00:00Z"), revokedById: combine.id },
  });

  // --- Pointages, justifications, corrections, absences, jours fériés ------------------------------------------------------
  const jours = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12"];
  const statuts = ["EN_ATTENTE", "SOUMISE", "ACCEPTEE", "REFUSEE"] as const;
  for (const [i, jour] of jours.entries()) {
    const arrivee = await prisma.pointage.upsert({
      where: { id: `fixture-arr-${i}` },
      update: {},
      create: {
        id: `fixture-arr-${i}`, type: "ARRIVEE", source: "ORDINATEUR", heure: new Date(`${jour}T08:${10 + i}:00Z`), heurePrevue: "07:45",
        estRetard: true, minutesRetard: 10 + i, ipAddress: "10.9.9.9", userId: collab,
      },
    });
    await prisma.pointage.upsert({
      where: { id: `fixture-dep-${i}` },
      update: {},
      create: { id: `fixture-dep-${i}`, type: "DEPART", source: "ORDINATEUR", heure: new Date(`${jour}T17:00:00Z`), ipAddress: "10.9.9.9", userId: collab },
    });
    await prisma.justificationPointage.upsert({
      where: { pointageId: arrivee.id },
      update: {},
      create: {
        pointageId: arrivee.id, statut: statuts[i], motif: i === 0 ? null : "Embouteillage (fixture)", soumiseAt: i === 0 ? null : new Date(`${jour}T09:00:00Z`),
        decideurId: i >= 2 ? resp : null, decisionAt: i >= 2 ? new Date(`${jour}T10:00:00Z`) : null, motifRefus: i === 3 ? "Motif insuffisant (fixture)" : null,
      },
    });
  }
  await prisma.correctionPointage.upsert({
    where: { id: "fixture-corr-1" },
    update: {},
    create: { id: "fixture-corr-1", ancienneValeur: "08:10", nouvelleValeur: "07:50", motif: "Erreur de saisie (fixture)", pointageId: "fixture-arr-0", effectueParId: rh },
  });
  await prisma.absence.upsert({ where: { id: "fixture-abs-1" }, update: {}, create: { id: "fixture-abs-1", date: new Date("2026-11-03T00:00:00Z"), userId: collab, statut: "A_CONTROLER" } });
  await prisma.absence.upsert({ where: { id: "fixture-abs-2" }, update: {}, create: { id: "fixture-abs-2", date: new Date("2026-11-04T00:00:00Z"), userId: collab, statut: "CONFIRMEE", controleParId: rh } });
  for (const [i, d] of ["2026-11-01", "2026-12-25"].entries()) {
    await prisma.jourFerie.upsert({ where: { date: new Date(`${d}T00:00:00Z`) }, update: {}, create: { id: `fixture-ferie-${i}`, date: new Date(`${d}T00:00:00Z`), libelle: `Férié (fixture) ${i}` } });
  }

  // --- Congés dans les 6 statuts, avec leurs plages (définitives pour les validées, provisoires pour les demandes en cours) -----
  const conges: { statut: "EN_ATTENTE_RESPONSABLE" | "EN_ATTENTE_RH" | "VALIDEE" | "REJETEE" | "ANNULEE" | "MODIFICATION_DEMANDEE"; debut: string; fin: string; plage: boolean; provisoire: boolean }[] = [
    { statut: "EN_ATTENTE_RESPONSABLE", debut: "2026-12-21", fin: "2026-12-22", plage: true, provisoire: true },
    { statut: "EN_ATTENTE_RH", debut: "2026-12-23", fin: "2026-12-23", plage: true, provisoire: true },
    { statut: "VALIDEE", debut: "2026-12-28", fin: "2026-12-30", plage: true, provisoire: false },
    { statut: "REJETEE", debut: "2027-01-04", fin: "2027-01-05", plage: false, provisoire: false },
    { statut: "ANNULEE", debut: "2027-01-11", fin: "2027-01-12", plage: false, provisoire: false },
    { statut: "MODIFICATION_DEMANDEE", debut: "2027-01-18", fin: "2027-01-19", plage: true, provisoire: true },
  ];
  for (const [i, c] of conges.entries()) {
    const conge = await prisma.demandeConge.upsert({
      where: { reference: `CNG-FIXT-${String(i + 1).padStart(4, "0")}` },
      update: {},
      create: {
        reference: `CNG-FIXT-${String(i + 1).padStart(4, "0")}`, nature: i % 2 === 0 ? "CONGE" : "PERMISSION_EXCEPTIONNELLE", motif: `Congé de fixture ${i + 1}`,
        dateDebut: new Date(`${c.debut}T00:00:00Z`), dateFin: new Date(`${c.fin}T00:00:00Z`), nbJoursOuvres: 1 + (i % 2), statut: c.statut,
        userId: collab, creeParId: collab, valideParId: c.statut === "VALIDEE" ? rh : null, valideAt: c.statut === "VALIDEE" ? new Date("2026-12-01T10:00:00Z") : null,
        motifRejet: c.statut === "REJETEE" ? "Période chargée (fixture)" : null, motifAnnulation: c.statut === "ANNULEE" ? "Plus nécessaire (fixture)" : null,
        motifModification: c.statut === "MODIFICATION_DEMANDEE" ? "Préciser les dates (fixture)" : null,
      },
    });
    if (c.plage) {
      await prisma.plageAbsenceAutorisee.upsert({
        where: { id: `fixture-plage-${i}` },
        update: {},
        create: { id: `fixture-plage-${i}`, date: new Date(`${c.debut}T00:00:00Z`), heureDebut: "00:00", heureFin: "23:59", source: "CONGE", userId: collab, demandeCongeId: conge.id, provisoire: c.provisoire },
      });
    }
  }
  console.log(`Base « type production » prête (${base}) : 2 rôles personnalisés, 3 délégations (1 révoquée), 4 pointages justifiés, 6 congés.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
