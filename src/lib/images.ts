import "server-only";

export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Vérifie la signature binaire du fichier (on ne se fie pas au type déclaré par le navigateur). */
export function sniffImage(buf: Buffer): string | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

/** Lit et valide une image envoyée en multipart (taille maximale, format JPEG / PNG / WebP). */
export async function readUploadedImage(
  file: FormDataEntryValue | null | undefined,
  maxBytes: number,
): Promise<{ ok: true; buf: Buffer; type: string; ext: string } | { ok: false; status: number; error: string }> {
  if (!(file instanceof File)) return { ok: false, status: 400, error: "Aucun fichier reçu." };
  if (file.size > maxBytes) {
    return { ok: false, status: 413, error: `Image trop lourde (${Math.round(maxBytes / 1024 / 1024)} Mo maximum).` };
  }
  const buf = Buffer.from(await file.arrayBuffer());
  const type = sniffImage(buf);
  if (!type) return { ok: false, status: 415, error: "Formats acceptés : JPEG, PNG ou WebP." };
  return { ok: true, buf, type, ext: IMAGE_TYPES[type] };
}
