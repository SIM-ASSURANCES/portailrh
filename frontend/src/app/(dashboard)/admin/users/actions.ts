"use server";

import { urlPublique } from "@/lib/urlPublique";
import { randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession, isAdmin } from "@/lib/auth";
import { publishDataChanged } from "@/lib/eventBus";
import { prisma } from "backend";
import {
  fieldErrorsFromZod,
  messageRefusResponsableSansRemplacant,
  servicesQuittesSansRemplacant,
  type ActionState,
} from "backend";
import { logAuditAction } from "@/lib/auditLog";
import { designerResponsableService } from "@/lib/responsableService";
import { sendEmail, generateWelcomeEmail } from "@/lib/email";
import { notify } from "@/lib/notifications";

const SALT_ROUNDS = 10;
const INVITATION_VALIDITY_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * URL publique de base pour construire un lien d'invitation : règle unique `urlPublique()` (`AUTH_URL` en
 * production ; en dev, adresse réseau local quand `AUTH_URL` est absente ou en localhost).
 */
async function getBaseUrl(): Promise<string> {
  return urlPublique();
}

const createUserSchema = z.object({
  fullName: z.string().min(2, "Le nom doit contenir au moins 2 caractères"),
  email: z.string().email("Email invalide"),
  password: z.string()
    .min(8, "8 caractères minimum")
    .regex(/[A-Z]/, "Au moins une majuscule requise")
    .regex(/[a-z]/, "Au moins une minuscule requise")
    .regex(/[0-9]/, "Au moins un chiffre requis")
    .regex(/[^A-Za-z0-9]/, "Au moins un caractère spécial requis"),
  roleId: z.string().min(1, "Rôle requis"),
  // Service obligatoire (circuit de validation, 2026-10-06) : la base reste tolérante, le formulaire l'exige.
  serviceId: z.string({ message: "Le service est obligatoire" }).min(1, "Le service est obligatoire"),
});

/**
 * Crée un utilisateur. Réservé aux administrateurs (isAdmin()) — jamais de
 * suppression d'utilisateur dans le portail : seule la désactivation
 * (toggleUserActiveAction) est possible.
 */
export async function createUserAction(
  _prevState: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }

  const parsed = createUserSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    roleId: formData.get("roleId"),
    serviceId: formData.get("serviceId"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Le formulaire contient des erreurs.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  const existing = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (existing) {
    return {
      status: "error",
      message: "Le formulaire contient des erreurs.",
      fieldErrors: { email: "Cet email est déjà utilisé." },
    };
  }

  // Case « Responsable de ce service » : si un autre responsable existe, la confirmation est exigée (vérifiée AVANT de
  // créer le compte, pour ne jamais créer un compte à moitié).
  const devenirResponsable = formData.get("responsableDuService") === "on";
  const confirmerRemplacement = formData.get("confirmerRemplacement") === "on";
  if (devenirResponsable && !confirmerRemplacement) {
    const svc = await prisma.service.findUnique({
      where: { id: parsed.data.serviceId },
      select: { name: true, responsable: { select: { fullName: true } } },
    });
    if (svc?.responsable) {
      return {
        status: "error",
        message: `${svc.responsable.fullName} est actuellement responsable du service « ${svc.name} » : confirmez le remplacement (il reste membre de son service, il n'en est plus responsable).`,
      };
    }
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, SALT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      passwordHash,
      roleId: parsed.data.roleId,
      serviceId: parsed.data.serviceId,
      photoUrl: "/default-avatar.svg",
    },
    include: {
      role: { select: { name: true } },
      service: { select: { name: true } },
    },
  });

  const service = user.service;
  const serviceDetail = service ? ` (Service : « ${service.name} »)` : "";

  await logAuditAction({
    entity: "User",
    entityId: user.id,
    action: "CREATE",
    detail: `Création de l'utilisateur ${user.email}${serviceDetail}`,
    userId: session.user.id,
    userFullName: session.user.fullName,
    userEmail: session.user.email,
    logFileName: service ? "services.log" : undefined,
  });

  // Envoi automatique de l'email d'accueil avec documentation des modules
  try {
    const loginUrl = `${await getBaseUrl()}/login`;
    const welcomeMail = generateWelcomeEmail({
      fullName: user.fullName,
      email: user.email,
      roleName: user.role.name,
      serviceName: service?.name,
      actionUrl: loginUrl,
      isInvitation: false,
    });
    await sendEmail({
      to: user.email,
      subject: welcomeMail.subject,
      html: welcomeMail.html,
      text: welcomeMail.text,
      userId: user.id,
    });
  } catch (err) {
    console.error("Erreur lors de l'envoi de l'email de bienvenue:", err);
  }

  let messageResponsable = "";
  if (devenirResponsable) {
    const r = await designerResponsableService(session, parsed.data.serviceId, user.id, true);
    messageResponsable = r.status === "error" ? ` Compte créé, mais pas désigné responsable : ${r.message}` : r.status === "success" ? ` ${r.message ?? ""}` : "";
  }

  revalidatePath("/admin/users");
  publishDataChanged();

  return { status: "success", message: `Utilisateur ${user.email} créé et email d'accueil envoyé.${messageResponsable}` };
}

const createInvitationSchema = z.object({
  fullName: z.string().min(2, "Le nom doit contenir au moins 2 caractères"),
  email: z.string().email("Email invalide"),
  roleId: z.string().min(1, "Rôle requis"),
  // Service obligatoire (circuit de validation, 2026-10-06) : la base reste tolérante, le formulaire l'exige.
  serviceId: z.string({ message: "Le service est obligatoire" }).min(1, "Le service est obligatoire"),
});

/**
 * Crée un compte "en attente d'activation" (pas de mot de passe) et génère
 * un lien d'invitation à usage unique — deuxième méthode de création de
 * compte, complémentaire à `createUserAction` (jamais un remplacement :
 * les deux restent disponibles). Réservée aux administrateurs, même
 * garde qu'ailleurs dans cet écran.
 *
 * Aucun système d'envoi d'email automatique n'existe dans le projet et
 * n'est tenté ici : le lien est simplement retourné dans `data`, à
 * l'Admin de le transmettre lui-même (email personnel, WhatsApp...).
 *
 * `isActive: false` à la création (et non `true`) — c'est
 * `activerInvitationAction` qui le fixe à `true`, seulement une fois le
 * mot de passe défini. Un compte en attente ne doit jamais pouvoir se
 * connecter entre-temps (`authorize()`, `lib/auth.ts`, refuse déjà tout
 * compte `!isActive` — et, défense en profondeur, tout `passwordHash`
 * nul).
 */
