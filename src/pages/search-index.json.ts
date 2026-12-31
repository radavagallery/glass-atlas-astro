import type { APIRoute } from 'astro';
import { loadAllGlassData } from '../lib/supabase';

export const GET: APIRoute = async () => {
  const { items } = await loadAllGlassData();

  const payload = items.map((item: any) => ({
    id: item.id,
    href: `/sklo/${item.id}/`,
    author: item.author || '',
    author_en: item.author_en || item.designer_en || '',
    author_cs: item.author_cs || item.designer_cs || '',
    title: item.title || item.name || '',
    title_en: item.title_en || item.name_en || '',
    title_cs: item.title_cs || item.name_cs || '',
    model_code: item.model_code || '',
    glassworks: item.glassworks || '',
    glassworks_en: item.glassworks_en || '',
    glassworks_cs: item.glassworks_cs || '',
    color: item.color || item.color_group || '',
    color_en: item.color_en || '',
    color_cs: item.color_cs || '',
    year: item.year || '',
    thumbImage: item.thumbImage || item.image || '',
  }));

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};