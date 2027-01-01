import type { APIRoute } from 'astro';

export const prerender = false;

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB po WebP konverzii
const CONSENT_VERSION = 'v1-2026-12';

type Lang = 'sk' | 'en' | 'cs';
type TargetType = 'general' | 'missing_slot' | 'variant' | 'catalogue_page';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};

const FORBIDDEN_PATTERNS: RegExp[] = [
  /https?:\/\//i,
  /www\./i,
  /[<>]/,
  /\b(kurv\w*|pic\w*|pica\w*|kokot\w*|jeb\w*|chuj\w*|debil\w*|idiot\w*|kret\w*|zmrd\w*|curak\w*|svin\w*|suka\w*|hovn\w*)\b/i,
  /\b(fuck\w*|shit\w*|bitch\w*|cunt\w*|dick\w*|cock\w*|nigg\w*|fagg\w*|whore\w*|slut\w*)\b/i,
  /\b(nazi\w*|hitler\w*|kkk|spam\w*|admin\w*|moderator\w*|glass\s*atlas)\b/i,
  /(.)\1{5,}/,
];

function foldForFilter(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[013457@$]/g, (ch) => LEET_MAP[ch] ?? ch)
    .replace(/[^a-z0-9\s._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeCreditName(raw: string): { value: string | null; flagged: boolean } {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);

  if (!cleaned) return { value: null, flagged: false };

  const folded = foldForFilter(cleaned);
  if (!folded || folded.length < 2) {
    return { value: null, flagged: true };
  }

  const matched = FORBIDDEN_PATTERNS.some((re) => re.test(cleaned) || re.test(folded));
  if (matched) {
    return { value: null, flagged: true };
  }

  return { value: cleaned, flagged: false };
}

function buildCreditText(lang: Lang, rawName: string): string {
  const name = rawName.trim().slice(0, 60);
  if (name) {
    if (lang === 'en') return `Photo courtesy of ${name}. Thank you for contributing to the archive.`;
    if (lang === 'cs') return `Foto: ${name} · Děkujeme za doplnění do archivu.`;
    return `Foto: ${name} · Ďakujeme za doplnenie do archívu.`;
  }
  if (lang === 'en') return 'Photo from a visitor · Thank you for contributing to the archive.';
  if (lang === 'cs') return 'Foto od návštěvníka · Děkujeme za doplnění do archivu.';
  return 'Foto od návštevníka · Ďakujeme za doplnenie do archívu.';
}

function isValidWebp(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  return (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  );
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function readRuntimeEnv(): Promise<Record<string, any>> {
  let cfEnv: Record<string, any> = {};
  try {
    const cfWorkers = await import('cloudflare:workers');
    if (cfWorkers?.env && typeof cfWorkers.env === 'object') {
      cfEnv = cfWorkers.env as Record<string, any>;
    }
  } catch {
    // Mimo Cloudflare Workers runtime
  }

  const nodeEnv = typeof process !== 'undefined' && process?.env ? process.env : {};

  return {
    ...nodeEnv,
    ...(import.meta.env || {}),
    ...cfEnv,
  };
}

function pickString(env: Record<string, any>, ...keys: string[]): string {
  for (const key of keys) {
    const val = env[key];
    if (typeof val === 'string' && val.trim() !== '') {
      return val.trim();
    }
  }
  return '';
}

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const form = await request.formData();

    // 1. Honeypot proti botom
    if (String(form.get('website') || '').trim() !== '') {
      return json({ ok: true });
    }

    // 2. Povinný súhlas
    const consentAccepted = form.get('consent') === 'true' || form.get('consent') === 'on';
    if (!consentAccepted) {
      return json({ error: 'Consent is required.' }, 400);
    }

    // 3. Validácia metadát
    const rawLang = String(form.get('lang') || 'sk');
    const lang: Lang = rawLang === 'en' || rawLang === 'cs' ? rawLang : 'sk';

    const rawTarget = String(form.get('target_type') || 'general');
    const targetType: TargetType =
      rawTarget === 'missing_slot' ||
      rawTarget === 'variant' ||
      rawTarget === 'catalogue_page' ||
      rawTarget === 'general'
        ? rawTarget
        : 'general';

    const file = form.get('photo');
    if (!(file instanceof File)) {
      return json({ error: 'Photo file is required.' }, 400);
    }
    if (file.size === 0 || file.size > MAX_BYTES) {
      return json({ error: 'File must be between 1 B and 4 MB.' }, 400);
    }

    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!isValidWebp(bytes)) {
      return json({ error: 'Only valid WebP images are accepted.' }, 400);
    }

    // 4. Bindings & secrets (Astro 6 / Cloudflare Workers)
    const env = await readRuntimeEnv();
    const SUPABASE_URL = pickString(env, 'SUPABASE_URL');
    const SUPABASE_SERVICE_KEY = pickString(
      env,
      'SUPABASE_SERVICE_KEY',
      'SUPABASE_SERVICE_ROLE_KEY'
    );
    const R2_QUARANTINE = env.R2_QUARANTINE;

    if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY || !R2_QUARANTINE || typeof R2_QUARANTINE.put !== 'function') {
      return json(
        {
          error: 'Server storage is not configured.',
          missing: {
            SUPABASE_URL: !SUPABASE_URL,
            SUPABASE_SERVICE_KEY: !SUPABASE_SERVICE_KEY,
            R2_QUARANTINE: !R2_QUARANTINE,
          },
        },
        500
      );
    }

    const sbHeaders = {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
    };

    // 5. SHA-256 deduplikácia
    const hash = await sha256Hex(buffer);
    const dupRes = await fetch(
      `${SUPABASE_URL}/rest/v1/photo_submissions?sha256_hash=eq.${hash}&status=in.(pending,approved)&select=id&limit=1`,
      { headers: sbHeaders }
    );
    if (dupRes.ok) {
      const existing = await dupRes.json();
      if (Array.isArray(existing) && existing.length > 0) {
        return json({ error: 'duplicate_photo' }, 409);
      }
    }

    // 6. Upload do R2 karantény
    const id = crypto.randomUUID();
    const ym = new Date().toISOString().slice(0, 7);
    const r2TempKey = `pending/${ym}/${id}.webp`;

    await R2_QUARANTINE.put(r2TempKey, buffer, {
      httpMetadata: { contentType: 'image/webp' },
    });

    // 7. Meno autora návrhu + sanitizácia kreditu + zamrazenie textu
    const designerName =
      String(form.get('designer_name') || '')
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim()
        .slice(0, 80) || null;

    const credit = sanitizeCreditName(String(form.get('credit_name') || ''));
    const creditDisplayText = buildCreditText(lang, credit.value || '');
    const now = new Date().toISOString();

    const rawItemId = String(form.get('item_id') || '').trim();
    const rawPageId = String(form.get('catalogue_page_id') || '').trim();
    const targetPath = String(form.get('target_path') || '').trim().slice(0, 300);
    const rawContext = String(form.get('context_json') || '').trim().slice(0, 500);

    const noteParts: string[] = [];
    if (targetPath) noteParts.push(`path=${targetPath}`);
    if (rawPageId && !UUID_RE.test(rawPageId)) noteParts.push(`legacy_page_id=${rawPageId}`);
    if (rawContext && rawContext !== '{}') noteParts.push(`ctx=${rawContext}`);
    const reviewNote = noteParts.length ? noteParts.join(' | ').slice(0, 1000) : null;

    const heightRaw = form.get('height_cm');
    const heightNum = heightRaw !== null && String(heightRaw).trim() !== '' ? Number(heightRaw) : null;
    const slotRaw = form.get('slot_number');
    const slotNum = slotRaw !== null && String(slotRaw).trim() !== '' ? Number(slotRaw) : null;

    const payload = {
      id,
      target_type: targetType,
      item_id: targetType !== 'general' && UUID_RE.test(rawItemId) ? rawItemId : null,
      catalogue_page_id:
        (targetType === 'missing_slot' || targetType === 'catalogue_page') && UUID_RE.test(rawPageId)
          ? rawPageId
          : null,
      slot_number: targetType === 'missing_slot' && slotNum !== null && Number.isFinite(slotNum) ? slotNum : null,
      designer_name: designerName,
      color_raw: String(form.get('color_raw') || '').trim().slice(0, 80) || null,
      height_cm: heightNum !== null && Number.isFinite(heightNum) ? heightNum : null,
      uv_reactive:
        form.get('uv_reactive') === 'true'
          ? true
          : form.get('uv_reactive') === 'false'
            ? false
            : null,
      review_note: reviewNote,
      r2_temp_key: r2TempKey,
      file_size_bytes: file.size,
      mime_type: 'image/webp',
      sha256_hash: hash,
      submission_lang: lang,
      credit_name: credit.value,
      credit_flagged: credit.flagged,
      credit_display_text: creditDisplayText,
      consent_version: CONSENT_VERSION,
      consented_at: now,
      status: 'pending',
    };

    const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/photo_submissions`, {
      method: 'POST',
      headers: { ...sbHeaders, Prefer: 'return=minimal' },
      body: JSON.stringify(payload),
    });

    if (!insertRes.ok) {
      await R2_QUARANTINE.delete(r2TempKey).catch(() => {});
      const dbErr = await insertRes.text().catch(() => '');
      return json(
        { error: 'Failed to save submission.', detail: dbErr.slice(0, 250) },
        500
      );
    }

    return json({ ok: true, id, credit_flagged: credit.flagged }, 201);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return json({ error: 'Unexpected error.', detail: msg.slice(0, 250) }, 500);
  }
};