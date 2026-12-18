// Date simulée, TESTS SEULEMENT (jamais chargée par l'application). `E2E_DATE_SIMULEE=AAAA-MM-JJ` décale l'horloge JavaScript d'un nombre
// entier de jours : l'heure du jour est conservée, le temps continue de s'écouler (les délais et les minuteurs restent justes).
// À charger dans le serveur ET dans le script, sinon ils ne sont pas d'accord sur « aujourd'hui » :
//   export E2E_DATE_SIMULEE=2026-12-05 NODE_OPTIONS="--require $(pwd -W)/e2e/date-simulee.cjs"
//   PLANIFICATEUR_ACTIF=false bash e2e/base-jetable.sh && node e2e/conges-recette.mjs
// Limites : l'horloge de PostgreSQL (`now()`) et celle du navigateur ne sont PAS décalées. Une date simulée doit rester dans le FUTUR proche,
// sinon le cookie de session paraît expiré au navigateur.
const cible = process.env.E2E_DATE_SIMULEE;
if (cible && !globalThis.__dateSimulee) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cible)) throw new Error("E2E_DATE_SIMULEE attend AAAA-MM-JJ.");
  const Reelle = Date;
  const jourReel = new Reelle().toISOString().slice(0, 10);
  const decalage = Reelle.parse(`${cible}T00:00:00Z`) - Reelle.parse(`${jourReel}T00:00:00Z`);
  const maintenant = () => Reelle.now() + decalage;
  // Un mandataire (et non une sous-classe) : `instanceof`, `Date()` sans `new`, `Date.parse` et `Date.UTC` restent ceux d'origine.
  globalThis.Date = new Proxy(Reelle, {
    construct: (D, args, nouvelle) => Reflect.construct(D, args.length === 0 ? [maintenant()] : args, nouvelle),
    apply: () => new Reelle(maintenant()).toString(),
    get: (D, cle, recepteur) => (cle === "now" ? maintenant : Reflect.get(D, cle, recepteur)),
  });
  globalThis.__dateSimulee = cible;
}
