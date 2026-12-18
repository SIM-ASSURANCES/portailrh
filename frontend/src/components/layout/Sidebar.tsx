"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Icon } from "@/components/icons";
import { BRAND_ICON_PATHS, BRAND_ICON_VIEWBOX } from "@/components/ui/brandIcon";
import {
  ADMIN_GROUP,
  DASHBOARD_ITEM,
  DELEGATIONS_ITEM,
  REINITIALISATION_ITEM,
  REINITIALISATION_POINTAGE_ITEM,
  getNavBranches,
  type ModuleCongeNav,
  type NavBranch,
  type NavItem,
} from "./nav";
import { signOutAction } from "./actions";

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  /** Rôle Admin : ajoute la section « Administration » au bas de la navigation. */
  canAdmin?: boolean;
  /** treso.creer_demande OU treso.declarer_retour : ajoute "Demandes". */
  canAccesDemandes?: boolean;
  /** treso.creer_demande seule : ajoute « Accueil » (ex-« Mon tableau de bord »). */
  canAccesMonTableauDeBord?: boolean;
  /** categoriser_demande OU valider_demande : ajoute "Demandes à traiter (Finance)". */
  canAccesFinanceDemandes?: boolean;
  /** valider_demande OU effectuer_reglement OU receptionner_retour : ajoute "Toutes les demandes". */
  canVoirToutesLesDemandes?: boolean;
  canRetourExterne?: boolean;
  canVoirBudgets?: boolean;
  /** treso.receptionner_retour : ajoute "Retours en attente". */
  canReceptionnerRetour?: boolean;
  /** treso.voir_dashboard_finance : ajoute « Accueil Finance » (ex-« Tableau de bord Finance »). */
  canVoirDashboardFinance?: boolean;
  /** treso.voir_reporting : ajoute "Reporting". */
  canVoirReporting?: boolean;
  /** treso.saisir_depense_directe (Phase F) : ajoute "Nouvelle dépense directe". */
  canSaisirDepenseDirecte?: boolean;
  /** treso.approuver_validation_complete (DG) : ajoute "Validations complètes en attente". */
  canApprouverValidationComplete?: boolean;
  /** isAdmin() OU treso.effectuer_reglement : ajoute "Solde d'ouverture de caisse". */
  canGererSoldeOuverture?: boolean;
  /** isAdmin() OU treso.gerer_categories : ajoute "Catégories" (Finance). */
  canGererCategories?: boolean;
  /** Au moins une permission pointage.* : affiche la branche "Pointage de Présence" et "Mon espace". */
  hasPointageAccess?: boolean;
  /** Ajoute le groupe "RH" du Pointage (permissions RH uniquement). */
  canAccessPointageRH?: boolean;
  /** Voir `NavFlags.canAccessOutilsCongesRH`. */
  canAccessOutilsCongesRH?: boolean;
  /** Affiche "Déléguer des accès" (au moins une permission treso.x ou pointage.x via son propre rôle). */
  canDelegerAcces?: boolean;
  /** `systeme.reinitialiser` (DG) ET réinitialisation pas encore effectuée. */
  canReinitialiser?: boolean;
  /** `pointage.reinitialiser` et Pointage pas encore en service. */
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
  /** Voir `NavFlags.demandesServiceAValider`. */
  demandesServiceAValider?: number | null;
  /** Voir `NavFlags.demandesDGADecider`. */
  demandesDGADecider?: number | null;
  /** Voir `NavFlags.justificationsADecider`. */
  justificationsADecider?: number | null;
  /** Voir `NavFlags.canVoirMonEquipe`. */
  canVoirMonEquipe?: boolean;
  /** Voir `NavFlags.congesNav`. */
  congesNav?: ModuleCongeNav | null;
  /** `Role.peutRecevoirFeedback` : affiche "Mes critiques reçues". */
  canRecevoirFeedback?: boolean;
  /** Tiroir mobile (< lg) : ouvert/fermé. Sans effet à partir de lg. */
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function isActive(pathname: string, item: NavItem) {
  return item.href === "/" || item.exact
    ? pathname === item.href
    : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function branchContains(branch: NavBranch, pathname: string) {
  if (branch.key === "feedback" && (pathname === "/feedback" || pathname.startsWith("/feedback/"))) {
    return true;
  }
  // Des écrans du Pointage n'ont pas d'entrée propre (outils de la « Boîte à Outils ») : la branche reste dépliée.
  if (branch.key === "pointage" && pathname.startsWith("/pointage/")) {
    return true;
  }
  return branch.groups.some((group) => group.items.some((item) => isActive(pathname, item)));
}

/**
 * Sidebar de la coquille applicative.
 *
 * - En-tête logo (bandeau bleu déployé / marque seule en réduit).
 * - « Tableau de bord » épinglé, puis les deux branches fonctionnelles en
 *   accordéon (une seule ouverte à la fois ; celle de la route courante
 *   est ouverte au chargement).
 * - Pied : bascule « Réduire » et « Déconnexion ».
 * - En mode réduit : colonne d'icônes, branches séparées par un filet,
 *   libellés portés par l'attribut `title`.
 * - En dessous de `lg` : tiroir hors-écran (position fixe, glissé depuis la
 *   gauche), ouvert via le bouton menu de la Topbar, avec un fond
 *   d'estompage cliquable pour le refermer, et qui se referme automatiquement
 *   au clic sur un lien. Toujours en flux normal à partir de `lg`, inchangé.
 */
export function Sidebar({
  collapsed,
  onToggleCollapse,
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
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const pathname = usePathname();
  const navBranches = getNavBranches({
    canAccesDemandes,
    canAccesMonTableauDeBord,
    canAccesFinanceDemandes,
    canVoirToutesLesDemandes,
    canRetourExterne,
    canVoirBudgets,
    canReceptionnerRetour,
    canVoirDashboardFinance,
    canVoirReporting,
    canSaisirDepenseDirecte,
    canApprouverValidationComplete,
    canGererSoldeOuverture,
    canGererCategories,
    hasPointageAccess,
    canAccessPointageRH,
    canAccessOutilsCongesRH,
    canPointer,
    canConsulterHistorique,
    canRecevoirFeedback,
    canModererFeedback,
    canConsulterCompta,
    comptaRubriques,
    demandesServiceAValider,
    demandesDGADecider,
    justificationsADecider,
    canVoirMonEquipe,
    congesNav,
  });
  const [openBranch, setOpenBranch] = useState<string | null>(
    () => navBranches.find((branch) => branchContains(branch, pathname))?.key ?? navBranches[0]?.key ?? null
  );

  return (
    <>
      {mobileOpen ? (
        <div
          onClick={onCloseMobile}
          aria-hidden="true"
          className="animate-fade-in fixed inset-0 z-20 bg-slate-900/40 lg:hidden"
        />
      ) : null}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-transform duration-300 ease-drawer motion-reduce:transition-none lg:sticky lg:top-0 lg:translate-x-0 lg:transition-[width] lg:duration-200 lg:ease-out-strong ${
          collapsed ? "w-[72px]" : "w-64"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        {/* En-tête logo */}
        <div
          className={`flex h-16 shrink-0 items-center ${
            collapsed ? "justify-center bg-sidebar" : "justify-between bg-primary px-5"
          }`}
        >
          {collapsed ? (
            <LogoMark className="size-8 text-primary" />
          ) : (
            <Image src="/logo-sim-blanc.svg" alt="SIM Assurances" width={188} height={28} priority />
          )}
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fermer le menu"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-primary-foreground/80 transition-[background-color,transform] duration-150 ease-out-strong motion-safe:active:scale-90 hover:bg-white/10 lg:hidden"
          >
            <Icon name="x" className="size-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-3 py-4">
          <ItemLink
            item={DASHBOARD_ITEM}
            active={isActive(pathname, DASHBOARD_ITEM)}
            collapsed={collapsed}
            onNavigate={onCloseMobile}
          />

          {navBranches.map((branch) => {
            const open = openBranch === branch.key;
            const hasActive = branchContains(branch, pathname);

            if (collapsed) {
              return (
                <div key={branch.key} className="mt-2 border-t border-sidebar-border pt-2">
                  <ul className="space-y-1">
                    {branch.groups.flatMap((group) =>
                      group.items.map((item) => (
                        <li key={item.href}>
                          <ItemLink
                            item={item}
                            active={isActive(pathname, item)}
                            collapsed
                            onNavigate={onCloseMobile}
                          />
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              );
            }

            return (
              <div key={branch.key} className="pt-2">
                <button
                  type="button"
                  onClick={() => setOpenBranch(open ? null : branch.key)}
                  aria-expanded={open}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                    hasActive ? "text-primary" : "text-foreground"
                  } hover:bg-muted`}
                >
                  <Icon name={branch.icon} className="size-[18px] shrink-0" />
                  <span className="flex-1 truncate text-left" title={branch.label}>
                    {branch.label}
                  </span>
                  <Icon
                    name="chevron-down"
                    className={`size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out-strong motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
                  />
                </button>

                {open ? (
                  <div className="animate-fade-in mt-1 space-y-2 pb-1">
                    {branch.groups.map((group, index) => (
                      <div key={group.title ?? `g-${index}`}>
                        {group.title ? (
                          <p className="px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-section">
                            {group.title}
                          </p>
                        ) : null}
                        <ul className="space-y-1">
                          {group.items.map((item) => (
                            <li key={item.href}>
                              <ItemLink
                                item={item}
                                active={isActive(pathname, item)}
                                collapsed={false}
                                nested
                                onNavigate={onCloseMobile}
                              />
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}


          {canDelegerAcces ? (
            <div className="mt-2 border-t border-sidebar-border pt-2">
              <ItemLink
                item={DELEGATIONS_ITEM}
                active={isActive(pathname, DELEGATIONS_ITEM)}
                collapsed={collapsed}
                onNavigate={onCloseMobile}
              />
            </div>
          ) : null}

          {canReinitialiser ? (
            <div className="mt-2 border-t border-sidebar-border pt-2">
              <ItemLink
                item={REINITIALISATION_ITEM}
                active={isActive(pathname, REINITIALISATION_ITEM)}
                collapsed={collapsed}
                onNavigate={onCloseMobile}
              />
            </div>
          ) : null}

          {canReinitialiserPointage ? (
            <div className="mt-2 border-t border-sidebar-border pt-2">
              <ItemLink
                item={REINITIALISATION_POINTAGE_ITEM}
                active={isActive(pathname, REINITIALISATION_POINTAGE_ITEM)}
                collapsed={collapsed}
                onNavigate={onCloseMobile}
              />
            </div>
          ) : null}

          {canAdmin ? (
            <div className="mt-2 border-t border-sidebar-border pt-2">
              {!collapsed ? (
                <p className="px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-section">
                  {ADMIN_GROUP.title}
                </p>
              ) : null}
              <ul className="space-y-1">
                {ADMIN_GROUP.items.map((item) => (
                  <li key={item.href}>
                    <ItemLink
                      item={item}
                      active={isActive(pathname, item)}
                      collapsed={collapsed}
                      onNavigate={onCloseMobile}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </nav>

        {/* Pied : bascule + déconnexion */}
        <div className="shrink-0 space-y-1 border-t border-sidebar-border px-3 py-3">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? "Déployer le menu" : "Réduire le menu"}
            aria-label={collapsed ? "Déployer le menu" : "Réduire le menu"}
            className={`hidden w-full items-center rounded-lg text-sm font-medium text-muted-foreground transition-[background-color,transform] duration-150 ease-out-strong motion-safe:active:scale-[0.97] hover:bg-muted lg:flex ${
              collapsed ? "justify-center p-2.5" : "gap-3 px-3 py-2"
            }`}
          >
            <Icon
              name="chevrons-left"
              className={`size-[18px] shrink-0 transition-transform duration-200 ease-out-strong motion-reduce:transition-none ${collapsed ? "rotate-180" : ""}`}
            />
            {!collapsed ? <span>Réduire</span> : null}
          </button>

          <form action={signOutAction}>
            <button
              type="submit"
              title={collapsed ? "Déconnexion" : undefined}
              className={`flex w-full items-center rounded-lg text-sm font-medium text-danger transition-[background-color,transform] duration-150 ease-out-strong motion-safe:active:scale-[0.97] hover:bg-danger-bg ${
                collapsed ? "justify-center p-2.5" : "gap-3 px-3 py-2"
              }`}
            >
              <Icon name="log-out" className="size-[18px] shrink-0" />
              {!collapsed ? <span>Déconnexion</span> : null}
            </button>
          </form>
        </div>
      </aside>
    </>
  );
}

function ItemLink({
  item,
  active,
  collapsed,
  nested = false,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  nested?: boolean;
  onNavigate?: () => void;
}) {
  if (item.comingSoon) {
    const title = collapsed ? `${item.label} — Bientôt disponible` : "Bientôt disponible";
    return (
      <div
        title={title}
        aria-disabled="true"
        className={`flex cursor-not-allowed items-center rounded-lg text-sm font-medium text-muted-foreground/60 ${
          collapsed ? "justify-center p-2.5" : `gap-3 py-2 ${nested ? "pl-8 pr-3" : "px-3"}`
        }`}
      >
        <Icon name={item.icon} className="size-[18px] shrink-0" />
        {!collapsed ? (
          <>
            <span className="truncate">{item.label}</span>
            <span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Bientôt
            </span>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <Link
      href={item.href}
      title={item.label}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={`flex items-center rounded-lg text-sm font-medium transition-[background-color,color,transform] duration-150 ease-out-strong motion-safe:active:scale-[0.98] ${
        collapsed ? "justify-center p-2.5" : `gap-3 py-2 ${nested ? "pl-8 pr-3" : "px-3"}`
      } ${active ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"}`}
    >
      <Icon name={item.icon} className="size-[18px] shrink-0" />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
      {!collapsed && item.compteur ? (
        <span
          aria-label={`${item.compteur} à traiter`}
          className={`ml-auto rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
            active ? "bg-primary-foreground text-primary" : "bg-warning-bg text-warning"
          }`}
        >
          {item.compteur}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * Icône seule du logo (triangle stylisé "SA"), pour la sidebar réduite.
 * Reprend exactement la géométrie de `public/logo-sim-couleur.svg`/
 * `logo-sim-blanc.svg` (voir CLAUDE.md) — remplace un précédent triangle
 * générique de substitution qui ne correspondait pas au vrai logo.
 * `fill="currentColor"` : couleur pilotée par la classe `text-*` appelante
 * (une seule teinte ici, pas le bicolore de la version complète).
 */
function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox={BRAND_ICON_VIEWBOX} fill="currentColor" className={className} aria-hidden="true">
      {BRAND_ICON_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
