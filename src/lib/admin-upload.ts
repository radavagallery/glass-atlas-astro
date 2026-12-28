export interface UploadedAsset {
  key: string;
  url: string;
}

export async function uploadAssetToR2(
  file: File,
  token: string,
  folder: "items" | "thumbs" = "items"
): Promise<UploadedAsset> {
  const form = new FormData();
  form.append("file", file);
  form.append("folder", folder);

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

export async function uploadItemPhotos(
  originalFile: File,
  token: string
): Promise<{ imageUrl: string; thumbUrl: string }> {
  const thumbFile = await createWebpThumbnail(originalFile, 400, 0.78);

  const [originalUpload, thumbUpload] = await Promise.all([
    uploadAssetToR2(originalFile, token, "items"),
    uploadAssetToR2(thumbFile, token, "thumbs"),
  ]);

  return {
    imageUrl: originalUpload.url,
    thumbUrl: thumbUpload.url,
  };
}