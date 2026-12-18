"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge, Button } from "@/components/ui";

import { choisirSuggestionRattachementCptAction, suggestionsRattachementCptAction, type ResultatSuggestionsCpt } from "./actions";

/**
 * Aide au rattachement sans référence (lot GC-5g, T13) : les contrats dont une échéance en cours est égale au montant, ceux au nom du
 * payeur d'abord. Retenir une suggestion crée une PROPOSITION (à confirmer avec le reçu, puis à valider) : aucune prime n'est payée ici.
 * Présentation en cartes empilées : utilisable au téléphone.
 */
export function SuggestionsRattachement({ encaissementId, onChoisie, onIdentifier }: { encaissementId: string; onChoisie: () => void; onIdentifier: () => void }) {
  const router = useRouter();
  const [resultat, setResultat] = useState<ResultatSuggestionsCpt | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choisie, setChoisie] = useState<string | null>(null);
  const [enCours, startTransition] = useTransition();

  useEffect(() => {
    let actif = true;
    suggestionsRattachementCptAction(encaissementId)
      .then((r) => {
        if (actif) setResultat(r);
      })
      .catch(() => {
        if (actif) setResultat({ status: "error", message: "Les suggestions n'ont pas pu être chargées. Réessayez." });
      });
    return () => {
      actif = false;
    };
  }, [encaissementId]);

  function choisir(echeanceId: string) {
    setErreur(null);
    setChoisie(echeanceId);
    startTransition(async () => {
      const r = await choisirSuggestionRattachementCptAction(encaissementId, echeanceId);
      if (r.status === "error") {
        setErreur(r.message);
        toast.error(r.message);
        return;
      }
      toast.success(r.message);
      onChoisie();
      router.refresh();
    });
  }

  const boutonManuel = (
    <Button type="button" variant="secondary" onClick={onIdentifier} data-suggestions-identifier>
      Identifier à la main
    </Button>
  );

  return (
    <div className="mt-3 space-y-2" data-suggestions-panneau aria-live="polite">
      {resultat === null && <p className="text-sm text-muted-foreground">Recherche des échéances correspondantes…</p>}

      {resultat?.status === "error" && (
        <p role="alert" className="text-sm text-danger" data-suggestions-erreur>
          {resultat.message}
        </p>
      )}

      {resultat?.status === "success" &&
        resultat.ecartees.map((raison) => (
          <p key={raison} className="text-sm font-semibold text-foreground" data-suggestions-ecartee>
            Échéance écartée des suggestions : {raison}
          </p>
        ))}

      {resultat?.status === "success" && resultat.total === 0 && (
        <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3" data-suggestions-aucune>
          <p className="text-sm text-muted-foreground">
            Aucune suggestion : aucune échéance en cours à proposer n&apos;a un reste dû égal à ce montant (à 1 FCFA près). Identifiez l&apos;encaissement à la main.
          </p>
          {boutonManuel}
        </div>
      )}

      {resultat?.status === "success" && resultat.total > 0 && (
        <>
          <p className="text-sm text-muted-foreground" data-suggestions-total>
            {resultat.total > resultat.suggestions.length
              ? `${resultat.total} contrats correspondent à ce montant : les ${resultat.suggestions.length} premiers sont affichés.`
              : `${resultat.total} contrat(s) correspondent à ce montant.`}{" "}
            Retenir une suggestion crée une proposition à confirmer avec le reçu.
          </p>
          <ul className="space-y-2">
            {resultat.suggestions.map((s) => (
              <li
                key={s.echeanceId}
                className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                data-suggestion-police={s.police}
              >
                <div className="min-w-0 text-sm">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                    <span className="break-all">{s.police}</span>
                    {s.memeNom && <Badge variant="success">Même nom</Badge>}
                  </div>
                  <div className="text-foreground">{s.client}</div>
                  <div className="text-xs text-muted-foreground">
                    Échéance {s.rang} du {s.datePrevue} · montant {s.montant} · <span className="font-bold tabular-nums text-foreground">reste dû {s.reste}</span>
                  </div>
                </div>
                <Button type="button" loading={enCours && choisie === s.echeanceId} disabled={enCours} onClick={() => choisir(s.echeanceId)} data-suggestion-choisir>
                  Retenir
                </Button>
              </li>
            ))}
          </ul>
          <div>{boutonManuel}</div>
        </>
      )}

      {erreur && (
        <p role="alert" className="text-sm text-danger" data-suggestions-choix-erreur>
          {erreur}
        </p>
      )}
    </div>
  );
}
