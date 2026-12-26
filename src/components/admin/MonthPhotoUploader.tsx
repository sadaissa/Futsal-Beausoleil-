"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Alert";

const MAX_SIDE = 1600; // pixels : largement suffisant pour l'affichage, et léger à envoyer

/** Réduit une photo de téléphone (souvent 3 à 8 Mo) en JPEG avant l'envoi. */
async function downscale(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    return file; // format non lisible par le navigateur : le serveur tranchera
  }
}

/** Photo du Joueur du mois ou du porteur du dossard, ajoutée par l'ADMIN. */
export function MonthPhotoUploader({
  rewardId,
  kind,
  label,
  photoUrl,
}: {
  rewardId: string;
  kind: "winner" | "loser";
  label: string;
  photoUrl: string | null;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("rewardId", rewardId);
      body.append("kind", kind);
      body.append("file", await downscale(file), "photo.jpg");
      const res = await fetch("/api/admin/month-photo", { method: "POST", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Échec de l'envoi.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Échec de l'envoi.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    if (!window.confirm("Supprimer cette photo ?")) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/month-photo?rewardId=${encodeURIComponent(rewardId)}&kind=${kind}`, {
      method: "DELETE",
    });
    if (!res.ok) setError("Suppression impossible.");
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="flex items-center gap-3">
      {photoUrl ? (
        <Image src={photoUrl} alt={label} width={56} height={56} className="h-14 w-14 rounded-xl object-cover" />
      ) : (
        <span className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-white/20 text-xl">
          📷
        </span>
      )}
      <div className="space-y-1">
        <div className="text-xs font-semibold text-white/60">{label}</div>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" variant="outline" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Envoi…" : photoUrl ? "Changer" : "Ajouter une photo"}
          </Button>
          {photoUrl && (
            <Button type="button" variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy} onClick={remove}>
              Supprimer
            </Button>
          )}
        </div>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </div>
  );
}
