import { arrayBufferToBase64 } from "obsidian";
import { inkFrame, paintInk, type ExamAnswerImage, type InkStroke } from "@decks/core";

/** Longest edge kept for a photo from outside the vault, as the app keeps them. */
const PHOTO_MAX_EDGE_PX = 1600;

/** Decode a photo, shrink it to the cap and re-encode it as JPEG, like the app's photos. */
export async function photoAsJpeg(file: File): Promise<ArrayBuffer> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, PHOTO_MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale))
    );
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    return await blob.arrayBuffer();
  } finally {
    bitmap.close();
  }
}

/** A picture handed in as an exam answer, shrunk like any other photo that is sent. */
export async function pictureAnswer(file: File): Promise<ExamAnswerImage> {
  return { mimeType: "image/jpeg", dataBase64: arrayBufferToBase64(await photoAsJpeg(file)) };
}

/** The first picture among dropped or pasted files. */
export function firstPicture(data: Pick<DataTransfer, "files"> | null): File | null {
  return Array.from(data?.files ?? []).find((file) => file.type.startsWith("image/")) ?? null;
}

/** The drawing as a base64 PNG in dark ink on white; empty when it cannot be made. */
export function encodeDrawing(strokes: readonly InkStroke[]): string {
  const frame = inkFrame(strokes);
  const canvas = activeDocument.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!frame || !ctx) return "";
  canvas.width = frame.width;
  canvas.height = frame.height;
  paintInk(ctx, strokes, frame);
  const url = canvas.toDataURL("image/png");
  return url.startsWith("data:image/png") ? url.slice(url.indexOf(",") + 1) : "";
}
