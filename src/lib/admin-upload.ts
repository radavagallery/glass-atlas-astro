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

export async function uploadAssetToR2(
  file: File,
  token: string,
  folder = "items"
): Promise<UploadedAsset> {
  const safeFolder = normalizeR2Folder(folder, "items");
  const form = new FormData();
  form.append("file", file);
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
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);

  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Nepodarilo sa inicializovať canvas.");
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", quality)
  );

  if (!blob) {
    throw new Error("Nepodarilo sa vyexportovať WebP náhľad.");
  }

  const baseName = file.name.replace(/\.[^.]+$/, "") || "thumb";
  return new File([blob], `${baseName}-thumb.webp`, { type: "image/webp" });
}

export async function convertImageToWebp(
  file: File,
  maxWidth = 1600,
  quality = 0.85,
  suffix = "uv"
): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);

  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", quality)
  );

  if (!blob) return file;

  const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
  return new File([blob], `${baseName}-${suffix}.webp`, { type: "image/webp" });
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
  const thumbFile = await createWebpThumbnail(originalFile, 400, 0.78);
  const baseFolder = buildItemBaseFolder(slug, variantSlug);

  const mainFolder = baseFolder ? `${baseFolder}/main` : "items";
  const thumbsFolder = baseFolder ? `${baseFolder}/thumbs` : "thumbs";

  const [originalUpload, thumbUpload] = await Promise.all([
    uploadAssetToR2(originalFile, token, mainFolder),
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