export async function creerInvitationAction(
  _prevState: ActionState<{ invitationUrl: string }>,
  formData: FormData
): Promise<ActionState<{ invitationUrl: string }>> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }

  const parsed = createInvitationSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    roleId: formData.get("roleId"),
    serviceId: formData.get("serviceId"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Le formulaire contient des erreurs.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  const existing = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (existing) {
    return {
      status: "error",
      message: "Le formulaire contient des erreurs.",
      fieldErrors: { email: "Cet email est déjà utilisé." },
    };
  }

  const invitationToken = randomBytes(32).toString("hex");
  const invitationExpiresAt = new Date(Date.now() + INVITATION_VALIDITY_MS);

  const user = await prisma.user.create({
    data: {
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      passwordHash: null,
      isActive: false,
      roleId: parsed.data.roleId,
      serviceId: parsed.data.serviceId,
      invitationToken,
      invitationExpiresAt,
      photoUrl: "/default-avatar.svg",
    },
    include: {
      role: { select: { name: true } },
      service: { select: { name: true } },
    },
  });

  const service = user.service;
  const serviceDetail = service ? ` (Service : « ${service.name} »)` : "";

  await logAuditAction({
    entity: "User",
    entityId: user.id,
    action: "INVITE",
    detail: `Invitation par lien créée pour ${user.email}${serviceDetail} (expire le ${invitationExpiresAt.toLocaleDateString("fr-FR")})`,
    userId: session.user.id,
    userFullName: session.user.fullName,
    userEmail: session.user.email,
    logFileName: service ? "services.log" : undefined,
  });

  const invitationUrl = `${await getBaseUrl()}/invitation/${invitationToken}`;

  // Envoi automatique de l'email d'invitation avec documentation des modules
  try {
    const welcomeMail = generateWelcomeEmail({
      fullName: user.fullName,
      email: user.email,
      roleName: user.role.name,
      serviceName: service?.name,
      actionUrl: invitationUrl,
      isInvitation: true,
    });
    await sendEmail({
      to: user.email,
      subject: welcomeMail.subject,
      html: welcomeMail.html,
      text: welcomeMail.text,
      userId: user.id,
    });
  } catch (err) {
    console.error("Erreur lors de l'envoi de l'email d'invitation:", err);
  }

  revalidatePath("/admin/users");
  publishDataChanged();

  return {
    status: "success",
    message: `Invitation créée pour ${user.email} et email d'activation envoyé.`,
    data: { invitationUrl },
  };
}

/**
 * Régénère le lien d'invitation d'un compte encore en attente d'activation
 * (ex: l'ancien lien a expiré, ou a été perdu avant transmission) — nouveau
 * token, nouvelle expiration à 7 jours, aucune donnée du compte modifiée
 * par ailleurs (nom/email/rôle inchangés). Réservée aux administrateurs.
 *
 * Refusée sur un compte déjà activé (`passwordHash` non nul) : régénérer un
 * lien n'a de sens que pour un compte qui n'a encore jamais de mot de
 * passe — jamais un moyen détourné de forcer la réinitialisation du mot de
 * passe d'un compte actif (hors périmètre de cette fonctionnalité).
 *
 * Appelée directement depuis un composant client (pas via `<form>`, comme
 * `toggleUserActiveAction`) — type de retour simple à deux branches
 * (`data` toujours présent au succès), pas le `ActionState` générique de
 * `creerInvitationAction` (pensé pour `useActionState`, dont la branche
 * `idle` n'a pas de sens pour un appel direct).
 */
export async function regenererInvitationAction(
  userId: string
): Promise<
  | { status: "success"; message: string; data: { invitationUrl: string } }
  | { status: "error"; message: string }
> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }

  const user = await prisma.user.findUnique({ 
    where: { id: userId },
    include: {
      role: { select: { name: true } },
      service: { select: { name: true } },
    },
  });
  if (!user) {
    return { status: "error", message: "Utilisateur introuvable." };
  }
  if (user.passwordHash) {
    return { status: "error", message: "Ce compte est déjà activé, aucun lien à régénérer." };
  }

  const invitationToken = randomBytes(32).toString("hex");
  const invitationExpiresAt = new Date(Date.now() + INVITATION_VALIDITY_MS);

  await prisma.user.update({
    where: { id: userId },
    data: { invitationToken, invitationExpiresAt },
  });

  await prisma.historiqueEntry.create({
    data: {
      entity: "User",
      entityId: user.id,
      action: "REINVITE",
      detail: `Lien d'invitation régénéré pour ${user.email} (expire le ${invitationExpiresAt.toLocaleDateString("fr-FR")})`,
      userId: session.user.id,
    },
  });

  revalidatePath("/admin/users");
  publishDataChanged();

  const invitationUrl = `${await getBaseUrl()}/invitation/${invitationToken}`;

  // Expédition automatique du nouvel email d'invitation
  try {
    const welcomeMail = generateWelcomeEmail({
      fullName: user.fullName,
      email: user.email,
      roleName: user.role.name,
      serviceName: user.service?.name,
      actionUrl: invitationUrl,
      isInvitation: true,
    });
    await sendEmail({
      to: user.email,
      subject: "Votre lien d'invitation au Portail SIM Assurances (renouvelé)",
      html: welcomeMail.html,
      text: welcomeMail.text,
      userId: user.id,
    });
  } catch (err) {
    console.error("Erreur lors du renvoi de l'invitation par email:", err);
  }

  return {
    status: "success",
    message: `Nouveau lien généré pour ${user.email} et email envoyé.`,
    data: { invitationUrl },
  };
}

/**
 * Active ou désactive un compte. Appelée directement depuis un composant
 * client (pas via <form>) : une Server Action est un simple point d'entrée
 * serveur, elle peut être invoquée comme une fonction async normale.
 */
