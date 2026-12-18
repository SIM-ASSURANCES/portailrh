import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge, Card, PageHeader } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { chargerVerificationServiceCpt, evaluerMiseEnServiceCpt, lireMiseEnServiceCpt, PERMISSION_MISE_EN_SERVICE_CPT, prisma } from "backend";

/** Vérification avant mise en service (GC-11 11c) : LECTURE SEULE, réservée à `cpt.mettre_en_service`. Elle constate, sans bloquer. */
export default async function VerificationServiceComptaPage() {
  const session = await getSession();
  if (!session || !session.rolePermissions.includes(PERMISSION_MISE_EN_SERVICE_CPT)) redirect("/?error=acces_refuse_compta");
  const maintenant = new Date();
  const aujourdHui = `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, "0")}-${String(maintenant.getDate()).padStart(2, "0")}`;
  const [donnees, info] = await Promise.all([chargerVerificationServiceCpt(prisma, aujourdHui), lireMiseEnServiceCpt(prisma)]);
  const points = evaluerMiseEnServiceCpt(donnees);
  const aCompleter = points.filter((p) => p.etat === "A_COMPLETER").length;

  return (
    <div className="space-y-6">
      <PageHeader title="Vérification avant mise en service" description="Constat seulement : cette page ne modifie rien et ne bloque rien." />
      <p data-resume className="font-bold text-foreground">
        {aCompleter === 0 ? "Tous les points sont prêts." : `${aCompleter} point(s) à compléter sur ${points.length}.`}{" "}
        {info ? `Module en service depuis le ${info.activeeAt.toLocaleDateString("fr-FR", { timeZone: "Africa/Abidjan" })}.` : "Module pas encore mis en service."}
      </p>
      <div className="space-y-3">
        {points.map((p) => (
          <Card key={p.code}>
            <div data-point={p.code} data-etat={p.etat} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-foreground">{p.titre}</h3>
                <Badge variant={p.etat === "PRET" ? "success" : "warning"}>{p.etat === "PRET" ? "Prêt" : "À compléter"}</Badge>
              </div>
              <p className="text-sm text-foreground">{p.constat}</p>
              {p.details.length > 0 && (
                <ul className="list-disc space-y-1 break-words pl-5 text-sm text-foreground">
                  {p.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        ))}
      </div>
      <p>
        <Link href="/compta/mise-en-service" className="font-bold text-primary underline">
          Remise à zéro et mise en service
        </Link>
      </p>
    </div>
  );
}
