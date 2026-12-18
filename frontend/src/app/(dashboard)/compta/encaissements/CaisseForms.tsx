"use client";

// Formulaires des chèques et des espèces (Gestion Compta, lot GC-4f). Un bouton impossible reste VISIBLE, grisé, avec la raison à côté.
// Les contrôles affichés ne sont qu'un confort : chaque Server Action revérifie la permission et toutes les règles.

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button, Input, InputMontant, Select } from "@/components/ui";

import { declarerChequeImpayeAction, enregistrerRemiseAction, rapprocherRemiseAction, saisirPieceCaisseAction, type ResultatCaisseCpt } from "./caisseActions";

export interface OptionCompte {
  value: string;
  label: string;
}

function useActionCaisse() {
  const router = useRouter();
  const [enCours, startTransition] = useTransition();
  const [retour, setRetour] = useState<ResultatCaisseCpt | null>(null);
  function lancer(action: () => Promise<ResultatCaisseCpt>, apresSucces?: () => void) {
    setRetour(null);
    startTransition(async () => {
      const r = await action();
      setRetour(r);
      if (r.status === "error") {
        toast.error(r.message);
        return;
      }
      toast.success(r.message);
      apresSucces?.();
      router.refresh();
    });
  }
  return { enCours, retour, setRetour, lancer };
}

function Retour({ retour }: { retour: ResultatCaisseCpt | null }) {
  if (!retour) return null;
  return (
    <p role={retour.status === "error" ? "alert" : "status"} data-message-caisse={retour.status} className={`text-sm font-semibold ${retour.status === "error" ? "text-danger" : "text-success"}`}>
      {retour.message}
    </p>
  );
}

function Raison({ texte }: { texte: string | null }) {
  return texte ? (
    <p data-raison className="text-sm text-foreground">
      {texte}
    </p>
  ) : null;
}

export function SaisieCaisseForm({
  genre,
  caisses,
  aujourdhui,
  raisonRefus,
}: {
  genre: "CHEQUE" | "ESPECES";
  caisses: OptionCompte[];
  aujourdhui: string;
  /** Raison qui interdit la saisie (droit absent, aucun compte de caisse), `null` si elle est possible. */
  raisonRefus: string | null;
}) {
  const cheque = genre === "CHEQUE";
  const vide = { numero: "", personne: "", montant: "", referenceClient: "" };
  const [compteId, setCompteId] = useState(caisses[0]?.value ?? "");
  const [date, setDate] = useState(aujourdhui);
  const [champs, setChamps] = useState(vide);
  const [photo, setPhoto] = useState<File | null>(null);
  const [cle, setCle] = useState(0);
  const { enCours, retour, lancer } = useActionCaisse();
  const erreurs = retour?.status === "error" ? retour.erreurs : undefined;
  const bloque = raisonRefus !== null;
  const changer = (nom: keyof typeof vide) => (e: React.ChangeEvent<HTMLInputElement>) => setChamps((c) => ({ ...c, [nom]: e.target.value }));

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    lancer(
      async () => {
        let pieceId: string | null = null;
        if (photo) {
          const corps = new FormData();
          corps.append("file", photo);
          const reponse = await fetch("/api/compta/cheques/upload", { method: "POST", body: corps });
          const json = (await reponse.json().catch(() => ({}))) as { pieceJointeId?: string; error?: string };
          if (!reponse.ok || !json.pieceJointeId) return { status: "error", message: json.error ?? "Le dépôt de la photo a échoué." };
          pieceId = json.pieceJointeId;
        }
        return saisirPieceCaisseAction({ genre, compteId, date, ...champs, pieceId });
      },
      () => {
        setChamps(vide);
        setPhoto(null);
        setCle((k) => k + 1);
      },
    );
  }

  return (
    <form onSubmit={envoyer} noValidate className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-elevated" data-form-saisie={genre}>
      <h3 className="text-sm font-bold text-foreground">{cheque ? "Saisir un chèque reçu" : "Saisir un reçu d'espèces"}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Compte de caisse" name="compteCaisse" value={compteId} onChange={(e) => setCompteId(e.target.value)} options={caisses} disabled={bloque || enCours} />
        <Input label={cheque ? "Date de réception" : "Date du reçu"} name="date" type="date" required max={aujourdhui} value={date} onChange={(e) => setDate(e.target.value)} error={erreurs?.date} disabled={bloque || enCours} />
        <Input label={cheque ? "Numéro du chèque" : "Numéro du reçu"} name="numero" required value={champs.numero} onChange={changer("numero")} error={erreurs?.numero} disabled={bloque || enCours} />
        <Input label={cheque ? "Tireur" : "Payeur"} name="personne" required value={champs.personne} onChange={changer("personne")} error={erreurs?.personne} disabled={bloque || enCours} />
        <InputMontant
          key={cle}
          label="Montant (FCFA)"
          name="montant"
          required
          value={champs.montant}
          onValueChange={(t) => setChamps((c) => ({ ...c, montant: t }))}
          error={erreurs?.montant}
          disabled={bloque || enCours}
        />
        <Input label="Référence donnée par le payeur" name="referenceClient" hint="Numéro de police, s'il est connu." value={champs.referenceClient} onChange={changer("referenceClient")} error={erreurs?.referenceClient} disabled={bloque || enCours} />
        {cheque && (
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-semibold text-foreground">Photo du chèque (facultative)</span>
            <input key={cle} type="file" name="photo" accept="image/jpeg,image/png,application/pdf" disabled={bloque || enCours} onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className="block w-full text-sm text-foreground" />
          </label>
        )}
      </div>
      <Raison texte={raisonRefus} />
      <Retour retour={retour} />
      <Button type="submit" loading={enCours} disabled={bloque || enCours}>
        {cheque ? "Enregistrer le chèque" : "Enregistrer le reçu"}
      </Button>
    </form>
  );
}