export async function toggleUserActiveAction(
  userId: string,
  active: boolean
): Promise<{ status: "success" | "error"; message: string }> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }
  if (userId === session.user.id) {
    return { status: "error", message: "Impossible de modifier votre propre compte." };
  }
  // Le seul responsable d'un service ne peut pas être désactivé sans remplaçant (étape « Service »).
  if (!active) {
    const refus = await refusResponsableSansRemplacant(userId, "desactiver");
    if (refus) return { status: "error", message: refus };
  }

  const user = await prisma.user.update({ 
    where: { id: userId }, 
    data: { 
      isActive: active,
      tokenVersion: { increment: 1 } 
    } 
  });

  await prisma.historiqueEntry.create({
    data: {
      entity: "User",
      entityId: user.id,
      action: active ? "ACTIVATE" : "DEACTIVATE",
      detail: `Compte ${active ? "réactivé" : "désactivé"} : ${user.email}`,
      userId: session.user.id,
    },
  });

  revalidatePath("/admin/users");
  publishDataChanged();

  // Notification critique (Email + Push + In-app)
  try {
    await notify({
      userId: user.id,
      titre: active ? "Compte réactivé" : "Compte désactivé",
      message: active
        ? "Votre compte a été réactivé par un administrateur. Vous pouvez à nouveau accéder au portail SIM Assurances."
        : "Votre compte a été désactivé par un administrateur. Veuillez vous rapprocher des RH ou de la Direction.",
      lien: "/login",
      priority: "CRITIQUE",
      category: "ADMIN",
    });
  } catch (err) {
    console.error("Erreur lors de l'envoi de la notification de statut de compte:", err);
  }

  return { status: "success", message: active ? "Compte réactivé." : "Compte désactivé." };
}

/**
 * Modifie le rôle d'un utilisateur existant — jusqu'ici figé à la création
 * (seule la désactivation était possible). Appelée directement depuis un
 * composant client (pas via <form>), comme toggleUserActiveAction.
 *
 * Aucun garde-fou contre l'auto-modification (un Admin changeant son propre
 * rôle perdrait son accès à `/admin`, `isAdmin()` étant un bypass sur
 * `role.name === "Admin"`) : cohérent avec `toggleUserActiveAction`, qui ne
 * protège pas non plus contre l'auto-désactivation. Point à surveiller si
 * ce cas se présente en pratique — voir CLAUDE.md.
 */
export async function modifierRoleUtilisateurAction(
  userId: string,
  nouveauRoleId: string
): Promise<{ status: "success" | "error"; message: string }> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }
  if (userId === session.user.id) {
    return { status: "error", message: "Impossible de modifier votre propre compte." };
  }

  const [user, nouveauRole] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, include: { role: true } }),
    prisma.role.findUnique({ where: { id: nouveauRoleId } }),
  ]);

  if (!user) {
    return { status: "error", message: "Utilisateur introuvable." };
  }
  if (!nouveauRole) {
    return { status: "error", message: "Rôle introuvable." };
  }

  if (nouveauRole.id === user.roleId) {
    return { status: "success", message: "Rôle inchangé." };
  }

  const ancienRoleNom = user.role.name;

  await prisma.user.update({ 
    where: { id: userId }, 
    data: { 
      roleId: nouveauRoleId,
      tokenVersion: { increment: 1 }
    } 
  });

  await prisma.historiqueEntry.create({
    data: {
      entity: "User",
      entityId: user.id,
      action: "CHANGE_ROLE",
      detail: `Rôle modifié pour ${user.email} : "${ancienRoleNom}" → "${nouveauRole.name}"`,
      userId: session.user.id,
    },
  });

  revalidatePath("/admin/users");
  // Un changement de rôle peut affecter tout ce que voit l'utilisateur
  // concerné (sidebar, dashboard, accès aux modules) — même principe que
  // toggleRolePermissionAction, qui revalide aussi "/" en plus de sa propre
  // page admin.
  revalidatePath("/");
  publishDataChanged();

  return { status: "success", message: `Rôle de ${user.fullName} mis à jour : ${nouveauRole.name}.` };
}

const nomUtilisateurSchema = z
  .string()
  .transform((v) => v.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(2, "Le nom doit contenir au moins 2 caractères.")
      .max(100, "Le nom ne peut pas dépasser 100 caractères.")
  );

/**
 * Modifie le nom affiché (`User.fullName`) d'un compte existant. Admin seul (revérifié ici). Ni l'e-mail, ni le rôle,
 * ni le service. Les textes déjà écrits (historique, notifications) gardent l'ancien nom, volontairement.
 */
export async function modifierNomUtilisateurAction(userId: string, nom: string): Promise<ActionState> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }

  const parsed = nomUtilisateurSchema.safeParse(nom);
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Nom invalide.",
      fieldErrors: { nom: parsed.error.issues[0]?.message ?? "Nom invalide." },
    };
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true, email: true } });
  if (!user) {
    return { status: "error", message: "Utilisateur introuvable." };
  }
  if (user.fullName === parsed.data) {
    return { status: "success", message: "Nom inchangé." };
  }

  await prisma.user.update({ where: { id: userId }, data: { fullName: parsed.data } });

  await prisma.historiqueEntry.create({
    data: {
      entity: "User",
      entityId: user.id,
      action: "CHANGE_NOM",
      detail: `Nom modifié pour ${user.email} : « ${user.fullName} » → « ${parsed.data} »`,
      userId: session.user.id,
    },
  });

  revalidatePath("/admin/users");
  revalidatePath("/", "layout");
  publishDataChanged();

  return { status: "success", message: `Nom mis à jour : ${parsed.data}.` };
}

/** Refus de désactiver ou supprimer le seul responsable d'un ou plusieurs services sans remplaçant (`null` : permis). */
async function refusResponsableSansRemplacant(userId: string, action: "desactiver" | "supprimer"): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { fullName: true, servicesResponsable: { select: { name: true }, orderBy: { name: "asc" } } },
  });
  if (!user) return null;
  return messageRefusResponsableSansRemplacant(user.fullName, user.servicesResponsable.map((s) => s.name), action);
}

/**
 * Désigne un compte responsable du service dont il est membre (case « Responsable de ce service » de la liste des
 * utilisateurs). Si un autre responsable existe, `confirmerRemplacement` est exigé (le message le nomme).
 */
export async function designerResponsableDeSonServiceAction(userId: string, confirmerRemplacement = false): Promise<ActionState> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { serviceId: true } });
  if (!user) return { status: "error", message: "Utilisateur introuvable." };
  if (!user.serviceId) return { status: "error", message: "Ce compte n'a pas de service : attribuez-lui d'abord un service." };
  try {
    return await designerResponsableService(session, user.serviceId, userId, confirmerRemplacement === true);
  } catch (err) {
    console.error(err);
    return { status: "error", message: "Erreur serveur" };
  }
}

