"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { BrandBackdrop } from "@/components/ui";

import type { ModuleCongeNav } from "./nav";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

interface AppShellProps {
  user: { fullName: string; email: string; photoUrl?: string | null };
  role: string;
  /** Affiche la section « Administration » dans la sidebar (rôle Admin). */
  canAdmin?: boolean;
  /** Affiche "Demandes" (treso.creer_demande OU treso.declarer_retour). */
  canAccesDemandes?: boolean;
  /** Affiche « Accueil » (ex-« Mon tableau de bord ») (treso.creer_demande seule). */
  canAccesMonTableauDeBord?: boolean;
  /** Affiche "Demandes à traiter (Finance)" (categoriser_demande OU valider_demande). */
  canAccesFinanceDemandes?: boolean;
  /** Affiche "Toutes les demandes" (valider_demande OU effectuer_reglement OU receptionner_retour). */
  canVoirToutesLesDemandes?: boolean;
  canRetourExterne?: boolean;
  canVoirBudgets?: boolean;
  /** Affiche "Retours en attente" (treso.receptionner_retour). */
  canReceptionnerRetour?: boolean;
  /** Affiche « Accueil Finance » (ex-« Tableau de bord Finance ») (treso.voir_dashboard_finance). */
  canVoirDashboardFinance?: boolean;
  /** Affiche "Reporting" (treso.voir_reporting). */
  canVoirReporting?: boolean;
  /** Affiche "Nouvelle dépense directe" (treso.saisir_depense_directe, Phase F). */
  canSaisirDepenseDirecte?: boolean;
  /** Affiche "Validations complètes en attente" (treso.approuver_validation_complete, DG). */
  canApprouverValidationComplete?: boolean;
  /** Affiche "Solde d'ouverture de caisse" (isAdmin() OU treso.effectuer_reglement). */
  canGererSoldeOuverture?: boolean;
  /** isAdmin() OU treso.gerer_categories : ajoute "Catégories" (Finance). */
  canGererCategories?: boolean;
  /** Affiche la branche "Pointage de Présence" et "Mon espace" (au moins une permission pointage.*). */
  hasPointageAccess?: boolean;
  /** Ajoute le groupe "RH" du Pointage (permissions RH uniquement). */
  canAccessPointageRH?: boolean;
  /** Voir `NavFlags.canAccessOutilsCongesRH`. */
  canAccessOutilsCongesRH?: boolean;
  /** Affiche "Déléguer des accès" (au moins une permission treso.x ou pointage.x via son propre rôle). */
  canDelegerAcces?: boolean;
  canReinitialiser?: boolean;
  canReinitialiserPointage?: boolean;
  /** `pointage.pointer` : ajoute "Pointer" au groupe "Mon espace". */
  canPointer?: boolean;
  /** `pointage.consulter_historique` : ajoute "Mon historique" au groupe "Mon espace". */
  canConsulterHistorique?: boolean;
  /** `feedback.moderer` : ajoute "Modération Feedbacks" (RH & DG). */
  canModererFeedback?: boolean;
  /** Voir `NavFlags.canConsulterCompta`. */
  canConsulterCompta?: boolean;
  /** Voir `NavFlags.comptaRubriques`. */
  comptaRubriques?: string[];
  demandesServiceAValider?: number | null;
  demandesDGADecider?: number | null;
  justificationsADecider?: number | null;
  /** Voir `NavFlags.canVoirMonEquipe`. */
  canVoirMonEquipe?: boolean;
  /** Voir `NavFlags.congesNav`. */
  congesNav?: ModuleCongeNav | null;
  /** `Role.peutRecevoirFeedback` : affiche "Mes critiques reçues". */
  canRecevoirFeedback?: boolean;
  unreadNotificationsCount?: number;
  topbarAlert?: import("@/lib/topbarAlerts").TopbarAlertData | null;
  children: ReactNode;
}

const STORAGE_KEY = "sim-sidebar-collapsed";

/**
 * Coquille des écrans authentifiés : sidebar + topbar + zone de contenu.
 * Détient l'état « réduit » de la sidebar (persisté en localStorage) afin
 * que la largeur du contenu s'ajuste. Le layout serveur ne fait que lui
 * transmettre l'utilisateur et son rôle.
 */
