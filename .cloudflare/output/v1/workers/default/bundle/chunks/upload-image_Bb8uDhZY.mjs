globalThis.process ??= {};
globalThis.process.env ??= {};
import { t as __exportAll } from "./rolldown-runtime_DXqygftL.mjs";
import { env } from "cloudflare:workers";
// src/pages/api/upload-image.ts
var upload_image_exports = /* @__PURE__ */ __exportAll({
	OPTIONS: () => OPTIONS,
	POST: () => POST,
	prerender: () => false
});
var ALLOWED_EXTENSIONS = /* @__PURE__ */ new Set([
	"jpg",
	"jpeg",
	"png",
	"webp",
	"avif",
	"gif"
]);
var MAX_FILE_BYTES = 0xf00000;
var jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
	status,
	headers: {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store"
	}
});
var getRuntimeEnv = (locals) => {
	const fromLocals = locals?.runtime?.env;
	if (fromLocals && typeof fromLocals === "object") return fromLocals;
	return env ?? {};
};
var getEnvValue = (runtimeEnv, key) => {
	const fromRuntime = runtimeEnv[key];
	if (typeof fromRuntime === "string" && fromRuntime.length > 0) return fromRuntime;
	const fromMeta = Object.assign({
		"ASSETS_PREFIX": void 0,
		"BASE_URL": "/",
		"DEV": false,
		"MODE": "production",
		"PROD": true,
		"SITE": "https://glassatlas.eu",
		"SSR": true
	}, {
		ADMIN_UPLOAD_TOKEN: "nieco_dlhe_a_nahodne_napriklad_9f8a7b6c5d4e3f2a1b",
		R2_BUCKET: "glassatlas-photos",
		R2_PUBLIC_BASE: "https://pub-3ed96407615d4f848f9fb236d5cbfc6c.r2.dev",
		OS: "Windows_NT",
		PUBLIC: "C:\\Users\\Public"
	})?.[key];
	if (typeof fromMeta === "string" && fromMeta.length > 0) return fromMeta;
	if (typeof process !== "undefined" && typeof process.env?.[key] === "string") return process.env[key] ?? "";
	return "";
};
var sanitizeFolder = (raw) => {
	return raw.replace(/[^a-zA-Z0-9/_-]/g, "").replace(/\.{2,}/g, "").replace(/^\/+|\/+$/g, "") || "items";
};
var isValidBearerToken = (authHeader, secret) => {
	if (!secret || !authHeader.startsWith("Bearer ")) return false;
	const provided = authHeader.slice(7);
	if (provided.length !== secret.length) return false;
	let diff = 0;
	for (let i = 0; i < secret.length; i++) diff |= provided.charCodeAt(i) ^ secret.charCodeAt(i);
	return diff === 0;
};
var OPTIONS = async () => new Response(null, {
	status: 204,
	headers: {
		"Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Authorization, Content-Type"
	}
});
var POST = async ({ request, locals }) => {
	const runtimeEnv = getRuntimeEnv(locals);
	const secret = getEnvValue(runtimeEnv, "ADMIN_UPLOAD_TOKEN");
	if (!isValidBearerToken(request.headers.get("authorization") || "", secret)) return jsonResponse({ error: "Unauthorized" }, 401);
	let formData;
	try {
		formData = await request.formData();
	} catch {
		return jsonResponse({ error: "Invalid multipart form data" }, 400);
	}
	const file = formData.get("file");
	if (!(file instanceof File) || file.size === 0) return jsonResponse({ error: "Missing or empty file" }, 400);
	if (file.size > MAX_FILE_BYTES) return jsonResponse({ error: "File too large (max 15 MB)" }, 413);
	const rawExt = (file.name.split(".").pop() || "webp").toLowerCase();
	const ext = rawExt === "jpeg" ? "jpg" : rawExt;
	if (!ALLOWED_EXTENSIONS.has(ext)) return jsonResponse({ error: "Unsupported image format" }, 415);
	const bucket = runtimeEnv.R2_BUCKET;
	const publicBase = getEnvValue(runtimeEnv, "R2_PUBLIC_BASE").replace(/\/+$/, "");
	if (!bucket || typeof bucket.put !== "function" || !publicBase) return jsonResponse({ error: "Missing R2_BUCKET binding or R2_PUBLIC_BASE" }, 500);
	const key = `${sanitizeFolder(String(formData.get("folder") || "items"))}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
	const body = new Uint8Array(await file.arrayBuffer());
	try {
		await bucket.put(key, body, { httpMetadata: {
			contentType: file.type || `image/${ext === "jpg" ? "jpeg" : ext}`,
			cacheControl: "public, max-age=31536000, immutable"
		} });
	} catch (err) {
		return jsonResponse({
			error: "R2 upload failed",
			detail: err instanceof Error ? err.message : String(err)
		}, 502);
	}
	return jsonResponse({
		key,
		url: `${publicBase}/${key}`
	});
};
// \0virtual:astro:page:src/pages/api/upload-image@_@ts
var page = () => upload_image_exports;
export { page };

//# sourceMappingURL=upload-image_Bb8uDhZY.mjs.map