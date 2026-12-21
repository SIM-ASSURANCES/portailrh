"use server";

import { urlPublique } from "@/lib/urlPublique";
import { getSession } from "@/lib/auth";
import { prisma } from "backend";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { sendEmail, generatePasswordChangedEmail } from "@/lib/email";

export async function updateProfilePhoto(photoUrl: string) {
  const session = await getSession();
  if (!session) throw new Error("Non autorisé");

  await prisma.user.update({
    where: { id: session.user.id },
    data: { photoUrl },
  });

  revalidatePath("/", "layout"); // Revalidate all pages to update topbar
  return { success: true };
}

import { z } from "zod";

const passwordSchema = z.string()
  .min(8, "8 caractères minimum")
  .regex(/[A-Z]/, "Au moins une majuscule requise")
  .regex(/[a-z]/, "Au moins une minuscule requise")
  .regex(/[0-9]/, "Au moins un chiffre requis")
  .regex(/[^A-Za-z0-9]/, "Au moins un caractère spécial requis");

export type UpdatePasswordResult =
  | { success: true }
  | { success: false; error: string };

// Les erreurs attendues sont RENVOYÉES (pas levées) : en production, Next.js
// masque le message de toute exception levée dans une Server Action.
export async function updatePassword(
  currentPass: string,
  newPass: string
): Promise<UpdatePasswordResult> {
  const session = await getSession();
  if (!session) return { success: false, error: "Session expirée : reconnectez-vous." };

  const parsed = passwordSchema.safeParse(newPass);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  let user;
  try {
    user = await prisma.user.findUnique({
      where: { id: session.user.id },
    });

    if (!user || !user.passwordHash) {
      return { success: false, error: "Utilisateur introuvable ou compte non finalisé" };
    }

    const isMatch = await bcrypt.compare(currentPass, user.passwordHash);
    if (!isMatch) {
      return { success: false, error: "L'ancien mot de passe est incorrect" };
    }

    const newHash = await bcrypt.hash(newPass, 12);

    await prisma.user.update({
      where: { id: session.user.id },
      data: { passwordHash: newHash },
    });
  } catch (err) {
    console.error("Erreur lors du changement de mot de passe:", err);
    return { success: false, error: "Une erreur est survenue, réessayez plus tard." };
  }


  // Notification de sécurité par courriel
  try {
    const baseUrl = urlPublique();
    const emailPayload = generatePasswordChangedEmail({
      fullName: user.fullName,
      email: user.email,
      changedAt: new Date(),
      actionUrl: `${baseUrl}/login`,
      resetUrl: `${baseUrl}/forgot-password`,
    });
    await sendEmail({
      to: user.email,
      subject: emailPayload.subject,
      html: emailPayload.html,
      text: emailPayload.text,
      userId: user.id,
    });
  } catch (err) {
    console.error("Erreur lors de l'envoi de l'email de sécurité (changement mdp):", err);
  }

  return { success: true };
}

export async function getNotifications() {
  const session = await getSession();
  if (!session) return [];

  return prisma.notification.findMany({
    where: { userId: session.user.id, estLue: false },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function getUnreadNotificationsCount() {
  const session = await getSession();
  if (!session) return 0;

  return prisma.notification.count({
    where: { 
      userId: session.user.id,
      estLue: false
    },
  });
}

export async function markNotificationAsRead(id: string) {
  const session = await getSession();
  if (!session) throw new Error("Non autorisé");

  await prisma.notification.updateMany({
    where: { 
      id,
      userId: session.user.id 
    },
    data: { estLue: true },
  });

  revalidatePath("/", "layout");
  return { success: true };
}

export async function markAllNotificationsAsRead() {
  const session = await getSession();
  if (!session) throw new Error("Non autorisé");

  await prisma.notification.updateMany({
    where: { 
      userId: session.user.id,
      estLue: false
    },
    data: { estLue: true },
  });

  revalidatePath("/", "layout");
  return { success: true };
}
