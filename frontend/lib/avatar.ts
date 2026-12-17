import type { User } from "@/lib/types";

/** Pixel size of the stored picture: sharp at 2x for the largest display (96px). */
const AVATAR_PX = 192;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

/** Fired on window after the signed-in user's profile changes, so the top bar can update. */
export const USER_UPDATED_EVENT = "nablal:user-updated";

export function announceUserUpdated(user: User) {
  window.dispatchEvent(new CustomEvent<User>(USER_UPDATED_EVENT, { detail: user }));
}

/**
 * Crops an image file to a centred square, shrinks it to AVATAR_PX and returns a JPEG data URL
 * (about 10–20KB), small enough to store on the user record.
 */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("画像ファイルを選択してください。");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("画像ファイルが大きすぎます（15MBまで）。");
  }

  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error("この画像は読み込めませんでした。JPEG・PNG 形式の画像をお試しください。");
    }

    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const size = Math.min(AVATAR_PX, side);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("画像を処理できませんでした。");

    // White behind transparent PNGs, since JPEG has no transparency.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}
