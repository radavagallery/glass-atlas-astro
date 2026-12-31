import type { APIRoute } from "astro";
import { env as cfEnv } from "cloudflare:workers";

export const prerender = false;

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "avif", "gif"]);
const HEIC_EXTENSIONS = new Set(["heic", "heif"]);
const MAX_FILE_BYTES = 15 * 1024 * 1024;

type RuntimeEnv = Record<string, unknown> & {
  R2_BUCKET?: R2Bucket;
  ADMIN_UPLOAD_TOKEN?: string;
  R2_PUBLIC_BASE?: string;
};

type UploadKind =
  | "catalogue-cover"
  | "catalogue-page"
  | "item-day"
  | "item-uv"
  | "item-bottom"
  | "generic";

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

const getRuntimeEnv = (): RuntimeEnv =>
  (cfEnv as RuntimeEnv | undefined) ?? ({} as RuntimeEnv);

const getEnvValue = (runtimeEnv: RuntimeEnv, key: string): string => {
  const fromRuntime = runtimeEnv[key];
  if (typeof fromRuntime === "string" && fromRuntime.length > 0) {
    return fromRuntime;
  }
  const fromMeta = (import.meta.env as Record<string, string | undefined> | undefined)?.[key];
  if (typeof fromMeta === "string" && fromMeta.length > 0) {
    return fromMeta;
  }
  if (typeof process !== "undefined" && typeof process.env?.[key] === "string") {
    return process.env[key] ?? "";
  }
  return "";
};

const slugPart = (raw: unknown, fallback: string): string => {
  const cleaned = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
};

const sanitizeFolder = (raw: string): string => {
  const parts = raw
    .split("/")
    .map((segment) => slugPart(segment, ""))
    .filter(Boolean);
  return parts.join("/") || "items";
};

const resolveKind = (rawKind: string, folder: string): UploadKind => {
  const normalized = rawKind.trim().toLowerCase();
  if (
    normalized === "catalogue-cover" ||
    normalized === "catalogue-page" ||
    normalized === "item-day" ||
    normalized === "item-uv" ||
    normalized === "item-bottom"
  ) {
    return normalized;
  }
  if (folder.includes("catalogue") || folder.includes("katalog")) {
    return folder.includes("page") || folder.includes("stran") ? "catalogue-page" : "catalogue-cover";
  }
  return "generic";
};

const buildObjectKey = (formData: FormData, ext: string): string => {
  const stamp = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const rawFolder = String(formData.get("folder") || "");
  const folder = sanitizeFolder(rawFolder);
  const kind = resolveKind(String(formData.get("kind") || ""), folder);

  const series = slugPart(formData.get("series") || formData.get("group"), "ostatne");
  const catalogueSlug = slugPart(
    formData.get("catalogueSlug") || formData.get("catalogue_slug") || formData.get("catalogue"),
    "katalog"
  );
  const itemSlug = slugPart(
    formData.get("itemSlug") || formData.get("item_slug") || formData.get("itemId") || formData.get("item_id"),
    "predmet"
  );
  const pageNumber = slugPart(
    formData.get("pageNumber") || formData.get("page_number") || formData.get("page"),
    "1"
  );

  if (kind === "catalogue-cover") {
    return `catalogues/${series}/${catalogueSlug}/cover-${stamp}.${ext}`;
  }

  if (kind === "catalogue-page") {
    return `catalogues/${series}/${catalogueSlug}/pages/strana-${pageNumber}-${stamp}.${ext}`;
  }

  if (kind === "item-day" || kind === "item-uv" || kind === "item-bottom") {
    const slot = kind === "item-uv" ? "uv" : kind === "item-bottom" ? "bottom" : "day";
    return `items/${series}/${itemSlug}/${slot}-${stamp}.${ext}`;
  }

  const baseName = slugPart(formData.get("filePrefix") || formData.get("variant"), "img");
  return `${folder}/${baseName}-${stamp}.${ext}`;
};

const resolveContentType = (file: File, ext: string): string => {
  if (file.type && file.type !== "application/octet-stream") {
    return file.type;
  }
  switch (ext) {
    case "jpg":
      return "image/jpeg";
    case "svg":
      return "image/svg+xml";
    default:
      return `image/${ext}`;
  }
};

const isValidBearerToken = (authHeader: string, secret: string): boolean => {
  if (!secret || !authHeader.startsWith("Bearer ")) return false;
  const provided = authHeader.slice(7);
  if (provided.length !== secret.length) return false;

  let diff = 0;
  for (let i = 0; i < secret.length; i++) {
    diff |= provided.charCodeAt(i) ^ secret.charCodeAt(i);
  }
  return diff === 0;
};

export const OPTIONS: APIRoute = async () =>
  new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    },
  });

export const POST: APIRoute = async ({ request }) => {
  const runtimeEnv = getRuntimeEnv();
  const secret = getEnvValue(runtimeEnv, "ADMIN_UPLOAD_TOKEN");
  const authHeader = request.headers.get("authorization") || "";

  if (!isValidBearerToken(authHeader, secret)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonResponse({ error: "Invalid multipart form data" }, 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return jsonResponse({ error: "Missing or empty file" }, 400);
  }

  if (file.size > MAX_FILE_BYTES) {
    return jsonResponse({ error: "File too large (max 15 MB)" }, 413);
  }

  const rawExt = (file.name.split(".").pop() || "webp").toLowerCase();
  const ext = rawExt === "jpeg" ? "jpg" : rawExt;

  if (HEIC_EXTENSIONS.has(ext)) {
    return jsonResponse(
      {
        error: "HEIC/HEIF must be converted to WebP or JPEG before upload",
        code: "HEIC_CONVERSION_REQUIRED",
      },
      415
    );
  }

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return jsonResponse({ error: "Unsupported image format" }, 415);
  }

  const bucket = runtimeEnv.R2_BUCKET;
  const publicBase = getEnvValue(runtimeEnv, "R2_PUBLIC_BASE").replace(/\/+$/, "");

  if (!bucket || typeof bucket.put !== "function" || !publicBase) {
    return jsonResponse(
      { error: "Missing R2_BUCKET binding or R2_PUBLIC_BASE" },
      500
    );
  }

  const key = buildObjectKey(formData, ext);
  const body = new Uint8Array(await file.arrayBuffer());
  const contentType = resolveContentType(file, ext);

  try {
    await bucket.put(key, body, {
      httpMetadata: {
        contentType,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: "R2 upload failed", detail }, 502);
  }

  return jsonResponse({
    key,
    url: `${publicBase}/${key}`,
  });
};