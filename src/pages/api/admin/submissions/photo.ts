import type { APIRoute } from 'astro';
import { env as cfEnv } from 'cloudflare:workers';

export const prerender = false;

type R2ObjectLike = {
  body: ReadableStream | ArrayBuffer | null;
  httpMetadata?: {
    contentType?: string;
  };
  writeHttpMetadata?: (headers: Headers) => void;
};

type R2BucketLike = {
  get: (key: string) => Promise<R2ObjectLike | null>;
};

const jsonResponse = (status: number, payload: Record<string, unknown>): Response =>
  new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

const isSafeKey = (key: string): boolean => {
  if (!key || key.length > 512) return false;
  if (key.startsWith('/') || key.includes('..') || key.includes('\\')) return false;
  return /^pending\/\d{4}-\d{2}\/[a-zA-Z0-9._-]+$/.test(key);
};

const getEnvMap = (): Record<string, unknown> => {
  const merged: Record<string, unknown> = {};

  if (typeof import.meta !== 'undefined' && import.meta.env) {
    Object.assign(merged, import.meta.env as Record<string, unknown>);
  }
  if (typeof process !== 'undefined' && process?.env) {
    Object.assign(merged, process.env);
  }
  if (cfEnv && typeof cfEnv === 'object') {
    Object.assign(merged, cfEnv as Record<string, unknown>);
  }

  return merged;
};

const pickString = (envObj: Record<string, unknown>, ...keys: string[]): string => {
  for (const key of keys) {
    const val = envObj[key];
    if (typeof val === 'string' && val.trim() !== '') {
      return val.trim();
    }
  }
  return '';
};

const pickBucket = (envObj: Record<string, unknown>, ...keys: string[]): R2BucketLike | null => {
  for (const key of keys) {
    const candidate = envObj[key];
    if (
      candidate &&
      typeof candidate === 'object' &&
      typeof (candidate as R2BucketLike).get === 'function'
    ) {
      return candidate as R2BucketLike;
    }
  }
  return null;
};

export const GET: APIRoute = async ({ request, cookies }) => {
  try {
    const envObj = getEnvMap();

    const adminToken = pickString(
      envObj,
      'SUBMISSIONS_ADMIN_TOKEN',
      'ADMIN_REVIEW_TOKEN',
      'ADMIN_PASSWORD'
    );

    const cookieToken = String(cookies.get('ga_sub_admin_auth')?.value ?? '').trim();
    const authHeader = String(request.headers.get('authorization') ?? '').trim();
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const headerToken = String(request.headers.get('x-admin-token') ?? '').trim();

    const providedToken = cookieToken || bearerToken || headerToken;
    if (!adminToken || providedToken !== adminToken) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }

    const url = new URL(request.url);
    const key = String(url.searchParams.get('key') ?? '').trim();

    if (!isSafeKey(key)) {
      return jsonResponse(400, { error: 'Invalid key parameter.' });
    }

    const bucket = pickBucket(envObj, 'R2_QUARANTINE');
    if (!bucket) {
      return jsonResponse(500, { error: 'R2_QUARANTINE binding is not available.' });
    }

    const obj = await bucket.get(key);
    if (!obj || !obj.body) {
      return jsonResponse(404, { error: 'Object not found in quarantine.' });
    }

    const headers = new Headers();
    if (typeof obj.writeHttpMetadata === 'function') {
      obj.writeHttpMetadata(headers);
    }
    headers.set('Content-Type', obj.httpMetadata?.contentType || 'image/webp');
    headers.set('Cache-Control', 'private, no-store, max-age=0');
    headers.set('X-Content-Type-Options', 'nosniff');

    return new Response(obj.body, {
      status: 200,
      headers,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse(500, {
      error: 'Unhandled error in photo endpoint.',
      detail: message,
    });
  }
};