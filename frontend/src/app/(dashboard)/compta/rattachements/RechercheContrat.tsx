"use client";

import { useState, useTransition } from "react";

import { Button, Input } from "@/components/ui";

import { chercherContratsCptAction, type ResultatRechercheContratCpt } from "./actions";

/**
 * Retrouver le contrat par ce que le commercial sait : client, partenaire, produit ou police (GC-CORR corr-g). Choisir un contrat remplit
 * le formulaire d'identification ; rien n'est enregistré ici. En cartes empilées : utilisable au téléphone.
 */
export function RechercheContrat({ onChoisi }: { onChoisi: (police: string, rang: string) => void }) {
  const [saisie, setSaisie] = useState("");
  const [resultat, setResultat] = useState<ResultatRechercheContratCpt | null>(null);
  const [enCours, startTransition] = useTransition();

  function chercher() {
    startTransition(async () => {
      setResultat(await chercherContratsCptAction(saisie));
    });
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3" data-recherche-contrat aria-live="polite">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input
            name="rechercheContrat"
            label="Chercher le contrat (client, partenaire, produit ou police)"
            value={saisie}
            maxLength={120}
            onChange={(e) => setSaisie(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (saisie.trim()) chercher();
              }
            }}
          />
        </div>
        <Button type="button" variant="secondary" loading={enCours} disabled={enCours || saisie.trim() === ""} onClick={chercher} data-recherche-contrat-lancer>
          Chercher
        </Button>
      </div>

      {resultat?.status === "error" && (
        <p role="alert" className="text-sm text-danger">
          {resultat.message}
        </p>
      )}
      {resultat?.status === "success" && resultat.contrats.length === 0 && (
        <p className="text-sm text-muted-foreground" data-recherche-contrat-aucun>
          Aucun contrat trouvé. S&apos;il n&apos;existe vraiment pas, utilisez « Contrat introuvable ».
        </p>
      )}
      {resultat?.status === "success" && resultat.contrats.length > 0 && (
        <ul className="space-y-2">
          {resultat.contrats.map((c) => (
            <li key={c.police} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2 sm:flex-row sm:items-center sm:justify-between" data-contrat-trouve={c.police}>
              <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                <div className="font-semibold text-foreground">{c.police}</div>
                <div className="text-foreground">
                  {c.client} · {c.produit}
                  {c.partenaire ? ` · ${c.partenaire}` : ""}
                </div>
                <div className="text-xs text-muted-foreground">
                  {c.echeance ? `Échéance ${c.echeance.rang} du ${c.echeance.datePrevue} · reste dû ${c.echeance.reste}` : "Aucune échéance ouverte"}
                </div>
              </div>
              <Button type="button" variant="secondary" disabled={!c.echeance} onClick={() => onChoisi(c.police, c.echeance ? String(c.echeance.rang) : "")} data-contrat-choisir>
                Choisir
              </Button>
            </li>
          ))}
        </ul>
      )}
      {resultat?.status === "success" && !resultat.complet && <p className="text-xs text-muted-foreground">D&apos;autres contrats correspondent : précisez la recherche.</p>}
    </div>
  );
}