export async function updateUserServiceAction(
  userId: string,
  serviceId: string | null
): Promise<ActionState> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { service: true },
    });
    if (!user) {
      return { status: "error", message: "Utilisateur introuvable." };
    }

    if (!serviceId) {
      return { status: "error", message: "Le service est obligatoire : choisissez un autre service plutôt que de le retirer." };
    }
    if (user.serviceId === serviceId) {
      return { status: "success", message: "Service inchangé." };
    }
    // Le seul responsable du service qu'il quitte ne part pas sans remplaçant (responsable extérieur d'autres services :
    // inchangé, permis).
    const responsabilites = await prisma.service.findMany({ where: { responsableId: userId }, select: { id: true, name: true } });
    const refus = messageRefusResponsableSansRemplacant(
      user.fullName,
      servicesQuittesSansRemplacant(user, responsabilites, serviceId),
      "changer_service"
    );
    if (refus) return { status: "error", message: refus };

    let newService = null;
    if (serviceId) {
      newService = await prisma.service.findUnique({ where: { id: serviceId } });
      if (!newService) {
        return { status: "error", message: "Service sélectionné introuvable." };
      }
    }

    const ancienServiceNom = user.service?.name ?? null;
    const nouveauServiceNom = newService?.name ?? null;

    await prisma.user.update({
      where: { id: userId },
      data: { serviceId },
    });

    let detail = "";
    if (ancienServiceNom && nouveauServiceNom) {
      detail = `Changement de service pour ${user.fullName} (${user.email}) : « ${ancienServiceNom} » → « ${nouveauServiceNom} »`;
    } else if (nouveauServiceNom) {
      detail = `Attribution du service « ${nouveauServiceNom} » à ${user.fullName} (${user.email})`;
    } else {
      detail = `Retrait du service pour ${user.fullName} (${user.email}) (anciennement « ${ancienServiceNom} »)`;
    }

    await logAuditAction({
      entity: "Service",
      entityId: serviceId ?? user.serviceId ?? user.id,
      action: "CHANGE_SERVICE",
      detail,
      userId: session.user.id,
      userFullName: session.user.fullName,
      userEmail: session.user.email,
      logFileName: "services.log",
    });

    revalidatePath("/admin/users");
    revalidatePath("/profil");
    publishDataChanged();

    return { status: "success", message: "Service mis à jour." };
  } catch (error) {
    console.error(error);
    return { status: "error", message: "Erreur serveur" };
  }
}


export async function forcerReinitialisationMotDePasseAction(
  userId: string
): Promise<
  | { status: "success"; message: string; data: { invitationUrl: string } }
  | { status: "error"; message: string }
> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }

  const user = await prisma.user.findUnique({ 
    where: { id: userId },
    include: {
      role: { select: { name: true } },
      service: { select: { name: true } },
    },
  });
  if (!user) {
    return { status: "error", message: "Utilisateur introuvable." };
  }

  const invitationToken = randomBytes(32).toString("hex");
  const invitationExpiresAt = new Date(Date.now() + INVITATION_VALIDITY_MS);

  await prisma.user.update({
    where: { id: userId },
    data: { 
      invitationToken, 
      invitationExpiresAt,
      passwordHash: null,
      isActive: false
    },
  });

  await prisma.historiqueEntry.create({
    data: {
      entity: "User",
      entityId: user.id,
      action: "RESET_PASSWORD",
      detail: `Réinitialisation forcée par l'admin. Lien généré pour ${user.email}`,
      userId: session.user.id,
    },
  });

  revalidatePath("/admin/users");
  publishDataChanged();

  const invitationUrl = `${await getBaseUrl()}/invitation/${invitationToken}`;

  // Expédition automatique de l'email au collaborateur
  try {
    const welcomeMail = generateWelcomeEmail({
      fullName: user.fullName,
      email: user.email,
      roleName: user.role.name,
      serviceName: user.service?.name,
      actionUrl: invitationUrl,
      isInvitation: true,
    });
    await sendEmail({
      to: user.email,
      subject: "Réinitialisation de vos accès — Portail SIM Assurances",
      html: welcomeMail.html,
      text: welcomeMail.text,
      userId: user.id,
    });
  } catch (err) {
    console.error("Erreur lors de l'envoi de l'email de réinitialisation forcée:", err);
  }

  return {
    status: "success",
    message: `Réinitialisation forcée pour ${user.email} et email envoyé.`,
    data: { invitationUrl },
  };
}

/**
 * Suppression DÉFINITIVE d'un compte — jamais possible tant qu'une seule
 * donnée réelle y est liée (voir CLAUDE.md "Suppression d'un compte
 * utilisateur" pour la liste exhaustive des 15 relations vérifiées
 * ci-dessous). Contrairement à toggleUserActiveAction (désactivation,
 * réversible, préserve tout l'historique), cette action est irréversible :
 * un compte qui a la moindre trace d'activité doit être désactivé, jamais
 * supprimé.
 */
