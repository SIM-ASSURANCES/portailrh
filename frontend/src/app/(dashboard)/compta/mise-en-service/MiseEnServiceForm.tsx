"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button, Input } from "@/components/ui";

import { mettreEnServiceCptAction } from "./actions";

/** Deux étapes dans l'ordre : télécharger la sauvegarde, puis saisir la phrase exacte. Le serveur revérifie les deux. */
export function MiseEnServiceForm({ phrase }: { phrase: string }) {
  const router = useRouter();
  const [empreinte, setEmpreinte] = useState<string | null>(null);
  const [saisie, setSaisie] = useState("");
  const [chargement, setChargement] = useState(false);
  const [enCours, startTransition] = useTransition();

  async function telecharger() {
    setChargement(true);
    try {
      const reponse = await fetch("/api/compta/mise-en-service/sauvegarde", { cache: "no-store" });
      if (!reponse.ok) {
        toast.error(await reponse.text());
        return;
      }
      const nom = /filename="([^"]+)"/.exec(reponse.headers.get("Content-Disposition") ?? "")?.[1] ?? "sauvegarde-compta.json";
      const url = URL.createObjectURL(await reponse.blob());
      const lien = document.createElement("a");
      lien.href = url;
      lien.download = nom;
      lien.click();
      URL.revokeObjectURL(url);
      setEmpreinte(reponse.headers.get("X-Backup-Sha256"));
    } catch {
      toast.error("La sauvegarde n'a pas pu être téléchargée.");
    } finally {
      setChargement(false);
    }
  }

  function mettreEnService() {
    if (!empreinte) return;
    startTransition(async () => {
      const r = await mettreEnServiceCptAction(saisie, empreinte);
      if (r.status === "error") toast.error(r.message);
      else toast.success(r.message);
      setEmpreinte(null);
      setSaisie("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="font-bold text-foreground">1. Télécharger la sauvegarde</h3>
        <Button type="button" variant="secondary" data-sauvegarder loading={chargement} disabled={chargement || enCours} onClick={telecharger}>
          Télécharger la sauvegarde
        </Button>
        {empreinte && <p className="break-all text-sm text-foreground">Sauvegarde téléchargée. Empreinte : {empreinte}</p>}
      </div>
      <div className="space-y-2">
        <h3 className="font-bold text-foreground">2. Effacer les données de test et mettre en service</h3>
        <Input
          name="confirmation"
          label={`Saisissez ${phrase} pour confirmer`}
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          autoComplete="off"
        />
        <Button type="button" variant="danger" data-mettre-en-service loading={enCours} disabled={enCours || !empreinte || saisie !== phrase} onClick={mettreEnService}>
          Remettre à zéro et mettre en service
        </Button>
        {!empreinte && <p className="text-sm text-foreground">Téléchargez d&apos;abord la sauvegarde.</p>}
      </div>
    </div>
  );
}
