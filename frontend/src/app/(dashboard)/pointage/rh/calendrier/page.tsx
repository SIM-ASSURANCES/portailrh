import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getJoursFeries } from "./actions";
import { CalendrierClient } from "./CalendrierClient"; // Force TS refresh
import { PageHeader } from "@/components/ui";
import { getSession, hasPermission } from "@/lib/auth";
import { POINTAGE_PERM } from "backend/client";
import { aAccesEcransRHPointage } from "@/lib/pointage/accesRH";

export const metadata = {
  title: "Jours Fériés | SIM-Portail",
};

export default async function CalendrierPage() {
  const session = await getSession();
  if (!session || !aAccesEcransRHPointage(session)) {
    redirect("/pointage/pointer?error=acces_refuse_pointage_rh");
  }
  const joursFeries = await getJoursFeries();
  const peutGerer = hasPermission(session, POINTAGE_PERM.gererJoursFeries);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6 sm:py-8 font-sans">
      <PageHeader
        title="Jours Fériés"
        description="Gestion des jours fériés pour le calcul correct des absences et présences."
        backHref="/pointage/rh"
        backLabel="Retour à la Boîte à Outils"
      />

      {!peutGerer && (
        <p className="rounded-md border border-border bg-muted px-4 py-3 text-sm text-foreground" data-jours-feries-lecture-seule>
          Consultation en lecture seule : votre rôle ne permet pas de modifier le calendrier des jours fériés.
        </p>
      )}

      <Suspense fallback={<div className="h-64 bg-slate-50 rounded-lg animate-pulse" />}>
        <CalendrierClient initialJoursFeries={joursFeries} peutGerer={peutGerer} />
      </Suspense>
    </div>
  );
}