export function AppShell({
  user,
  role,
  canAdmin = false,
  canAccesDemandes = false,
  canAccesMonTableauDeBord = false,
  canAccesFinanceDemandes = false,
  canVoirToutesLesDemandes = false,
  canRetourExterne = false,
  canVoirBudgets = false,
  canReceptionnerRetour = false,
  canVoirDashboardFinance = false,
  canVoirReporting = false,
  canSaisirDepenseDirecte = false,
  canApprouverValidationComplete = false,
  canGererSoldeOuverture = false,
  canGererCategories = false,
  hasPointageAccess = false,
  canAccessPointageRH = false,
  canAccessOutilsCongesRH = false,
  canDelegerAcces = false,
  canReinitialiser = false,
  canReinitialiserPointage = false,
  canPointer = false,
  canConsulterHistorique = false,
  canModererFeedback = false,
  canConsulterCompta = false,
  comptaRubriques = [],
  demandesServiceAValider = null,
  demandesDGADecider = null,
  justificationsADecider = null,
  canVoirMonEquipe = false,
  congesNav = null,
  canRecevoirFeedback = false,
  unreadNotificationsCount = 0,
  topbarAlert = null,
  children,
}: AppShellProps) {
  // Rendu initial (serveur + première passe client) toujours « déployé »
  // pour éviter tout écart d'hydratation ; on relit la préférence persistée
  // juste après le montage, côté client uniquement.
  const [collapsed, setCollapsed] = useState(false);
  // Tiroir mobile (< lg) : caché par défaut, ouvert via le bouton menu de la
  // Topbar. N'a aucun effet au-dessus de lg (la sidebar y est toujours en
  // flux normal, cf. Sidebar.tsx).
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) === "1";
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique d'une préférence UI au montage (pattern deux passes, sûr pour l'hydratation)
      if (stored) setCollapsed(true);
    } catch {
      /* localStorage indisponible : on garde l'état déployé par défaut. */
    }
  }, []);

  function toggleCollapse() {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  return (
    <div className="relative z-0 flex min-h-screen border-[3px] border-primary bg-app-bg">
      {/* Fond de marque étendu à toute l'application (voir CLAUDE.md "Fond
          de marque étendu à toute l'application" — décision explicite de
          l'utilisateur, revient sur la restriction initiale à /login).
          Précautions de lisibilité (écrans denses consultés en continu) :
          - `fixed` (pas `absolute`) : épinglé au VIEWPORT, jamais à la
            hauteur du contenu — ne réapparaît jamais en bas de page après
            défilement d'un long tableau, contrairement à un positionnement
            centré sur la hauteur totale du document.
          - `-z-10` : reste strictement DERRIÈRE tout contenu normal
            (Sidebar/Topbar/cartes, tous avec leur propre fond opaque) —
            jamais au-dessus, jamais de gêne au défilement/à la lecture.
            **Nécessite `relative z-0` sur CE conteneur** (piège CSS
            vérifié explicitement en debug) : sans stacking context propre
            créé ici, un enfant `fixed` à z-index négatif « s'échappe » au
            stacking context RACINE du document, où il se retrouve peint
            EN DESSOUS du fond `bg-app-bg` de ce même conteneur (traité
            comme un contenu normal du document, qui peint toujours
            au-dessus d'un enfant à z-index négatif de la racine) — le
            filigrane devenait alors invisible à 100%, à N'IMPORTE QUELLE
            opacité, jusqu'à ce test. `z-0` (valeur explicite, pas `auto`)
            crée le stacking context qui contient le filigrane et le fait
            peindre au-dessus du fond de CE conteneur précis, comme prévu.
          - `watermarkPosition="corner-br"` (pas le "bleed-left" de /login) :
            vérifié explicitement par capture d'écran que le positionnement
            en pourcentage de /login, pensé pour une carte étroite, plaçait
            l'icône ENTIÈREMENT hors champ sur un viewport pleine largeur —
            corrigé en un variant dédié coin bas-droit, seul coin du
            viewport que ni la Sidebar (hauteur pleine) ni la Topbar
            (largeur pleine du contenu) n'occupent déjà.
          - Opacité fortement abaissée par rapport à /login (9% -> 3,5%) :
            testé visuellement sur le reporting (l'écran le plus dense du
            portail), ajusté jusqu'à devenir à peine perceptible.
          - Filet dégradé du bas désactivé : resterait sinon collé en
            permanence au bas du VIEWPORT plutôt qu'au bas du contenu. */}
      <BrandBackdrop
        className="fixed inset-0 -z-10"
        watermarkOpacityClassName="opacity-[0.05]"
        watermarkPosition="corner-br"
        showBottomAccent={false}
      />
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
        canAdmin={canAdmin}
        canAccesDemandes={canAccesDemandes}
        canAccesMonTableauDeBord={canAccesMonTableauDeBord}
        canAccesFinanceDemandes={canAccesFinanceDemandes}
        canVoirToutesLesDemandes={canVoirToutesLesDemandes}
        canRetourExterne={canRetourExterne}
        canVoirBudgets={canVoirBudgets}
        canReceptionnerRetour={canReceptionnerRetour}
        canVoirDashboardFinance={canVoirDashboardFinance}
        canVoirReporting={canVoirReporting}
        canSaisirDepenseDirecte={canSaisirDepenseDirecte}
        canApprouverValidationComplete={canApprouverValidationComplete}
        canGererSoldeOuverture={canGererSoldeOuverture}
        canGererCategories={canGererCategories}
        hasPointageAccess={hasPointageAccess}
        canAccessPointageRH={canAccessPointageRH}
        canAccessOutilsCongesRH={canAccessOutilsCongesRH}
        canDelegerAcces={canDelegerAcces}
        canReinitialiser={canReinitialiser}
        canReinitialiserPointage={canReinitialiserPointage}
        canPointer={canPointer}
        canConsulterHistorique={canConsulterHistorique}
        canModererFeedback={canModererFeedback}
        canConsulterCompta={canConsulterCompta}
        comptaRubriques={comptaRubriques}
        demandesServiceAValider={demandesServiceAValider}
        demandesDGADecider={demandesDGADecider}
        justificationsADecider={justificationsADecider}
        canVoirMonEquipe={canVoirMonEquipe}
        congesNav={congesNav}
        canRecevoirFeedback={canRecevoirFeedback}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar 
          user={user} 
          role={role} 
          canAccessPointageRH={canAccessPointageRH}
          unreadNotificationsCount={unreadNotificationsCount}
          alert={topbarAlert}
          onOpenMobileMenu={() => setMobileOpen(true)} 
        />
        <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
