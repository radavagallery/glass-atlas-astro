import type { APIRoute } from 'astro';

export const prerender = false;

export const GET: APIRoute = async ({ url, locals, cookies }) => {
  const env = (locals as any)?.runtime?.env || import.meta.env;
  const ADMIN_TOKEN = env.SUBMISSIONS_ADMIN_TOKEN || env.ADMIN_PASSWORD;
  const R2_QUARANTINE = env.R2_QUARANTINE;

  if (!ADMIN_TOKEN || !R2_QUARANTINE) {
    return new Response('Not configured', { status: 500 });
  }

  const token = cookies.get('ga_sub_admin_auth')?.value || '';
  if (token !== ADMIN_TOKEN) {
    return new Response('Unauthorized', { status: 401 });
  }

  const key = String(url.searchParams.get('key') || '').trim();
  if (!key || !key.startsWith('pending/')) {
    return new Response('Invalid key', { status: 400 });
  }

  const obj = await R2_QUARANTINE.get(key);
  if (!obj) {
    return new Response('Not found', { status: 404 });
  }

  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType || 'image/webp',
      'Cache-Control': 'private, max-age=300',
    },
  });
};