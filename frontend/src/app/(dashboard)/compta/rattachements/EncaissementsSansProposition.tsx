"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button, Input, Select } from "@/components/ui";

import { classerPasUnePrimeCptAction, identifierManuellementCptAction, signalerContratAbsentCptAction } from "./actions";
import { RechercheContrat } from "./RechercheContrat";
import { SuggestionsRattachement } from "./SuggestionsRattachement";

export interface EncaissementSansPropositionCpt {
  id: string;
  reference: string;
  dateValeur: string;
  payeur: string;
  telephone: string;
  montant: string;
  /** Reste à rattacher, au format d'affichage et en FCFA entiers (pour pré-remplir les formulaires). */
  reste: string;
  resteBrut: string;
  /** Signalement « contrat à créer » encore à traiter par la production (C-88). */
  contratSignale?: string | null;
  /** Payeur du relevé face au nom de chaque partenaire d'une créance trop-versé (C-81), par identifiant de créance. */
  controlesPayeur?: Record<string, { partenaire: string; contrepartie: string | null; avertissement: string | null }>;
}

type Mode = "suggestions" | "identifier" | "pasUnePrime" | "contratAbsent";

/** Créance trop-versé encore à récupérer (C-42), proposée au classement « pas une prime » à qui voit la rémunération. */
export interface CreanceARembourserCpt {
  id: string;
  libelle: string;
}

/**
 * Encaissements qui attendent encore un contrat (lot GC-5d) : suggestions (lot GC-5g) ou identification manuelle (commercial), classement
 * « pas une prime » avec motif écrit (RFCRH). Chaque formulaire n'apparaît que pour le profil qui peut agir ; l'action serveur revérifie le droit.
 */