export async function supprimerUtilisateurAction(
  userId: string
): Promise<{ status: "success" | "error"; message: string }> {
  const session = await getSession();
  if (!session || !isAdmin(session)) {
    return { status: "error", message: "Action non autorisée." };
  }
  if (userId === session.user.id) {
    return { status: "error", message: "Impossible de supprimer votre propre compte." };
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, include: { role: true } });
  if (!user) {
    return { status: "error", message: "Utilisateur introuvable." };
  }
  const refusResponsable = await refusResponsableSansRemplacant(userId, "supprimer");
  if (refusResponsable) return { status: "error", message: refusResponsable };

  // Jamais se retrouver sans aucun administrateur dans le système.
  if (user.role.estAdmin) {
    const autresAdmins = await prisma.user.count({
      where: { id: { not: userId }, role: { estAdmin: true } },
    });
    if (autresAdmins === 0) {
      return {
        status: "error",
        message: "Impossible de supprimer : ce compte est le dernier administrateur du système.",
      };
    }
  }

  // Vérification exhaustive des données liées — les 18 relations vers User
  // recensées dans le schéma (Trésorerie + Pointage RH + Socle), voir
  // CLAUDE.md. PieceJointe n'a aucune relation directe vers User (couverte
  // transitivement via RetourCaisse/Demande, déjà vérifiées ci-dessous) ;
  // DepenseLigne, elle, EN a une depuis "Motif Finance sur dépense non
  // justifiée" (`motifNonJustifieParId`), vérifiée séparément ci-dessous.
  // `delegationsAccordees`/`delegationsRecues`
  // (Socle, "Délégation individuelle de permissions") comptent TOUTES les
  // lignes, actives ou révoquées : même une délégation révoquée reste une
  // trace réelle d'utilisation du compte, jamais un motif de suppression
  // (`revokedById` seul, lui, n'est pas bloquant — voir `onDelete: SetNull`
  // sur cette relation précise dans le schéma).
  const [
    demandesCreees,
    demandesBeneficiees,
    demandesApprouveesDG,
    demandesDecideesFinance,
    reglementsFaits,
    retoursDeclares,
    retoursReceptionnes,
    historique,
    ecrituresJournalCaisse,
    pointagesEffectues,
    pointagesRealises,
    correctionsEffectuees,
    absencesDeclarees,
    absencesControlees,
    notifications,
    plagesAbsenceAutorisee,
    delegationsAccordees,
    delegationsRecues,
    depensesMarqueesNonJustifiees,
    signalementsRetourEmis,
    signalementsRetourResolus,
    reinitialisationsEffectuees,
    encAudits,
    encMisesEnService,
    encParametresModifies,
    encPiecesDeposees,
    encBranchesCreees,
    encBeneficiairesHonorairesCrees,
    encPartenairesCrees,
    encPartenairesMajs,
    encTauxControleMajs,
    encImportsFaits,
    encImportsValides,
    encEncaissementsSaisis,
    encEncaissementsConfirmes,
    encEncaissementsNonRecus,
    encSignalementsTraites,
    cptAudits,
    cptMisesEnService,
    cptParametresModifies,
    cptPiecesDeposees,
    cptPeriodesCloturees,
    cptTauxTcaCrees,
    cptConventionsCreees,
    cptContratsCrees,
    cptActesCrees,
    cptImportsFaits,
    cptAnomaliesTraitees,
    cptEncaissementsCrees,
    cptTransfertsCrees,
    cptChequesCrees,
    cptRemisesFaites,
    cptRattachementsFaits,
    cptRelancesFaites,
    cptPromessesCreees,
    cptLignesTaxeCreees,
    cptDeclarationsTcaFaites,
    cptLignesRemunerationCreees,
    cptDecisionsRemunerationPrises,
    cptReglementsPartenaireSaisis,
    cptCompensationsFaites,
    cptAnnulationsRemunerationFaites,
    cptAnnulationsRattachementFaites,
    cptTraitementsAnomalieFaits,
    cptCreancesTropVerseCreees,
    cptRecuperationsTropVerseFaites,
    cptAlertesEcartTraitees,
    justificationsDecidees,
    lignesSoumisesAuDG,
    lignesDecideesParDG,
    reinitialisationsPointageEffectuees,
    pointageMisEnServiceParCompte,
    congesDemandes,
    congesCreees,
    congesApprouves,
    congesValides,
    congesAnnules,
    lignesBeneficiees,
    lignesDecideesFinance,
    demandesClotureesDeForce,
    budgetsSoumis,
    budgetsDecides,
    depassementsDemandes,
    signaturesEnregistrees,
    actionsSigneesParCompte,
    actionsSigneesAuNomDe,
    depassementsConfirmes,
  ] = await Promise.all([
    prisma.demande.count({ where: { createurId: userId } }),
    prisma.demande.count({ where: { beneficiaireUserId: userId } }),
    prisma.demande.count({ where: { dgApprobateurId: userId } }),
    prisma.demande.count({ where: { decideurFinanceId: userId } }),
    prisma.reglement.count({ where: { auteurId: userId } }),
    prisma.retourCaisse.count({ where: { declarantId: userId } }),
    prisma.retourCaisse.count({ where: { receptionneParId: userId } }),
    prisma.historiqueEntry.count({ where: { userId } }),
    prisma.journalCaisse.count({ where: { userId } }),
    prisma.pointage.count({ where: { userId } }),
    prisma.pointage.count({ where: { effectueParId: userId } }),
    prisma.correctionPointage.count({ where: { effectueParId: userId } }),
    prisma.absence.count({ where: { userId } }),
    prisma.absence.count({ where: { controleParId: userId } }),
    prisma.notification.count({ where: { userId } }),
    prisma.plageAbsenceAutorisee.count({ where: { userId } }),
    prisma.permissionDelegation.count({ where: { donneurId: userId } }),
    prisma.permissionDelegation.count({ where: { beneficiaireId: userId } }),
    prisma.depenseLigne.count({ where: { motifNonJustifieParId: userId } }),
    // Tâche "Signalement d'erreur par le Collaborateur" (voir CLAUDE.md) —
    // 2 relations directes supplémentaires vers User.
    prisma.signalementRetour.count({ where: { signaleParId: userId } }),
    prisma.signalementRetour.count({ where: { resoluParId: userId } }),
    // Journal de la réinitialisation à usage unique (jamais purgé) : le compte du DG qui l'a déclenchée n'est plus supprimable.
    prisma.reinitialisationSysteme.count({ where: { effectueeParId: userId } }),
    // Module Encaissements : 4 relations vers User, toutes en RESTRICT (docs/encaissements-conception.md §5.1).
    prisma.encAudit.count({ where: { userId } }),
    prisma.encMiseEnService.count({ where: { activeeParId: userId } }),
    prisma.encParametre.count({ where: { majParId: userId } }),
    prisma.encPieceJointe.count({ where: { deposeeParId: userId } }),
    // Module Encaissements (paramètres V2) : 5 relations vers User supplémentaires — `creeParId` d'EncBeneficiaireHonoraires
    // est nullable (nul uniquement pour la ligne NOVELIA posée par la migration, jamais par un compte réel).
    prisma.encBranche.count({ where: { creeParId: userId } }),
    prisma.encBeneficiaireHonoraires.count({ where: { creeParId: userId } }),
    prisma.encPartenaire.count({ where: { creeParId: userId } }),
    prisma.encPartenaire.count({ where: { majParId: userId } }),
    prisma.encTauxControle.count({ where: { majParId: userId } }),
    // Import F1 (commit 4c) : 6 relations vers User supplémentaires.
    prisma.encImport.count({ where: { importeParId: userId } }),
    prisma.encImport.count({ where: { valideParId: userId } }),
    prisma.encEncaissement.count({ where: { saisiParId: userId } }),
    prisma.encEncaissement.count({ where: { confirmeParId: userId } }),
    prisma.encEncaissement.count({ where: { nonRecuParId: userId } }),
    prisma.encSignalement.count({ where: { traiteParId: userId } }),
    // Module Gestion Compta (GC-1e, W8) : 5 relations vers User, toutes en RESTRICT (docs/compta-conception.md §3).
    prisma.cptAudit.count({ where: { userId } }),
    prisma.cptMiseEnService.count({ where: { activeeParId: userId } }),
    prisma.cptParametre.count({ where: { majParId: userId } }),
    prisma.cptPieceJointe.count({ where: { deposeeParId: userId } }),
    prisma.cptPeriode.count({ where: { clotureeParId: userId } }),
    prisma.cptTauxTca.count({ where: { creeParId: userId } }),
    prisma.cptConvention.count({ where: { creeParId: userId } }),
    // GC-3 : production (4 relations vers User, toutes en RESTRICT).
    prisma.cptContrat.count({ where: { creeParId: userId } }),
    prisma.cptActe.count({ where: { creeParId: userId } }),
    prisma.cptActeAttente.count({ where: { creeParId: userId } }),
    prisma.cptImport.count({ where: { creeParId: userId } }),
    prisma.cptAnomalie.count({ where: { traiteeParId: userId } }),
    // GC-4 : encaissements, virements internes et chèques (3 relations vers User, toutes en RESTRICT).
    prisma.cptEncaissement.count({ where: { creeParId: userId } }),
    prisma.cptTransfertInterne.count({ where: { creeParId: userId } }),
    prisma.cptCheque.count({ where: { OR: [{ creeParId: userId }, { impayeParId: userId }] } }),
    // GC-4f : remises en banque (RESTRICT).
    prisma.cptRemise.count({ where: { creeParId: userId } }),
    prisma.cptRattachement.count({
      where: { OR: [{ proposeParId: userId }, { confirmeParId: userId }, { valideParId: userId }, { rejeteParId: userId }] },
    }),
    // Gestion Compta GC-7d : relances enregistrées et promesses de paiement créées (RESTRICT).
    prisma.cptRelance.count({ where: { creeParId: userId } }),
    prisma.cptPromesse.count({ where: { creeParId: userId } }),
    // Gestion Compta GC-8 : lignes de taxe créées, déclarations et paiements de TCA (RESTRICT).
    prisma.cptLigneTaxe.count({ where: { creeParId: userId } }),
    prisma.cptDeclarationTca.count({ where: { OR: [{ declareParId: userId }, { payeParId: userId }] } }),
    // Gestion Compta GC-9 : lignes de rémunération, décisions de mode de règlement, règlements et compensations (RESTRICT).
    prisma.cptLigneRemuneration.count({ where: { creeParId: userId } }),
    prisma.cptDecisionModeRemuneration.count({ where: { creeParId: userId } }),
    prisma.cptReglementPartenaire.count({ where: { creeParId: userId } }),
    prisma.cptCompensation.count({ where: { valideeParId: userId } }),
    prisma.cptAnnulationRemuneration.count({ where: { creeParId: userId } }),
    prisma.cptAnnulationRattachement.count({ where: { creeParId: userId } }),
    prisma.cptTraitementAnomalie.count({ where: { traiteeParId: userId } }),
    prisma.cptTropVerse.count({ where: { creeParId: userId } }),
    prisma.cptRecuperationTropVerse.count({ where: { creeParId: userId } }),
    prisma.cptAlerteControle.count({ where: { traiteeParId: userId } }),
    // Pointage V2 : justifications de retard / départ anticipé décidées par ce compte (RESTRICT).
    prisma.justificationPointage.count({ where: { decideurId: userId } }),
    // Soumission au DG ligne par ligne (2026-10-10) : 2 relations vers User supplémentaires (SET NULL en base).
    prisma.ligneDemande.count({ where: { soumiseDGParId: userId } }),
    prisma.ligneDemande.count({ where: { decisionDGParId: userId } }),
    // Journal permanent des purges du Pointage seul et marqueur de mise en service (RESTRICT).
    prisma.reinitialisationPointage.count({ where: { effectueeParId: userId } }),
    prisma.pointageMiseEnService.count({ where: { parId: userId } }),
    // Congés : les cinq relations vers User de DemandeConge sont vérifiées avant suppression.
    prisma.demandeConge.count({ where: { userId } }),
    prisma.demandeConge.count({ where: { creeParId: userId } }),
    prisma.demandeConge.count({ where: { approuveParId: userId } }),
    prisma.demandeConge.count({ where: { valideParId: userId } }),
    prisma.demandeConge.count({ where: { annuleParId: userId } }),
    // Autonomie des articles, lot A (2026-10-14) : bénéficiaire propre d'un article (SET NULL en base).
    prisma.ligneDemande.count({ where: { beneficiaireUserId: userId } }),
    // Autonomie des articles, lot B (2026-10-15) : décideur Finance d'un article (SET NULL en base).
    prisma.ligneDemande.count({ where: { decideurFinanceId: userId } }),
    // Lot C (2026-10-20) : clôture forcée d'une demande (SET NULL en base).
    prisma.demande.count({ where: { clotureForceeParId: userId } }),
    // Lot J (budgets) : paramétrages soumis ou décidés (SET NULL en base) et dépassements demandés (RESTRICT) ou confirmés.
    prisma.budgetParametrage.count({ where: { soumisParId: userId } }),
    prisma.budgetParametrage.count({ where: { decideParId: userId } }),
    prisma.budgetDepassement.count({ where: { demandeParId: userId } }),
    prisma.budgetDepassement.count({ where: { confirmeParId: userId } }),
    // Lot L : signatures manuscrites enrôlées et actions signées (RESTRICT) ou faites au nom de ce compte (SET NULL).
    prisma.signatureUtilisateur.count({ where: { userId } }),
    prisma.actionSignee.count({ where: { signataireId: userId } }),
    prisma.actionSignee.count({ where: { auNomDeId: userId } }),
  ]);

  const blocages: string[] = [];
  if (demandesCreees > 0) blocages.push(`créé ${demandesCreees} demande(s)`);
  if (demandesBeneficiees > 0) blocages.push(`été bénéficiaire de ${demandesBeneficiees} demande(s)`);
  if (lignesBeneficiees > 0) blocages.push(`été bénéficiaire de ${lignesBeneficiees} article(s) d'une demande`);
  if (demandesApprouveesDG > 0)
    blocages.push(`approuvé ${demandesApprouveesDG} validation(s) complète(s) en tant que DG`);
  if (demandesDecideesFinance > 0) blocages.push(`pris la décision Finance de ${demandesDecideesFinance} demande(s)`);
  if (reglementsFaits > 0) blocages.push(`effectué ${reglementsFaits} règlement(s)`);
  if (retoursDeclares > 0) blocages.push(`déclaré ${retoursDeclares} retour(s) de caisse`);
  if (retoursReceptionnes > 0) blocages.push(`réceptionné ${retoursReceptionnes} retour(s) de caisse`);
  if (historique > 0) blocages.push(`${historique} entrée(s) dans le journal d'historique`);
  if (ecrituresJournalCaisse > 0) blocages.push(`${ecrituresJournalCaisse} écriture(s) de journal de caisse`);
  if (pointagesEffectues > 0) blocages.push(`${pointagesEffectues} pointage(s)`);
  if (pointagesRealises > 0) blocages.push(`réalisé ${pointagesRealises} pointage(s) exceptionnel(s) pour autrui`);
  if (correctionsEffectuees > 0) blocages.push(`effectué ${correctionsEffectuees} correction(s) de pointage`);
  if (absencesDeclarees > 0) blocages.push(`${absencesDeclarees} absence(s) déclarée(s)`);
  if (absencesControlees > 0) blocages.push(`contrôlé ${absencesControlees} absence(s)`);
  if (notifications > 0) blocages.push(`${notifications} notification(s)`);
  if (plagesAbsenceAutorisee > 0) blocages.push(`${plagesAbsenceAutorisee} plage(s) d'absence autorisée`);
  if (delegationsAccordees > 0) blocages.push(`accordé ${delegationsAccordees} délégation(s) de permission`);
  if (delegationsRecues > 0) blocages.push(`reçu ${delegationsRecues} délégation(s) de permission`);
  if (depensesMarqueesNonJustifiees > 0)
    blocages.push(`marqué ${depensesMarqueesNonJustifiees} dépense(s) comme non justifiée(s)`);
  if (signalementsRetourEmis > 0) blocages.push(`signalé ${signalementsRetourEmis} erreur(s) sur un retour de caisse`);
  if (signalementsRetourResolus > 0)
    blocages.push(`résolu ${signalementsRetourResolus} signalement(s) d'erreur sur un retour de caisse`);
  if (reinitialisationsEffectuees > 0) blocages.push("déclenché la réinitialisation avant mise en production (journal d'audit permanent)");
  if (encAudits > 0) blocages.push(`${encAudits} entrée(s) dans le journal d'audit des encaissements`);
  if (encMisesEnService > 0) blocages.push("mis le module Encaissements en service");
  if (encParametresModifies > 0) blocages.push(`modifié ${encParametresModifies} paramètre(s) des encaissements`);
  if (encPiecesDeposees > 0) blocages.push(`déposé ${encPiecesDeposees} pièce(s) jointe(s) des encaissements`);
  if (encBranchesCreees > 0) blocages.push(`créé ${encBranchesCreees} branche(s) des encaissements`);
  if (encBeneficiairesHonorairesCrees > 0)
    blocages.push(`créé ${encBeneficiairesHonorairesCrees} ligne(s) de bénéficiaire des honoraires (encaissements)`);
  if (encPartenairesCrees > 0) blocages.push(`créé ${encPartenairesCrees} partenaire(s) des encaissements`);
  if (encPartenairesMajs > 0) blocages.push(`modifié ${encPartenairesMajs} partenaire(s) des encaissements`);
  if (encTauxControleMajs > 0) blocages.push(`modifié ${encTauxControleMajs} taux de contrôle des encaissements`);
  if (encImportsFaits > 0) blocages.push(`importé ${encImportsFaits} fichier(s) (encaissements)`);
  if (encImportsValides > 0) blocages.push(`validé ${encImportsValides} import(s) (encaissements)`);
  if (encEncaissementsSaisis > 0) blocages.push(`saisi ${encEncaissementsSaisis} encaissement(s)`);
  if (encEncaissementsConfirmes > 0) blocages.push(`confirmé ${encEncaissementsConfirmes} encaissement(s)`);
  if (encEncaissementsNonRecus > 0) blocages.push(`déclaré ${encEncaissementsNonRecus} encaissement(s) non reçu(s)`);
  if (encSignalementsTraites > 0) blocages.push(`traité ${encSignalementsTraites} signalement(s) (encaissements)`);
  if (cptAudits > 0) blocages.push(`${cptAudits} entrée(s) dans le journal d'audit de Gestion Compta`);
  if (cptMisesEnService > 0) blocages.push("mis le module Gestion Compta en service");
  if (cptParametresModifies > 0) blocages.push(`modifié ${cptParametresModifies} paramètre(s) de Gestion Compta`);
  if (cptPiecesDeposees > 0) blocages.push(`déposé ${cptPiecesDeposees} pièce(s) jointe(s) de Gestion Compta`);
  if (cptPeriodesCloturees > 0) blocages.push(`clôturé ${cptPeriodesCloturees} période(s) de Gestion Compta`);
  if (cptTauxTcaCrees > 0) blocages.push(`saisi ${cptTauxTcaCrees} taux de TCA de Gestion Compta`);
  if (cptConventionsCreees > 0) blocages.push(`saisi ${cptConventionsCreees} convention(s) de rémunération de Gestion Compta`);
  if (cptContratsCrees > 0) blocages.push(`saisi ${cptContratsCrees} contrat(s) de Gestion Compta`);
  if (cptActesCrees > 0) blocages.push(`saisi ${cptActesCrees} acte(s) de Gestion Compta`);
  if (cptImportsFaits > 0) blocages.push(`importé ${cptImportsFaits} fichier(s) dans Gestion Compta`);
  if (cptAnomaliesTraitees > 0) blocages.push(`traité ${cptAnomaliesTraitees} anomalie(s) de Gestion Compta`);
  if (cptEncaissementsCrees > 0) blocages.push(`saisi ou importé ${cptEncaissementsCrees} encaissement(s) de Gestion Compta`);
  if (cptTransfertsCrees > 0) blocages.push(`rapproché ${cptTransfertsCrees} virement(s) interne(s) de Gestion Compta`);
  if (cptChequesCrees > 0) blocages.push(`enregistré ou déclaré impayé ${cptChequesCrees} chèque(s) de Gestion Compta`);
  if (cptRemisesFaites > 0) blocages.push(`enregistré ${cptRemisesFaites} remise(s) en banque de Gestion Compta`);
  if (cptRattachementsFaits > 0) blocages.push(`proposé, confirmé, validé ou rejeté ${cptRattachementsFaits} rattachement(s) de Gestion Compta`);
  if (cptRelancesFaites > 0) blocages.push(`enregistré ${cptRelancesFaites} relance(s) de Gestion Compta`);
  if (cptPromessesCreees > 0) blocages.push(`enregistré ${cptPromessesCreees} promesse(s) de paiement de Gestion Compta`);
  if (cptLignesTaxeCreees > 0) blocages.push(`créé ${cptLignesTaxeCreees} ligne(s) de taxe de Gestion Compta`);
  if (cptDeclarationsTcaFaites > 0) blocages.push(`déclaré ou payé ${cptDeclarationsTcaFaites} déclaration(s) de TCA de Gestion Compta`);
  if (cptLignesRemunerationCreees > 0) blocages.push(`créé ${cptLignesRemunerationCreees} ligne(s) de rémunération de Gestion Compta`);
  if (cptDecisionsRemunerationPrises > 0) blocages.push(`décidé ${cptDecisionsRemunerationPrises} mode(s) de règlement de rémunération dans Gestion Compta`);
  if (cptReglementsPartenaireSaisis > 0) blocages.push(`enregistré ${cptReglementsPartenaireSaisis} règlement(s) de partenaire de Gestion Compta`);
  if (cptCompensationsFaites > 0) blocages.push(`validé ${cptCompensationsFaites} compensation(s) de Gestion Compta`);
  if (cptAnnulationsRemunerationFaites > 0) blocages.push(`annulé ${cptAnnulationsRemunerationFaites} règlement(s) ou compensation(s) de Gestion Compta`);
  if (cptAnnulationsRattachementFaites > 0) blocages.push(`annulé ${cptAnnulationsRattachementFaites} rattachement(s) de Gestion Compta`);
  if (cptTraitementsAnomalieFaits > 0) blocages.push(`traité ${cptTraitementsAnomalieFaits} anomalie(s) de Gestion Compta`);
  if (cptCreancesTropVerseCreees > 0) blocages.push(`créé ${cptCreancesTropVerseCreees} créance(s) trop-versé de Gestion Compta`);
  if (cptAlertesEcartTraitees > 0) blocages.push(`traité ${cptAlertesEcartTraitees} alerte(s) d'écart de Gestion Compta`);
  if (cptRecuperationsTropVerseFaites > 0) blocages.push(`enregistré ${cptRecuperationsTropVerseFaites} récupération(s) de trop-versé de Gestion Compta`);
  if (justificationsDecidees > 0)
    blocages.push(`décidé ${justificationsDecidees} justification(s) de retard ou de départ anticipé`);
  if (lignesSoumisesAuDG > 0) blocages.push(`soumis ${lignesSoumisesAuDG} ligne(s) d'article au DG`);
  if (lignesDecideesParDG > 0) blocages.push(`décidé ${lignesDecideesParDG} ligne(s) d'article en tant que DG`);
  if (reinitialisationsPointageEffectuees > 0)
    blocages.push(`purgé le Pointage ${reinitialisationsPointageEffectuees} fois (journal d'audit permanent)`);
  if (pointageMisEnServiceParCompte > 0) blocages.push("mis le Pointage en service");
  if (congesDemandes > 0) blocages.push(`demandé ${congesDemandes} congé(s)`);
  if (congesCreees > 0) blocages.push(`créé ${congesCreees} demande(s) de congé`);
  if (congesApprouves > 0) blocages.push(`approuvé ${congesApprouves} demande(s) de congé en tant que responsable`);
  if (congesValides > 0) blocages.push(`validé ${congesValides} demande(s) de congé`);
  if (congesAnnules > 0) blocages.push(`annulé ${congesAnnules} congé(s)`);
  if (lignesDecideesFinance > 0) blocages.push(`validé ${lignesDecideesFinance} ligne(s) d'article en tant que Finance`);
  if (demandesClotureesDeForce > 0) blocages.push(`forcé la clôture de ${demandesClotureesDeForce} demande(s)`);
  if (budgetsSoumis > 0) blocages.push(`soumis ${budgetsSoumis} paramétrage(s) de budget`);
  if (budgetsDecides > 0) blocages.push(`décidé ${budgetsDecides} paramétrage(s) de budget`);
  if (depassementsDemandes > 0) blocages.push(`demandé ${depassementsDemandes} confirmation(s) de dépassement de budget`);
  if (signaturesEnregistrees > 0) blocages.push(`enregistré ${signaturesEnregistrees} version(s) de signature manuscrite`);
  if (actionsSigneesParCompte > 0) blocages.push(`signé ${actionsSigneesParCompte} action(s)`);
  if (actionsSigneesAuNomDe > 0) blocages.push(`été titulaire de ${actionsSigneesAuNomDe} action(s) signée(s) par délégation`);
  if (depassementsConfirmes > 0) blocages.push(`confirmé ${depassementsConfirmes} dépassement(s) de budget`);

  if (blocages.length > 0) {
    const liste =
      blocages.length === 1
        ? blocages[0]
        : `${blocages.slice(0, -1).join(", ")} et ${blocages[blocages.length - 1]}`;
    return {
      status: "error",
      message: `Impossible de supprimer : ce compte a ${liste}. Désactivez-le plutôt.`,
    };
  }

  // Aucune donnée liée nulle part : suppression réelle et définitive.
  await prisma.user.delete({ where: { id: userId } });

  await prisma.historiqueEntry.create({
    data: {
      entity: "User",
      entityId: userId,
      action: "DELETE",
      detail: `Compte supprimé définitivement (aucune donnée liée) : ${user.email}`,
      userId: session.user.id,
    },
  });

  revalidatePath("/admin/users");
  publishDataChanged();

  return { status: "success", message: `Le compte ${user.fullName} a été supprimé définitivement.` };
}
