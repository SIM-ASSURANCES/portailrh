/** Liens d'export d'une liste (GC-10 10d), avec les filtres appliqués à l'écran. La route revérifie le droit. */
export function LiensExportCpt({ liste, filtres = {}, libelle = "Exporter" }: { liste: string; filtres?: Record<string, string | null | undefined>; libelle?: string }) {
  const lien = (format: "csv" | "xlsx") => {
    const p = new URLSearchParams();
    for (const [cle, valeur] of Object.entries(filtres)) if (valeur) p.set(cle, valeur);
    p.set("format", format);
    return `/api/compta/export/listes/${liste}?${p.toString()}`;
  };
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-export-liste={liste}>
      <span className="text-muted-foreground">{libelle} :</span>
      <a href={lien("csv")} className="font-semibold text-primary underline" data-export-csv>
        CSV
      </a>
      <a href={lien("xlsx")} className="font-semibold text-primary underline" data-export-xlsx>
        Excel
      </a>
    </p>
  );
}
