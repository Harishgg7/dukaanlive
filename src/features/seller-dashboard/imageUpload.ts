"use client";

import { MAX_IMAGE_DATA_URI_BYTES, isSafeImageUrl } from "@/lib/validation";

const MAX_CANVAS_FILE_BYTES = 12 * 1024 * 1024;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("unreadable_image"));
    };
    img.src = objectUrl;
  });
}

/**
 * Resizes and compresses a user-selected raster image on an offscreen `<canvas>`
 * into a JPEG/WebP data URI strictly under `MAX_IMAGE_DATA_URI_BYTES` (250 KB).
 */
export async function compressImageFileToDataUri(
  file: File,
  options?: { maxDimension?: number },
): Promise<
  | { ok: true; dataUrl: string }
  | { ok: false; error: string }
> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
    return {
      ok: false,
      error: "Please choose a PNG, JPEG, or WebP photo.",
    };
  }

  if (file.size > MAX_CANVAS_FILE_BYTES) {
    return {
      ok: false,
      error: "That image file is too large (over 12 MB). Choose a smaller photo.",
    };
  }

  let img: HTMLImageElement;
  try {
    img = await loadImageElement(file);
  } catch {
    return {
      ok: false,
      error: "Could not read that image file. Try another photo.",
    };
  }

  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return { ok: false, error: "Could not read image dimensions." };
  }

  const initialMaxDim = options?.maxDimension ?? 520;
  const dimensionSteps = [initialMaxDim, Math.round(initialMaxDim * 0.72), 320, 220];
  const qualitySteps = [0.82, 0.68, 0.54, 0.4];

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { ok: false, error: "Image resizing is not supported in this browser." };
  }

  for (const maxDim of dimensionSteps) {
    const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const mime of ["image/webp", "image/jpeg"] as const) {
      for (const quality of qualitySteps) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (
          dataUrl.length <= MAX_IMAGE_DATA_URI_BYTES &&
          isSafeImageUrl(dataUrl)
        ) {
          return { ok: true, dataUrl };
        }
      }
    }
  }

  return {
    ok: false,
    error: "Photo could not be compressed under 250 KB. Try a smaller photo or paste an https:// URL.",
  };
}
