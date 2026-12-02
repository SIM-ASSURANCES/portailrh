"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge, Button, Input } from "@/components/ui";
import { MOTIF_ANOMALIE_MIN_CPT } from "backend/client";

import { traiterAnomalieCptAction } from "./actions";

export interface AnomalieLigne {
  type: string;
  typeLibelle: string;
  cle: string;
  libelle: string;
  detail: string;
  date: string;
  montant: string | null;
  liens: { libelle: string; href: string }[];
  traitement: string | null;
  motif: string | null;
  /** Raison qui interdit de traiter (droit manquant), ou `null`. */
  blocage: string | null;
}

/** Anomalies en cartes (aucun défilement horizontal sur téléphone). « Marquer traitée » est grisé avec la raison, jamais caché. */
export function ListeAnomalies({ lignes, vide }: { lignes: AnomalieLigne[]; vide: string }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [motif, setMotif] = useState("");
  const [enCours, startTransition] = useTransition();

  function traiter(type: string, cle: string) {
    startTransition(async () => {
      const r = await traiterAnomalieCptAction(type, cle, motif);
      if (r.status === "error") {
        toast.error(r.message);
        return;
      }
      toast.success(r.message);
      setOuvert(null);
      setMotif("");
      router.refresh();
    });
  }

  if (lignes.length === 0) return <p className="rounded-lg border border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground" data-anomalies-vide>{vide}</p>;
  return (
    <ul className="space-y-2">
      {lignes.map((a) => {
        const id = `${a.type}|${a.cle}`;
        return (
          <li key={id} className="space-y-2 rounded-xl border border-border bg-card p-3 shadow-elevated [overflow-wrap:anywhere]" data-anomalie={a.type} data-anomalie-cle={a.cle}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={a.traitement ? "neutral" : "warning"}>{a.typeLibelle}</Badge>
              <span className="text-xs text-muted-foreground tabular-nums">{a.date}</span>
              {a.montant && <span className="text-sm font-bold tabular-nums">{a.montant}</span>}
            </div>
            <p className="font-semibold text-foreground">{a.libelle}</p>
            <p className="text-sm text-muted-foreground">{a.detail}</p>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {a.liens.map((l) => (
                <Link key={l.href + l.libelle} href={l.href} className="font-semibold text-primary underline" data-anomalie-lien>
                  {l.libelle}
                </Link>
              ))}
            </p>
            {a.traitement ? (
              <p className="text-xs text-foreground" data-anomalie-traitement>
                Traitée {a.traitement} — {a.motif}
              </p>
            ) : ouvert === id ? (
              <div className="space-y-2" data-anomalie-formulaire>
                <Input name="motif" label="Motif" required value={motif} onChange={(e) => setMotif(e.target.value)} hint={`${MOTIF_ANOMALIE_MIN_CPT} caractères au moins. Rien n'est corrigé dans les données.`} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" loading={enCours} disabled={motif.trim().length < MOTIF_ANOMALIE_MIN_CPT} onClick={() => traiter(a.type, a.cle)} data-anomalie-confirmer>
                    Confirmer
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setOuvert(null)}>
                    Fermer
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <Button type="button" variant="secondary" disabled={a.blocage !== null} onClick={() => { setOuvert(id); setMotif(""); }} data-anomalie-traiter>
                  Marquer traitée
                </Button>
                {a.blocage && <p className="text-xs text-muted-foreground" data-anomalie-blocage>{a.blocage}</p>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
