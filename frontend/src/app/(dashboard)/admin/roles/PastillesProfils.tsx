/** Pastilles des rôles / profils qui portent un droit par défaut (indication de lecture : la permission reste la seule autorité). */
export function PastillesProfils({ profils }: { profils?: string[] }) {
  if (!profils || profils.length === 0) return null;
  return (
    <span data-profils className="mt-1 flex flex-wrap gap-1">
      {profils.map((p) => (
        <span key={p} className="rounded-full bg-primary-bg px-2 py-0.5 text-[11px] font-semibold leading-tight text-primary">
          {p}
        </span>
      ))}
    </span>
  );
}
