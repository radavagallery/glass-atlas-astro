import heic2any from "heic2any";

export interface UploadedAsset {
  key: string;
  url: string;
}

export function normalizeR2Folder(raw: string, fallback = "items"): string {
  const cleaned = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9/_-]/g, "-")
    .replace(/\/{2,}/g, "/")
    .replace(/\.{2,}/g, "")
    .replace(/^\/+|\/+$/g, "");
  return cleaned || fallback;
}

function isHeicFile(file: File): boolean {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const type = (file.type || "").toLowerCase();
  return (
    ext === "heic" ||
    ext === "heif" ||
    type === "image/heic" ||
    type === "image/heif"
  );
}

async function renderCanvasToWebp(
  source: ImageBitmap | HTMLImageElement,
  width: number,
  height: number,
  quality: number,
  fileName: string
): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Nepodarilo sa inicializovať canvas.");
  }

  ctx.drawImage(source, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", quality)
  );

  if (!blob) {
    throw new Error("Nepodarilo sa vyexportovať WebP obrázok.");
  }

  return new File([blob], fileName, { type: "image/webp" });
}

async function decodeImageSource(file: File): Promise<{
  source: ImageBitmap;
  width: number;
  height: number;
}> {
  if (isHeicFile(file)) {
    const converted = await heic2any({
      blob: file,
      toType: "image/jpeg",
      quality: 0.92,
    });
    const jpegBlob = Array.isArray(converted) ? converted[0] : converted;
    if (!(jpegBlob instanceof Blob) || jpegBlob.size === 0) {
      throw new Error("HEIC konverzia zlyhala.");
    }
    const bitmap = await createImageBitmap(jpegBlob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height };
  }

  const bitmap = await createImageBitmap(file);
  return { source: bitmap, width: bitmap.width, height: bitmap.height };
}

export async function normalizeImageForUpload(
  file: File,
  maxWidth = 2000,
  quality = 0.88
): Promise<File> {
  const baseName = file.name.replace(/\.[^.]+$/, "") || "image";

  if (!isHeicFile(file) && file.type === "image/webp") {
    return file;
  }

  const { source, width, height } = await decodeImageSource(file);
  try {
    const scale = Math.min(1, maxWidth / width);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    return await renderCanvasToWebp(
      source,
      targetW,
      targetH,
      quality,
      `${baseName}.webp`
    );
  } finally {
    source.close();
  }
}

export async function uploadAssetToR2(
  file: File,
  token: string,
  folder = "items"
): Promise<UploadedAsset> {
  const safeFolder = normalizeR2Folder(folder, "items");
  const normalizedFile = await normalizeImageForUpload(file);

  const form = new FormData();
  form.append("file", normalizedFile);
  form.append("folder", safeFolder);

  const res = await fetch("/api/upload-image", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Upload zlyhal (${res.status}): ${text}`);
  }

  return (await res.json()) as UploadedAsset;
}

export async function createWebpThumbnail(
  file: File,
  maxWidth = 400,
  quality = 0.78
): Promise<File> {
  const { source, width, height } = await decodeImageSource(file);
  try {
    const scale = Math.min(1, maxWidth / width);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const baseName = file.name.replace(/\.[^.]+$/, "") || "thumb";
    return await renderCanvasToWebp(
      source,
      targetW,
      targetH,
      quality,
      `${baseName}-thumb.webp`
    );
  } finally {
    source.close();
  }
}

export async function convertImageToWebp(
  file: File,
  maxWidth = 1600,
  quality = 0.85,
  suffix = "uv"
): Promise<File> {
  const { source, width, height } = await decodeImageSource(file);
  try {
    const scale = Math.min(1, maxWidth / width);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    return await renderCanvasToWebp(
      source,
      targetW,
      targetH,
      quality,
      `${baseName}-${suffix}.webp`
    );
  } finally {
    source.close();
  }
}

function buildItemBaseFolder(slug = "", variantSlug = ""): string {
  const cleanSlug = normalizeR2Folder(slug, "");
  const cleanVariant = normalizeR2Folder(variantSlug, "");
  if (!cleanSlug) return "";
  return cleanVariant
    ? `items/${cleanSlug}/variants/${cleanVariant}`
    : `items/${cleanSlug}`;
}

export async function uploadItemPhotos(
  originalFile: File,
  token: string,
  slug = "",
  variantSlug = ""
): Promise<{ imageUrl: string; thumbUrl: string }> {
  const [mainFile, thumbFile] = await Promise.all([
    normalizeImageForUpload(originalFile, 2000, 0.88),
    createWebpThumbnail(originalFile, 400, 0.78),
  ]);

  const baseFolder = buildItemBaseFolder(slug, variantSlug);
  const mainFolder = baseFolder ? `${baseFolder}/main` : "items";
  const thumbsFolder = baseFolder ? `${baseFolder}/thumbs` : "thumbs";

  const [originalUpload, thumbUpload] = await Promise.all([
    uploadAssetToR2(mainFile, token, mainFolder),
    uploadAssetToR2(thumbFile, token, thumbsFolder),
  ]);

  return {
    imageUrl: originalUpload.url,
    thumbUrl: thumbUpload.url,
  };
}

export async function uploadUvPhotoToR2(
  originalFile: File,
  token: string,
  slug = "",
  variantSlug = ""
): Promise<UploadedAsset> {
  const webpFile = await convertImageToWebp(originalFile, 1600, 0.85, "uv");
  const baseFolder = buildItemBaseFolder(slug, variantSlug);
  const uvFolder = baseFolder ? `${baseFolder}/uv` : "uv";
  return uploadAssetToR2(webpFile, token, uvFolder);
}