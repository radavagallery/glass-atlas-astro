import type { APIRoute } from 'astro';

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

let cfEnv: Record<string, unknown> = {};
try {
  const cfWorkers = await import('cloudflare:workers');
  if (cfWorkers?.env && typeof cfWorkers.env === 'object') {
    cfEnv = cfWorkers.env as Record<string, unknown>;
  }
} catch {
  // Lokálny režim mimo Cloudflare Workers runtime
}

const nodeEnv: Record<string, unknown> =
  typeof process !== 'undefined' && process?.env ? process.env : {};

const pickString = (localsEnv: Record<string, unknown>, ...keys: string[]): string => {
  for (const key of keys) {
    const val = cfEnv[key] ?? localsEnv[key] ?? import.meta.env?.[key] ?? nodeEnv[key];
    if (typeof val === 'string' && val.trim() !== '') {
      return val.trim();
    }
  }
  return '';
};

const pickBucket = (
  localsEnv: Record<string, unknown>,
  ...keys: string[]
): R2BucketLike | null => {
  for (const key of keys) {
    const candidate = cfEnv[key] ?? localsEnv[key];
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

const isSafeKey = (key: string): boolean => {
  if (!key || key.length > 512) return false;
  if (key.startsWith('/') || key.includes('..') || key.includes('\\')) return false;
  return /^pending\/\d{4}-\d{2}\/[a-zA-Z0-9._-]+$/.test(key);
};

export const GET: APIRoute = async ({ request, cookies, locals }) => {
  const localsRecord = (locals as { runtime?: { env?: Record<string, unknown> } })?.runtime?.env ?? {};

  const adminToken = pickString(
    localsRecord,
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
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const url = new URL(request.url);
  const key = String(url.searchParams.get('key') ?? '').trim();

  if (!isSafeKey(key)) {
    return new Response(JSON.stringify({ error: 'Invalid key parameter.' }), {
      status: 400,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const bucket = pickBucket(localsRecord, 'R2_QUARANTINE');
  if (!bucket) {
    return new Response(
      JSON.stringify({ error: 'R2_QUARANTINE binding is not available.' }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  try {
    const obj = await bucket.get(key);
    if (!obj || !obj.body) {
      return new Response(JSON.stringify({ error: 'Object not found in quarantine.' }), {
        status: 404,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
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
    return new Response(
      JSON.stringify({ error: 'Failed to read object from R2_QUARANTINE.', detail: message }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
};