export interface PieceARemettreVue {
  encaissementId: string;
  genre: "CHEQUE" | "ESPECES";
  compteId: string;
  libelle: string;
  /** Montant affiché et son nombre (FCFA) pour le total en direct. */
  montant: string;
  valeur: number;
}

export function RemiseForm({
  caisses,
  banques,
  pieces,
  aujourdhui,
  raisonRefus,
}: {
  caisses: OptionCompte[];
  banques: OptionCompte[];
  pieces: PieceARemettreVue[];
  aujourdhui: string;
  raisonRefus: string | null;
}) {
  const [type, setType] = useState<"CHEQUES" | "ESPECES">("CHEQUES");
  const [compteCaisseId, setCaisse] = useState(caisses[0]?.value ?? "");
  const [compteBanqueId, setBanque] = useState("");
  const [date, setDate] = useState(aujourdhui);
  const [numeroBordereau, setNumero] = useState("");
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const { enCours, retour, lancer } = useActionCaisse();
  const genre = type === "CHEQUES" ? "CHEQUE" : "ESPECES";
  const proposees = pieces.filter((p) => p.genre === genre && p.compteId === compteCaisseId);
  const choisies = proposees.filter((p) => selection.has(p.encaissementId));
  const total = choisies.reduce((s, p) => s + p.valeur, 0);
  const raison =
    raisonRefus ??
    (proposees.length === 0
      ? type === "CHEQUES"
        ? "Aucun chèque reçu à remettre sur ce compte de caisse."
        : "Aucun reçu d'espèces à déposer sur ce compte de caisse."
      : choisies.length === 0
        ? type === "CHEQUES"
          ? "Cochez au moins un chèque."
          : "Cochez au moins un reçu d'espèces."
        : !compteBanqueId
          ? "Choisissez le compte de banque qui reçoit la remise."
          : null);

  function basculer(id: string) {
    setSelection((precedente) => {
      const suivante = new Set(precedente);
      if (suivante.has(id)) suivante.delete(id);
      else suivante.add(id);
      return suivante;
    });
  }

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    lancer(
      () => enregistrerRemiseAction({ type, compteCaisseId, compteBanqueId, date, numeroBordereau, encaissementIds: choisies.map((p) => p.encaissementId) }),
      () => {
        setSelection(new Set());
        setNumero("");
      },
    );
  }

  return (
    <form onSubmit={envoyer} noValidate className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-elevated" data-form-remise>
      <h3 className="text-sm font-bold text-foreground">Bordereau de remise en banque</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Select
          label="Nature"
          name="typeRemise"
          value={type}
          onChange={(e) => {
            setType(e.target.value as "CHEQUES" | "ESPECES");
            setSelection(new Set());
          }}
          options={[
            { value: "CHEQUES", label: "Remise de chèques" },
            { value: "ESPECES", label: "Dépôt d'espèces" },
          ]}
          disabled={enCours}
        />
        <Select
          label="Caisse de départ"
          name="remiseCaisse"
          value={compteCaisseId}
          onChange={(e) => {
            setCaisse(e.target.value);
            setSelection(new Set());
          }}
          options={caisses}
          disabled={enCours}
        />
        <Select label="Banque qui reçoit" name="remiseBanque" value={compteBanqueId} onChange={(e) => setBanque(e.target.value)} placeholder="Choisir…" options={banques} disabled={enCours} />
        <Input label="Date de la remise" name="dateRemise" type="date" max={aujourdhui} value={date} onChange={(e) => setDate(e.target.value)} disabled={enCours} />
        <Input label="Numéro du bordereau" name="numeroBordereau" value={numeroBordereau} onChange={(e) => setNumero(e.target.value)} disabled={enCours} />
      </div>
      {proposees.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {proposees.map((p) => (
            <li key={p.encaissementId}>
              <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-sm">
                <input type="checkbox" checked={selection.has(p.encaissementId)} onChange={() => basculer(p.encaissementId)} disabled={enCours} data-piece-remise={p.libelle} className="mt-1" />
                <span className="min-w-0 flex-1 break-words text-foreground">{p.libelle}</span>
                <span className="whitespace-nowrap font-semibold tabular-nums">{p.montant}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm font-bold text-foreground" data-total-remise>
        {choisies.length} pièce(s) · total {total.toLocaleString("fr-FR")} FCFA
      </p>
      <Raison texte={raison} />
      <Retour retour={retour} />
      <Button type="submit" loading={enCours} disabled={raison !== null || enCours}>
        Enregistrer le bordereau
      </Button>
    </form>
  );
}

export function ImpayeCheque({ chequeId, numero, raisonRefus, aujourdhui }: { chequeId: string; numero: string; raisonRefus: string | null; aujourdhui: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [date, setDate] = useState(aujourdhui);
  const [motif, setMotif] = useState("");
  const { enCours, retour, lancer } = useActionCaisse();
  const longueur = motif.replace(/\s+/g, " ").trim().length;

  return (
    <div className="space-y-2" data-impaye={numero}>
      {(!ouvert || raisonRefus !== null) && (
        <Button type="button" variant="danger" disabled={raisonRefus !== null} onClick={() => setOuvert(true)} data-impaye-ouvrir>
          Chèque impayé
        </Button>
      )}
      <Raison texte={raisonRefus} />
      {ouvert && raisonRefus === null && (
        <div className="w-64 space-y-2">
          <Input label="Date de l'impayé" name="dateImpaye" type="date" max={aujourdhui} value={date} onChange={(e) => setDate(e.target.value)} disabled={enCours} />
          <Input label="Motif de l'impayé" name="motifImpaye" hint="10 caractères au moins." maxLength={300} value={motif} onChange={(e) => setMotif(e.target.value)} disabled={enCours} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="danger" loading={enCours} disabled={enCours || longueur < 10} onClick={() => lancer(() => declarerChequeImpayeAction(chequeId, date, motif))} data-impaye-confirmer>
              Confirmer l&apos;impayé
            </Button>
            <Button type="button" variant="secondary" disabled={enCours} onClick={() => setOuvert(false)}>
              Fermer
            </Button>
          </div>
        </div>
      )}
      <Retour retour={retour} />
    </div>
  );
}

export function RapprocherLigne({ remiseId, encaissementId, raisonRefus }: { remiseId: string; encaissementId: string; raisonRefus: string | null }) {
  const { enCours, retour, lancer } = useActionCaisse();
  return (
    <div className="max-w-sm space-y-1">
      <Button type="button" variant="secondary" loading={enCours} disabled={raisonRefus !== null || enCours} onClick={() => lancer(() => rapprocherRemiseAction(remiseId, encaissementId))} data-rapprocher>
        C&apos;est la ligne de cette remise
      </Button>
      <Raison texte={raisonRefus} />
      <Retour retour={retour} />
    </div>
  );
}
