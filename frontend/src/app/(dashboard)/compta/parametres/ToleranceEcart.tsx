"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button, Input } from "@/components/ui";

import { modifierToleranceEcartAction } from "./actions";

export function ToleranceEcart({ valeur, peutEcrire }: { valeur: number; peutEcrire: boolean }) {
  const router = useRouter();
  const [saisie, setSaisie] = useState(String(valeur));
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, startTransition] = useTransition();

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    startTransition(async () => {
      const r = await modifierToleranceEcartAction(saisie);
      if (r.status === "error") {
        setErreur(r.message);
        toast.error(r.message);
        return;
      }
      toast.success(r.message);
      router.refresh();
    });
  }

  return (
    <form onSubmit={envoyer} className="flex flex-wrap items-end gap-3" data-form-tolerance>
      <div className="w-full sm:w-56">
        <Input name="tolerance" label="Écart toléré (FCFA)" inputMode="decimal" value={saisie} onChange={(e) => setSaisie(e.target.value)} disabled={!peutEcrire || enCours} />
      </div>
      <Button type="submit" variant="secondary" loading={enCours} disabled={!peutEcrire || enCours}>
        Enregistrer
      </Button>
      {!peutEcrire && <p className="w-full text-sm text-foreground">La tolérance est réglée par les comptes qui paramètrent le module.</p>}
      {erreur && (
        <p role="alert" data-message-tolerance className="w-full text-sm text-danger">
          {erreur}
        </p>
      )}
    </form>
  );
}
