import Link from "next/link";
import { redirect } from "next/navigation";

import { Card, PageHeader } from "@/components/ui";
import { getSession } from "@/lib/auth";
import {
  CONFIRMATION_MISE_EN_SERVICE_CPT,
  LIBELLES_TABLES_CONSERVEES_CPT,
  lireMiseEnServiceCpt,
  PERMISSION_MISE_EN_SERVICE_CPT,
  prisma,
  simulerRemiseAZeroCpt,
} from "backend";

import { MiseEnServiceForm } from "./MiseEnServiceForm";

/** Remise à zéro et mise en service de Gestion Compta (GC-11 11e). Réservée à `cpt.mettre_en_service`, usage unique. */
export default async function MiseEnServiceComptaPage() {
  const session = await getSession();
  if (!session || !session.rolePermissions.includes(PERMISSION_MISE_EN_SERVICE_CPT)) redirect("/?error=acces_refuse_compta");
  const info = await lireMiseEnServiceCpt(prisma);

  if (info) {
    return (
      <div className="space-y-6">
        <PageHeader title="Mise en service" description="Opération à usage unique." />
        <Card>
          <p data-en-service className="font-bold text-foreground">
            Gestion Compta est en service depuis le {info.activeeAt.toLocaleDateString("fr-FR", { timeZone: "Africa/Abidjan" })} ({info.par}).
          </p>
          <p className="mt-2 text-sm text-foreground">
            La remise à zéro n&apos;est plus possible et les écritures ne se suppriment plus. Empreinte de la sauvegarde : <span className="break-all">{info.sauvegardeSha256}</span>
          </p>
        </Card>
      </div>
    );
  }

  const { effacees, conservees } = await simulerRemiseAZeroCpt(prisma);
  const total = effacees.reduce((s, t) => s + t.lignes, 0);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Mise en service"
        description="Efface les données saisies jusqu'ici (essais), puis met le module en service. Une seule fois, sans retour possible depuis l'application."
      />
      <p>
        <Link href="/compta/mise-en-service/verification" className="font-bold text-primary underline">
          Voir la vérification avant mise en service
        </Link>
      </p>
      <Card>
        <p data-total-effacees className="font-bold text-foreground">
          {total} ligne(s) seront effacées : contrats, échéances, relevés, encaissements, rattachements, taxe, rémunération, clôtures, journal d&apos;audit, pièces
          déposées et numérotation.
        </p>
        <ul className="mt-3 grid gap-1 text-sm text-foreground sm:grid-cols-2">
          {effacees
            .filter((t) => t.lignes > 0)
            .map((t) => (
              <li key={t.table}>
                {t.table} : {t.lignes}
              </li>
            ))}
        </ul>
        <h3 className="mt-4 font-bold text-foreground">Conservés (jamais effacés)</h3>
        <ul className="mt-1 grid gap-1 text-sm text-foreground sm:grid-cols-2">
          {conservees
            .filter((t) => t.table !== "CptMiseEnService")
            .map((t) => (
              <li key={t.table}>
                {LIBELLES_TABLES_CONSERVEES_CPT[t.table]} : {t.lignes}
              </li>
            ))}
        </ul>
        <p className="mt-3 text-sm text-foreground">
          Les référentiels saisis pour des essais (clients créés par un import, partenaires, taux…) ne sont pas effacés : corrigez-les ou désactivez-les avant la mise en
          service. Les comptes de test se désactivent dans Administration.
        </p>
      </Card>
      <Card>
        <MiseEnServiceForm phrase={CONFIRMATION_MISE_EN_SERVICE_CPT} />
      </Card>
    </div>
  );
}
