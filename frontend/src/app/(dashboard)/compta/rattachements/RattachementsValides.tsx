"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge, Button, Input } from "@/components/ui";

import { annulerRattachementCptAction } from "./actions";

export interface RattachementValideLigne {
  id: string;
  encaissement: string;
  dateValeur: string;
  payeur: string;
  police: string;
  client: string;
  rang: number;
  montant: string;
  valide: string;
  confirmePar: string | null;
  /** Numéro du chèque de l'encaissement, le cas échéant. */
  cheque: string | null;
  annulation: string | null;
  motifAnnulation: string | null;
  /** Taxe née de ce rattachement : « à régulariser » après annulation. */
  taxe: string | null;
  /** Raison pour laquelle ce compte ne peut pas annuler (validateur, confirmateur) ; nul : possible. */
  blocage: string | null;
}

/**
 * Rattachements validés et annulés (C-83), en cartes (aucun défilement horizontal sur téléphone). L'annulation n'apparaît qu'avec
 * `cpt.annuler_rattachement` ; l'action serveur revérifie le droit, le validateur et le confirmateur.
 */
export function RattachementsValides({ rows, peutAnnuler, vide }: { rows: RattachementValideLigne[]; peutAnnuler: boolean; vide: string }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [motif, setMotif] = useState("");
  const [piece, setPiece] = useState("");
  const [erreur, setErreur] = useState<{ id: string; message: string } | null>(null);
  const [enCours, startTransition] = useTransition();

  function annuler(id: string) {
    setErreur(null);
    startTransition(async () => {
      const r = await annulerRattachementCptAction(id, motif, piece);
      if (r.status === "error") {
        setErreur({ id, message: r.message });
        toast.error(r.message);
        return;
      }
      toast.success(r.message);
      setOuvert(null);
      router.refresh();
    });
  }

  if (rows.length === 0) return <p className="rounded-lg border border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">{vide}</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.id} className="rounded-xl border border-border bg-card p-3 shadow-elevated [overflow-wrap:anywhere]" data-rattachement-valide={r.encaissement} data-police={r.police}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="font-semibold text-foreground">
                <span className="tabular-nums">{r.montant}</span> · {r.police} · échéance {r.rang}
              </div>
              <div className="break-words text-xs text-muted-foreground">
                {r.client} · {r.encaissement} du {r.dateValeur} · {r.payeur}
                {r.cheque ? ` · chèque n° ${r.cheque}` : ""}
              </div>
              <div className="text-xs text-muted-foreground">
                Validé {r.valide}
                {r.confirmePar ? ` · confirmé par ${r.confirmePar}` : ""}
              </div>
              {r.annulation && (
                <div className="space-y-1" data-annulation>
                  <Badge variant="danger">Annulé</Badge>
                  <p className="break-words text-xs text-foreground">
                    {r.annulation} — {r.motifAnnulation}
                  </p>
                </div>
              )}
              {r.annulation && r.taxe && (
                <p className="text-xs font-semibold text-warning" data-taxe-a-regulariser>
                  Taxe à régulariser : {r.taxe}
                </p>
              )}
            </div>
            {peutAnnuler && !r.annulation && (
              <Button type="button" variant="secondary" disabled={r.blocage !== null || enCours} onClick={() => { setErreur(null); setMotif(""); setPiece(""); setOuvert(ouvert === r.id ? null : r.id); }} data-annuler-ouvrir>
                Annuler la validation
              </Button>
            )}
          </div>
          {peutAnnuler && !r.annulation && r.blocage && (
            <p className="mt-2 text-sm text-foreground" data-annuler-blocage>
              {r.blocage}
            </p>
          )}
          {ouvert === r.id && (
            <div className="mt-3 space-y-3" data-annuler-formulaire>
              <p className="text-sm text-muted-foreground">
                L&apos;échéance redevient due et le montant revient « à rattacher ». Le rattachement et son historique restent.
                {r.taxe ? ` La taxe déjà calculée (${r.taxe}) reste comptée et sera signalée « à régulariser ».` : ""}
              </p>
              <Input name="motif" label="Motif (10 caractères au moins)" value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={500} disabled={enCours} />
              <Input name="piece" label="Pièce Odoo de contre-passation (facultatif)" value={piece} onChange={(e) => setPiece(e.target.value)} maxLength={40} disabled={enCours} />
              <Button type="button" variant="danger" loading={enCours} disabled={enCours || motif.trim().length < 10} onClick={() => annuler(r.id)} data-annuler-confirmer>
                Confirmer l&apos;annulation
              </Button>
            </div>
          )}
          {erreur?.id === r.id && (
            <p role="alert" className="mt-2 text-sm text-danger" data-annuler-erreur>
              {erreur.message}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
