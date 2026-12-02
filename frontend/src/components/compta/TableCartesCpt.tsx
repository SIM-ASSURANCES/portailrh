"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Sous 768 px, un tableau de Gestion Compta s'affiche en cartes empilées (une par ligne, chaque valeur sous le titre de sa colonne) au
 * lieu de défiler horizontalement (GC-CORR, écran mobile du commercial). Au-delà, le tableau est inchangé. Un seul balisage : les
 * titres de colonne sont recopiés sur les cellules (`data-label`) après l'affichage.
 */
const CARTES = [
  "max-md:[&_table]:block max-md:[&_table]:w-full max-md:[&_table]:min-w-0",
  "max-md:[&_thead]:block max-md:[&_thead_tr]:block max-md:[&_thead_th:not(:has(input))]:hidden",
  "max-md:[&_thead_th:has(input)]:block max-md:[&_thead_th:has(input)]:w-auto max-md:[&_thead_th:has(input)]:after:content-['_Tout_sélectionner']",
  "max-md:[&_tbody]:block max-md:[&_tfoot]:block max-md:[&_tbody_tr]:block max-md:[&_tfoot_tr]:block max-md:[&_tbody_tr]:py-2",
  "max-md:[&_td]:block max-md:[&_tbody_th]:block max-md:[&_tfoot_th]:block max-md:[&_td]:w-auto max-md:[&_td]:py-1",
  "max-md:[&_td]:text-left max-md:[&_td]:whitespace-normal max-md:[&_td_*]:whitespace-normal max-md:[&_td]:[overflow-wrap:anywhere]",
  "max-md:[&_td[data-label]]:before:block max-md:[&_td[data-label]]:before:text-xs max-md:[&_td[data-label]]:before:font-semibold",
  "max-md:[&_td[data-label]]:before:text-muted-foreground max-md:[&_td[data-label]]:before:content-[attr(data-label)]",
].join(" ");

function poserLesTitres(racine: HTMLElement) {
  for (const table of racine.querySelectorAll("table")) {
    const titres = [...table.querySelectorAll("thead tr:last-child > th")].map((th) => th.textContent?.trim() ?? "");
    for (const ligne of table.querySelectorAll("tbody > tr, tfoot > tr")) {
      let colonne = 0;
      for (const cellule of ligne.children as HTMLCollectionOf<HTMLTableCellElement>) {
        const titre = titres[colonne];
        if (titre && cellule.colSpan === 1) cellule.setAttribute("data-label", titre);
        colonne += cellule.colSpan;
      }
    }
  }
}

export function TableCartesCpt({ children, className = "" }: { children: ReactNode; className?: string }) {
  const racine = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = racine.current;
    if (!element) return;
    poserLesTitres(element);
    const observateur = new MutationObserver(() => poserLesTitres(element));
    observateur.observe(element, { childList: true, subtree: true });
    return () => observateur.disconnect();
  }, []);
  return (
    <div ref={racine} className={`${className} ${CARTES}`} data-table-cartes>
      {children}
    </div>
  );
}
