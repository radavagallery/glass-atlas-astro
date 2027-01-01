import type { APIRoute } from 'astro';

export const prerender = false;

type Lang = 'sk' | 'en' | 'cs';
type Action = 'approve' | 'approve_anon' | 'approve_custom_credit' | 'reject';

function buildCreditText(lang: Lang, rawName: string): string {
  const name = rawName.trim().slice(0, 80);
  if (name) {
    if (lang === 'en') return `Photo courtesy of ${name}. Thank you for contributing to the archive.`;
    if (lang === 'cs') return `Foto: ${name} · Děkujeme za doplnění do archivu.`;
    return `Foto: ${name} · Ďakujeme za doplnenie do archívu.`;
  }
  if (lang === 'en') return 'Photo from a visitor · Thank you for contributing to the archive.';
  if (lang === 'cs') return 'Foto od návštěvníka · Děkujeme za doplnění do archivu.';
  return 'Foto od návštevníka · Ďakujeme za doplnenie do archívu.';
}

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function mergeReviewNote(existingNote: string | null | undefined, incomingNote: string | null): string | null {
  const cleanExisting = String(existingNote || '').trim();
  const cleanIncoming = String(incomingNote || '').trim();

  if (!cleanIncoming) return cleanExisting || null;
  if (!cleanExisting) return cleanIncoming.slice(0, 500);
  if (cleanExisting.includes(cleanIncoming)) return cleanExisting.slice(0, 500);
  return `${cleanExisting} | review=${cleanIncoming}`.slice(0, 1000);
}

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  const env = (locals as any)?.runtime?.env || import.meta.env;

  const allowedTokens = [
    env.SUBMISSIONS_ADMIN_TOKEN,
    env.ADMIN_REVIEW_TOKEN,
    env.ADMIN_PASSWORD,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  const authHeader = request.headers.get('authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookieToken = String(cookies.get('ga_sub_admin_auth')?.value || '').trim();

  const isAuthorized =
    allowedTokens.length > 0 &&
    ((bearerToken && allowedTokens.includes(bearerToken)) ||
      (cookieToken && allowedTokens.includes(cookieToken)));

  if (!isAuthorized) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const body = await request.json().catch(() => null);
  const id = String(body?.id || '').trim();
  const action = String(body?.action || '') as Action;
  const reviewNoteInput = String(body?.review_note || '').trim().slice(0, 300) || null;
  const customCredit = String(body?.custom_credit || '').trim().slice(0, 60);

  if (!id || !['approve', 'approve_anon', 'approve_custom_credit', 'reject'].includes(action)) {
    return json({ error: 'Invalid payload' }, 400);
  }

  const SUPABASE_URL = env.SUPABASE_URL;
  const SUPABASE_SERVICE_KEY = env.SUPABASE_SERVICE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const R2_QUARANTINE = env.R2_QUARANTINE;
  const R2_BUCKET = env.R2_BUCKET;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY || !R2_QUARANTINE || !R2_BUCKET) {
    return json({ error: 'Missing bindings' }, 500);
  }

  const sbHeaders = {
    apikey: SUPABASE_SERVICE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
    'Content-Type': 'application/json',
  };

  const getRes = await fetch(
    `${SUPABASE_URL}/rest/v1/photo_submissions?id=eq.${encodeURIComponent(id)}&select=*&limit=1`,
    { headers: sbHeaders }
  );
  if (!getRes.ok) return json({ error: 'Failed to load submission' }, 500);

  const rows = await getRes.json();
  const sub = Array.isArray(rows) ? rows[0] : null;
  if (!sub) return json({ error: 'Not found' }, 404);

  const now = new Date().toISOString();
  const lang: Lang =
    sub.submission_lang === 'en' || sub.submission_lang === 'cs' ? sub.submission_lang : 'sk';
  const mergedNote = mergeReviewNote(sub.review_note, reviewNoteInput);

  if (action === 'reject') {
    if (sub.r2_temp_key) {
      await R2_QUARANTINE.delete(sub.r2_temp_key).catch(() => {});
    }

    const rejectRes = await fetch(
      `${SUPABASE_URL}/rest/v1/photo_submissions?id=eq.${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: sbHeaders,
        body: JSON.stringify({
          status: 'rejected',
          review_note: mergedNote,
          reviewed_at: now,
        }),
      }
    );

    if (!rejectRes.ok) return json({ error: 'DB update failed' }, 500);
    return json({ ok: true, status: 'rejected' });
  }

  // Presun z karantény do verejného bucketu
  const tempKey = String(sub.r2_temp_key || '').trim();
  const existingFinalKey = String(sub.r2_final_key || '').trim();
  let finalKey = existingFinalKey;

  if (tempKey) {
    const obj = await R2_QUARANTINE.get(tempKey);
    if (!obj) return json({ error: 'Quarantine object missing' }, 404);

    const safeTargetType = String(sub.target_type || 'general').replace(/[^a-z0-9_-]/gi, '');
    finalKey = `submissions/${safeTargetType || 'general'}/${sub.id}.webp`;

    await R2_BUCKET.put(finalKey, await obj.arrayBuffer(), {
      httpMetadata: { contentType: 'image/webp' },
    });
    await R2_QUARANTINE.delete(tempKey).catch(() => {});
  } else if (!finalKey) {
    return json({ error: 'Missing R2 key' }, 400);
  }

  let creditName: string | null = sub.credit_name ?? null;
  let creditDisplayText: string = sub.credit_display_text || buildCreditText(lang, '');
  let creditFlagged = Boolean(sub.credit_flagged);

  if (action === 'approve_anon') {
    creditName = null;
    creditFlagged = true;
    creditDisplayText = buildCreditText(lang, '');
  } else if (action === 'approve_custom_credit') {
    creditName = customCredit || null;
    creditFlagged = false;
    creditDisplayText = buildCreditText(lang, customCredit || '');
  }

  const patchRes = await fetch(
    `${SUPABASE_URL}/rest/v1/photo_submissions?id=eq.${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: sbHeaders,
      body: JSON.stringify({
        status: 'approved',
        r2_final_key: finalKey,
        credit_name: creditName,
        credit_display_text: creditDisplayText,
        credit_flagged: creditFlagged,
        credit_reviewed_at: now,
        review_note: mergedNote,
        reviewed_at: now,
      }),
    }
  );

  if (!patchRes.ok) return json({ error: 'DB update failed' }, 500);

  return json({
    ok: true,
    status: 'approved',
    r2_final_key: finalKey,
    credit_display_text: creditDisplayText,
  });
};