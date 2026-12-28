import type { APIRoute } from "astro";
import { env as cfEnv } from "cloudflare:workers";

export const prerender = false;

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "avif", "gif"]);
const MAX_FILE_BYTES = 15 * 1024 * 1024;

type RuntimeEnv = Record<string, unknown> & {
  R2_BUCKET?: R2Bucket;
  ADMIN_UPLOAD_TOKEN?: string;
  R2_PUBLIC_BASE?: string;
};

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

const getRuntimeEnv = (locals: unknown): RuntimeEnv => {
  const fromLocals = (locals as { runtime?: { env?: RuntimeEnv } } | undefined)
    ?.runtime?.env;
  if (fromLocals && typeof fromLocals === "object") {
    return fromLocals;
  }
  return (cfEnv as RuntimeEnv | undefined) ?? ({} as RuntimeEnv);
};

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

const sanitizeFolder = (raw: string): string => {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9/_-]/g, "")
    .replace(/\.{2,}/g, "")
    .replace(/^\/+|\/+$/g, "");
  return cleaned || "items";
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

export const POST: APIRoute = async ({ request, locals }) => {
  const runtimeEnv = getRuntimeEnv(locals);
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

  const folder = sanitizeFolder(String(formData.get("folder") || "items"));
  const key = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const body = new Uint8Array(await file.arrayBuffer());

  try {
    await bucket.put(key, body, {
      httpMetadata: {
        contentType: file.type || `image/${ext === "jpg" ? "jpeg" : ext}`,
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