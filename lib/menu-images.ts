import { randomUUID } from "node:crypto";
import sharp from "sharp";

export const maximumMenuImageBytes = 3 * 1024 * 1024;
const formats: Record<string, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

export class MenuImageError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export async function optimizeMenuImage(file: File) {
  const format = formats[file.type];
  if (!format || !file.size || file.size > maximumMenuImageBytes) {
    throw new MenuImageError("Choose a JPG, PNG or WebP image up to 3 MB.");
  }
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 16_000_000, failOn: "error" });
    const info = await image.metadata();
    if (info.format !== format || (info.pages ?? 1) > 1) throw new Error("Unsupported image.");
    return await image.autoOrient().resize({ width: 960, height: 960, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 79 }).toBuffer();
  } catch {
    throw new MenuImageError("That file could not be decoded as a supported photo. Try a different image.");
  }
}

export async function saveMenuImage(outlet: string, optimized: Buffer) {
  const key = process.env.SUPABASE_SECRET_KEY;
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://localhost");
  if (!key || origin.protocol !== "https:" || !origin.hostname.endsWith(".supabase.co")) {
    throw new MenuImageError("Food photo storage is temporarily unavailable.", 503);
  }
  const path = outlet + "/" + randomUUID() + ".webp";
  try {
    const response = await fetch(new URL("/storage/v1/object/campus-food-menu/" + path, origin), {
      method: "POST", headers: { apikey: key, "Content-Type": "image/webp", "Cache-Control": "31536000" },
      body: new Uint8Array(optimized), signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Upload rejected.");
  } catch {
    throw new MenuImageError("The photo could not be saved. Try again.", 503);
  }
  return path;
}
