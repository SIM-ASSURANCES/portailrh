import { largeurBarreCpt } from "backend";

export interface BarreCpt {
  cle: string;
  libelle: string;
  /** Montant en centimes : donne la longueur de la barre. */
  valeur: bigint;
  /** Montant mis en forme, affiché à côté. */
  texte: string;
}

/** Barres horizontales en SVG tracé à la main. Aucun `<title>` dans le SVG (React 19 le déplacerait dans l'en-tête du document). */
export function BarresCpt({ barres, vide = "Aucun montant sur la période." }: { barres: BarreCpt[]; vide?: string }) {
  if (barres.every((b) => b.valeur === BigInt(0))) return <p className="text-sm text-muted-foreground">{vide}</p>;
  const maximum = barres.reduce((m, b) => (b.valeur > m ? b.valeur : m), BigInt(0));
  return (
    <ul className="space-y-2">
      {barres.map((b) => (
        <li key={b.cle} data-barre={b.cle} data-valeur={b.valeur.toString()}>
          <div className="flex flex-wrap justify-between gap-x-3 text-sm">
            <span className="min-w-0 break-words text-foreground">{b.libelle}</span>
            <span className="font-bold tabular-nums text-foreground">{b.texte}</span>
          </div>
          <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1 h-2 w-full" aria-hidden="true">
            <rect x="0" y="0" width="100" height="6" className="fill-muted" />
            <rect x="0" y="0" width={largeurBarreCpt(b.valeur, maximum)} height="6" className="fill-primary" />
          </svg>
        </li>
      ))}
    </ul>
  );
}
