// Attentes partagées des scripts Playwright. JAMAIS « networkidle » : le flux temps réel du portail (SSE, /api/events) garde une
// requête ouverte, le réseau n'est jamais au repos. JAMAIS de délai fixe : on attend un élément précis ou un état précis de la page.

/**
 * Attend un élément précis, présent ET pris en main par React (clé interne posée sur lui à l'hydratation) : un champ rempli avant
 * l'hydratation reviendrait à sa valeur initiale, un bouton cliqué avant ne ferait rien.
 */
export async function attendreElement(page, selecteur = "h1", options) {
  await page.waitForFunction(
    (s) => {
      const element = document.querySelector(s);
      return !!element && Object.keys(element).some((cle) => cle.startsWith("__reactFiber"));
    },
    selecteur,
    options,
  );
}

/** Ouvre une adresse et attend l'élément qui prouve que la page est prête. */
export async function allerA(page, url, selecteur) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await attendreElement(page, selecteur);
}

/** Recharge la page et attend l'élément qui prouve qu'elle est prête. */
export async function recharger(page, selecteur) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await attendreElement(page, selecteur);
}

export const estActionServeur = (requete) => requete.method() === "POST" && !!requete.headers()["next-action"];

/** Après l'envoi d'une action serveur : réponse entièrement reçue, puis plus aucun bouton « en cours » (écran à jour). */
export async function attendreAction(page, requete) {
  const reponse = await requete.response();
  if (reponse) await reponse.finished();
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
}

/** Déclenche une action serveur (clic…), attend qu'elle soit appliquée et rend la requête (pour la rejouer). */
export async function declencherAction(page, declencher) {
  const [requete] = await Promise.all([page.waitForRequest(estActionServeur), declencher()]);
  await attendreAction(page, requete);
  return requete;
}

/**
 * Attend qu'une condition précise soit vraie (texte à l'écran, ligne en base). Rend `false` à l'échéance au lieu de lever : le
 * contrôle échoue alors sous son propre nom et le script continue.
 */
export async function attendreQue(condition, delaiMax = 15_000) {
  const fin = Date.now() + delaiMax;
  for (;;) {
    if (await Promise.resolve(condition()).catch(() => false)) return true;
    if (Date.now() >= fin) return false;
    await new Promise((resoudre) => setTimeout(resoudre, 100));
  }
}
