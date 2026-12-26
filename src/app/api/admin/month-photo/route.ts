import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { auditLog, getCurrentUser, isSameOrigin } from "@/lib/guards";
import { deleteAvatarBlob } from "@/lib/blob";
import { readUploadedImage } from "@/lib/images";
import { idSchema } from "@/lib/validations";

export const runtime = "nodejs";

// Vercel limite le corps d'une requête à 4,5 Mo ; le navigateur réduit la photo avant l'envoi.
const MAX_SIZE = 4 * 1024 * 1024;

const targetSchema = z.object({ rewardId: idSchema, kind: z.enum(["winner", "loser"]) });
const FIELD = { winner: "winnerPhotoUrl", loser: "loserPhotoUrl" } as const;

/** Réservé à l'ADMIN, et uniquement depuis le site lui-même (protection CSRF). */
async function guard() {
  if (!(await isSameOrigin())) return { error: NextResponse.json({ error: "Origine refusée." }, { status: 403 }) };
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") return { error: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  return { admin: user };
}

/** Ajoute ou remplace la photo du Joueur du mois (`winner`) ou du porteur du dossard (`loser`). */
export async function POST(req: Request) {
  const g = await guard();
  if (g.error) return g.error;
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "Stockage des photos non configuré (BLOB_READ_WRITE_TOKEN)." }, { status: 503 });
  }
  const form = await req.formData().catch(() => null);
  const target = targetSchema.safeParse({ rewardId: form?.get("rewardId"), kind: form?.get("kind") });
  if (!target.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const reward = await prisma.monthlyReward.findUnique({ where: { id: target.data.rewardId } });
  if (!reward) return NextResponse.json({ error: "Mois introuvable." }, { status: 404 });

  const image = await readUploadedImage(form?.get("file"), MAX_SIZE);
  if (!image.ok) return NextResponse.json({ error: image.error }, { status: image.status });

  const field = FIELD[target.data.kind];
  const blob = await put(
    `months/${reward.month}-${target.data.kind}-${randomBytes(6).toString("hex")}.${image.ext}`,
    image.buf,
    { access: "public", contentType: image.type, addRandomSuffix: false },
  );
  const previous = reward[field];
  await prisma.monthlyReward.update({ where: { id: reward.id }, data: { [field]: blob.url } });
  if (previous) await deleteAvatarBlob(previous);
  await auditLog(g.admin.id, "MONTH_PHOTO_SET", reward.id, { kind: target.data.kind });
  revalidatePath("/monthly");
  revalidatePath("/admin/rewards");
  return NextResponse.json({ url: blob.url });
}

/** Supprime la photo : la carte reprend la photo de profil (ou les initiales). */
export async function DELETE(req: Request) {
  const g = await guard();
  if (g.error) return g.error;
  const url = new URL(req.url);
  const target = targetSchema.safeParse({ rewardId: url.searchParams.get("rewardId"), kind: url.searchParams.get("kind") });
  if (!target.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const reward = await prisma.monthlyReward.findUnique({ where: { id: target.data.rewardId } });
  if (!reward) return NextResponse.json({ error: "Mois introuvable." }, { status: 404 });
  const field = FIELD[target.data.kind];
  if (reward[field]) {
    await prisma.monthlyReward.update({ where: { id: reward.id }, data: { [field]: null } });
    await deleteAvatarBlob(reward[field]!);
    await auditLog(g.admin.id, "MONTH_PHOTO_REMOVE", reward.id, { kind: target.data.kind });
  }
  revalidatePath("/monthly");
  revalidatePath("/admin/rewards");
  return NextResponse.json({ ok: true });
}
