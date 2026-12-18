"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button, Textarea } from "@/components/ui";

import { traiterEcartRemunerationAction } from "./actions";

/** « Marquer traitée » : le bouton ouvre le motif ; sans le droit, il reste visible, grisé avec la raison. */
export function TraiterEcart({ alerteId, autorise }: { alerteId: string; autorise: boolean }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [motif, setMotif] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, startTransition] = useTransition();

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    startTransition(async () => {
      const r = await traiterEcartRemunerationAction(alerteId, motif);
      if (r.status === "error") {
        setErreur(r.message);
        toast.error(r.message);
        return;
      }
      toast.success(r.message);
      setOuvert(false);
      router.refresh();
    });
  }

  if (!ouvert) {
    return (
      <div className="space-y-1">
        <Button type="button" variant="secondary" disabled={!autorise} onClick={() => setOuvert(true)} data-traiter-ecart>
          Marquer traitée
        </Button>
        {!autorise && <p className="max-w-xs whitespace-normal text-xs text-foreground">Votre rôle ne permet pas de gérer les conventions.</p>}
      </div>
    );
  }
  return (
    <form onSubmit={envoyer} className="min-w-64 space-y-2 whitespace-normal" data-form-traiter-ecart>
      <Textarea name="motif" label="Motif" required rows={2} hint="10 caractères au moins." value={motif} onChange={(e) => setMotif(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={enCours} disabled={enCours}>
          Confirmer
        </Button>
        <Button type="button" variant="secondary" disabled={enCours} onClick={() => setOuvert(false)}>
          Fermer
        </Button>
      </div>
      {erreur && (
        <p role="alert" data-message-ecart className="text-sm text-danger">
          {erreur}
        </p>
      )}
    </form>
  );
}
