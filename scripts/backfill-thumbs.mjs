import 'dotenv/config';
import sharp from 'sharp';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const SUPABASE_URL = process.env.SUPABASE_REST_URL || 'https://trtlhglkdukllkqumlqp.supabase.co/rest/v1';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY; // len lokálne, nie do browsera!
const R2_BUCKET = process.env.R2_BUCKET;
const R2_PUBLIC_BASE = (process.env.R2_PUBLIC_BASE || '').replace(/\/$/, '');
const R2_ENDPOINT = process.env.R2_ENDPOINT;

if (!SUPABASE_KEY || !R2_BUCKET || !R2_PUBLIC_BASE || !R2_ENDPOINT) {
  console.error('Chýba niektorá premenná v .env: SUPABASE_SERVICE_KEY, R2_BUCKET, R2_PUBLIC_BASE, R2_ENDPOINT');
  process.exit(1);
}

const r2 = new S3Client({
  region: 'auto',
  endpoint: R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
});

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
};

const res = await fetch(
  `${SUPABASE_URL}/item_variants?select=id,item_id,image_url&thumb_url=is.null&limit=100`,
  { headers }
);

if (!res.ok) {
  console.error('Chyba pri čítaní item_variants:', res.status, await res.text());
  process.exit(1);
}

const rows = await res.json();
console.log(`Našiel som ${rows.length} variantov bez thumb_url.`);

let done = 0;
for (const row of rows) {
  if (!row.image_url) continue;

  try {
    const imgRes = await fetch(row.image_url);
    if (!imgRes.ok) {
      console.warn(`Preskakujem ${row.id} – nepodarilo sa stiahnuť fotku (${imgRes.status})`);
      continue;
    }

    const inputBuf = Buffer.from(await imgRes.arrayBuffer());
    const thumbBuf = await sharp(inputBuf)
      .resize({ width: 400, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();

    const key = `thumbs/${row.item_id}-${row.id}.webp`;
    await r2.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET,
        Key: key,
        Body: thumbBuf,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );

    const thumbUrl = `${R2_PUBLIC_BASE}/${key}`;
    const patchRes = await fetch(`${SUPABASE_URL}/item_variants?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      headers: { ...headers, Prefer: 'return=minimal' },
      body: JSON.stringify({ thumb_url: thumbUrl }),
    });

    if (!patchRes.ok) {
      console.warn(`Preskakujem zápis DB pre ${row.id}: ${patchRes.status}`);
      continue;
    }

    done++;
    console.log(`[${done}/${rows.length}] OK -> ${key}`);
  } catch (err) {
    console.warn(`Chyba pri ${row.id}:`, err?.message || err);
  }
}

console.log(`Hotovo. Doplnených miniatúr: ${done}.`);