export function EncaissementsSansProposition({
  rows,
  peutIdentifier,
  peutClasser,
  peutSignaler = false,
  produits = [],
  creances = [],
  aujourdhui = "",
}: {
  rows: EncaissementSansPropositionCpt[];
  peutIdentifier: boolean;
  peutClasser: boolean;
  /** Identifier sans contrat existant (C-88). */
  peutSignaler?: boolean;
  produits?: { code: string; libelle: string }[];
  creances?: CreanceARembourserCpt[];
  /** Date du jour affichée : une récupération est datée du classement (C-43), pas du virement. */
  aujourdhui?: string;
}) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState<{ id: string; mode: Mode } | null>(null);
  const [champs, setChamps] = useState({ police: "", rang: "", montant: "", justification: "", recu: "", motif: "", creance: "", produit: "", client: "", partenaire: "" });
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, startTransition] = useTransition();

  function ouvrir(row: EncaissementSansPropositionCpt, mode: Mode) {
    setErreur(null);
    setChamps({ police: "", rang: "", montant: row.resteBrut, justification: "", recu: "", motif: "", creance: "", produit: "", client: "", partenaire: "" });
    setOuvert(ouvert?.id === row.id && ouvert.mode === mode ? null : { id: row.id, mode });
  }

  function envoyer(row: EncaissementSansPropositionCpt, mode: Exclude<Mode, "suggestions">) {
    setErreur(null);
    startTransition(async () => {
      const r =
        mode === "contratAbsent"
          ? await signalerContratAbsentCptAction({ encaissementId: row.id, produitCode: champs.produit, client: champs.client, partenaire: champs.partenaire, justification: champs.justification })
          : mode === "identifier"
          ? await identifierManuellementCptAction({
              encaissementId: row.id,
              numPolice: champs.police,
              rang: champs.rang,
              montant: champs.montant,
              justification: champs.justification,
              recuReference: champs.recu,
            })
          : await classerPasUnePrimeCptAction(row.id, champs.montant, champs.motif, champs.creance || undefined);
      if (r.status === "error") {
        setErreur(r.message);
        toast.error(r.message);
        return;
      }
      toast.success(r.message);
      setOuvert(null);
      router.refresh();
    });
  }

  if (rows.length === 0) {
    return <p className="rounded-lg border border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">Tous les encaissements ont une proposition.</p>;
  }

  const maj = (cle: keyof typeof champs) => (e: React.ChangeEvent<HTMLInputElement>) => setChamps((c) => ({ ...c, [cle]: e.target.value }));
  return (
    <div className="space-y-2" data-sans-proposition>
      {rows.map((r) => (
        <div key={r.id} className="rounded-xl border border-border bg-card p-3 shadow-elevated" data-encaissement-ref={r.reference}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <div className="font-semibold text-foreground">
                {r.reference} · <span className="tabular-nums">{r.reste}</span> à rattacher
                {r.reste !== r.montant ? <span className="text-xs font-normal text-muted-foreground"> (sur {r.montant})</span> : null}
              </div>
              <div className="text-xs text-muted-foreground">
                {r.dateValeur} · {r.payeur}
              </div>
              <div className="text-xs text-muted-foreground" data-numero-payeur>
                Numéro du payeur :{" "}
                {r.telephone ? (
                  <a href={`tel:${r.telephone}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                    {r.telephone}
                  </a>
                ) : (
                  "non indiqué sur le relevé"
                )}
              </div>
              {r.contratSignale && (
                <p className="mt-1 max-w-xl text-xs font-semibold text-warning" data-contrat-signale>
                  {r.contratSignale}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {peutIdentifier && (
                <Button type="button" variant="secondary" onClick={() => ouvrir(r, "suggestions")} aria-expanded={ouvert?.id === r.id && ouvert.mode === "suggestions"} data-suggestions-ouvrir>
                  Suggestions
                </Button>
              )}
              {peutIdentifier && (
                <Button type="button" variant="secondary" onClick={() => ouvrir(r, "identifier")} data-identifier-ouvrir>
                  Identifier
                </Button>
              )}
              {peutSignaler && !r.contratSignale && (
                <Button type="button" variant="secondary" onClick={() => ouvrir(r, "contratAbsent")} data-contrat-absent-ouvrir>
                  Contrat introuvable
                </Button>
              )}
              {peutClasser && (
                <Button type="button" variant="secondary" onClick={() => ouvrir(r, "pasUnePrime")} data-pas-une-prime-ouvrir>
                  Pas une prime
                </Button>
              )}
            </div>
          </div>

          {ouvert?.id === r.id && ouvert.mode === "suggestions" && (
            <SuggestionsRattachement encaissementId={r.id} onChoisie={() => setOuvert(null)} onIdentifier={() => ouvrir(r, "identifier")} />
          )}

          {ouvert?.id === r.id && ouvert.mode === "identifier" && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2" data-identifier-formulaire>
              <div className="sm:col-span-2">
                <RechercheContrat onChoisi={(police, rang) => setChamps((c) => ({ ...c, police, rang }))} />
              </div>
              <Input name="police" label="N° de police" value={champs.police} onChange={maj("police")} disabled={enCours} />
              <Input name="rang" label="Échéance (rang, vide = la plus ancienne ouverte)" value={champs.rang} onChange={maj("rang")} disabled={enCours} />
              <Input name="montant" label="Montant à rattacher (FCFA)" inputMode="numeric" value={champs.montant} onChange={maj("montant")} disabled={enCours} />
              <Input name="recu" label="Référence du reçu (obligatoire)" value={champs.recu} onChange={maj("recu")} disabled={enCours} />
              <div className="sm:col-span-2">
                <Input name="justification" label="Justification (10 caractères au moins)" value={champs.justification} onChange={maj("justification")} disabled={enCours} maxLength={500} />
              </div>
              <div className="sm:col-span-2">
                <Button type="button" loading={enCours} disabled={enCours || champs.police.trim() === "" || champs.recu.trim() === "" || champs.justification.trim().length < 10} onClick={() => envoyer(r, "identifier")} data-identifier-envoyer>
                  Identifier et confirmer
                </Button>
              </div>
            </div>
          )}

          {ouvert?.id === r.id && ouvert.mode === "contratAbsent" && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2" data-contrat-absent-formulaire>
              <p className="text-sm text-muted-foreground sm:col-span-2">
                À utiliser seulement si le contrat n&apos;existe pas : cherchez-le d&apos;abord par « Identifier ». La production le verra au contrôle hebdomadaire ; rien n&apos;est rattaché.
              </p>
              <Select
                name="produit"
                label="Produit (si connu)"
                value={champs.produit}
                onChange={(e) => setChamps((c) => ({ ...c, produit: e.target.value }))}
                disabled={enCours}
                options={[{ value: "", label: "Je ne sais pas" }, ...produits.map((p) => ({ value: p.code, label: `${p.code} · ${p.libelle}` }))]}
              />
              <Input name="client" label="Client" value={champs.client} onChange={maj("client")} disabled={enCours} maxLength={120} />
              <Input name="partenaire" label="Partenaire (si connu)" value={champs.partenaire} onChange={maj("partenaire")} disabled={enCours} maxLength={120} />
              <Input name="justification" label="Justification (10 caractères au moins)" value={champs.justification} onChange={maj("justification")} disabled={enCours} maxLength={500} />
              <div className="sm:col-span-2">
                <Button
                  type="button"
                  loading={enCours}
                  disabled={enCours || champs.justification.trim().length < 10 || [champs.produit, champs.client, champs.partenaire].every((v) => v.trim() === "")}
                  onClick={() => envoyer(r, "contratAbsent")}
                  data-contrat-absent-envoyer
                >
                  Signaler à la production
                </Button>
              </div>
            </div>
          )}

          {ouvert?.id === r.id && ouvert.mode === "pasUnePrime" && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2" data-pas-une-prime-formulaire>
              <Input name="montant" label="Montant « pas une prime » (FCFA)" inputMode="numeric" value={champs.montant} onChange={maj("montant")} disabled={enCours} />
              <Input name="motif" label="Motif (obligatoire)" value={champs.motif} onChange={maj("motif")} disabled={enCours} maxLength={300} />
              {creances.length > 0 && (
                <div className="sm:col-span-2">
                  <Select
                    name="tropVerse"
                    label="Remboursement d'un trop-versé (facultatif)"
                    value={champs.creance}
                    onChange={(e) => setChamps((c) => ({ ...c, creance: e.target.value }))}
                    disabled={enCours}
                    options={[{ value: "", label: "Non, ce n'est pas un remboursement" }, ...creances.map((c) => ({ value: c.id, label: c.libelle }))]}
                    hint="La somme classée rembourse la créance choisie ; le motif doit alors faire 10 caractères au moins."
                  />
                  {champs.creance && r.controlesPayeur?.[champs.creance] && (
                    <div className="mt-2 space-y-1 text-sm" data-controle-payeur>
                      <p className="text-foreground">
                        Payeur du relevé : <strong data-payeur-virement>{r.controlesPayeur[champs.creance].contrepartie ?? "non indiqué"}</strong> · partenaire :{" "}
                        <strong data-partenaire-creance>{r.controlesPayeur[champs.creance].partenaire}</strong>
                      </p>
                      <p className="text-xs text-muted-foreground" data-dates-remboursement>
                        Date de valeur du virement : {r.dateValeur}. La récupération sera datée d&apos;aujourd&apos;hui ({aujourdhui}).
                      </p>
                      {r.controlesPayeur[champs.creance].avertissement && (
                        <p role="status" className="rounded-lg bg-warning-bg px-3 py-2 text-warning" data-avertissement-payeur>
                          {r.controlesPayeur[champs.creance].avertissement}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
              <div className="sm:col-span-2">
                <Button type="button" loading={enCours} disabled={enCours || champs.motif.trim().length < (champs.creance ? 10 : 5)} onClick={() => envoyer(r, "pasUnePrime")} data-pas-une-prime-envoyer>
                  Classer « pas une prime »
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}
      {erreur && (
        <p role="alert" data-sans-proposition-erreur className="text-sm text-danger">
          {erreur}
        </p>
      )}
    </div>
  );
}
