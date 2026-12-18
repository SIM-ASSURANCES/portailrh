"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button, Input } from "@/components/ui";

import { modifierDelaiRemiseAction } from "./actions";

export function DelaiRemise({ valeur, peutEcrire }: { valeur: number; peutEcrire: boolean }) {
  const router = useRouter();
  const [saisie, setSaisie] = useState(String(valeur));
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, startTransition] = useTransition();

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    startTransition(async () => {
      const r = await modifierDelaiRemiseAction(saisie);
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
    <form onSubmit={envoyer} className="flex flex-wrap items-end gap-3" data-form-delai-remise>
      <div className="w-full sm:w-56">
        <Input name="delaiRemise" label="Délai avant signalement (jours)" inputMode="numeric" value={saisie} onChange={(e) => setSaisie(e.target.value)} disabled={!peutEcrire || enCours} />
      </div>
      <Button type="submit" variant="secondary" loading={enCours} disabled={!peutEcrire || enCours}>
        Enregistrer
      </Button>
      {!peutEcrire && <p className="w-full text-sm text-foreground">Le délai est réglé par les comptes qui paramètrent le module.</p>}
      {erreur && (
        <p role="alert" data-message-delai-remise className="w-full text-sm text-danger">
          {erreur}
        </p>
      )}
    </form>
  );
}
