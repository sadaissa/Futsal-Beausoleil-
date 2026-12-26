import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isSameOrigin } from "@/lib/guards";
import { deleteAvatarBlob } from "@/lib/blob";
import { readUploadedImage } from "@/lib/images";

export const runtime = "nodejs";

const MAX_SIZE = 2 * 1024 * 1024; // 2 Mo
/** Envoi d'une nouvelle photo de profil vers Vercel Blob. */
export async function POST(req: Request) {
  if (!(await isSameOrigin())) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Non connecté." }, { status: 401 });
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "Stockage des photos non configuré (BLOB_READ_WRITE_TOKEN)." }, { status: 503 });
  }

  const form = await req.formData().catch(() => null);
  const image = await readUploadedImage(form?.get("file"), MAX_SIZE);
  if (!image.ok) return NextResponse.json({ error: image.error }, { status: image.status });

  const blob = await put(`avatars/${user.id}-${randomBytes(6).toString("hex")}.${image.ext}`, image.buf, {
    access: "public",
    contentType: image.type,
    addRandomSuffix: false,
  });
  if (user.avatarUrl) await deleteAvatarBlob(user.avatarUrl);
  await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: blob.url } });
  revalidatePath("/", "layout");
  return NextResponse.json({ url: blob.url });
}

/** Suppression de la photo de profil (retour aux initiales). */
export async function DELETE() {
  if (!(await isSameOrigin())) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Non connecté." }, { status: 401 });
  if (user.avatarUrl) await deleteAvatarBlob(user.avatarUrl);
  await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: null } });
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
