"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui";

import { cloturerMoisAction } from "./actions";

/** « Clôturer le mois » : confirmation en deux temps (définitif). Grisé avec la phrase du serveur tant qu'il y a une raison. */
export function ClotureBouton({ mois, libelle, raison }: { mois: string; libelle: string; raison: string | null }) {
  const router = useRouter();
  const [confirmer, setConfirmer] = useState(false);
  const [enCours, startTransition] = useTransition();

  function cloturer() {
    startTransition(async () => {
      const r = await cloturerMoisAction(mois);
      if (r.status === "error") toast.error(r.message);
      else toast.success(r.message);
      setConfirmer(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      {confirmer ? (
        <div className="space-y-2 rounded-lg border border-warning/40 bg-warning-bg p-3" data-cloture-confirmation>
          <p className="text-sm text-foreground">
            La clôture du mois {libelle} est définitive : plus aucune écriture ne pourra être datée de ce mois, et il ne se rouvre pas.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" data-confirmer-cloture loading={enCours} disabled={enCours} onClick={cloturer}>
              Confirmer la clôture
            </Button>
            <Button type="button" variant="secondary" disabled={enCours} onClick={() => setConfirmer(false)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" data-cloturer disabled={raison !== null} onClick={() => setConfirmer(true)}>
          Clôturer le mois {libelle}
        </Button>
      )}
      {raison && (
        <p data-cloture-impossible className="text-sm text-foreground">
          {raison}
        </p>
      )}
    </div>
  );
}
