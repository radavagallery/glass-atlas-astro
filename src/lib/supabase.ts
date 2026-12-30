const SUPABASE_URL = "https://trtlhglkdukllkqumlqp.supabase.co/rest/v1";
const SUPABASE_KEY = "sb_publishable_JF3Jge3Y6u1EDvAkwIHg3Q_wkkgEFN6";

const supabaseHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

const asArray = <T = any>(val: unknown): T[] => (Array.isArray(val) ? val : []);

const safeFetchArray = async (path: string): Promise<any[]> => {
  try {
    const res = await fetch(`${SUPABASE_URL}/${path}`, { headers: supabaseHeaders });
    if (!res.ok) return [];
    return asArray(await res.json());
  } catch {
    return [];
  }
};

export function groupItemsBySeries(items: any[]) {
  const groups = new Map<string, any[]>();

  for (const item of items || []) {
    const key =
      (item.series_id && `id:${String(item.series_id)}`) ||
      (item.series_slug && `slug:${String(item.series_slug)}`) ||
      (item.series && `name:${String(item.series).trim().toLowerCase()}`) ||
      `item:${String(item.id)}`;

    const list = groups.get(key) || [];
    list.push(item);
    groups.set(key, list);
  }

  return Array.from(groups.values()).map((groupItems) => {
    const primary = groupItems[0];
    return {
      ...primary,
      seriesItems: groupItems,
      seriesCount: groupItems.length,
    };
  });
}

export async function loadAllGlassData() {
  const [
    itemsRes,
    variantsRes,
    designersRes,
    glassworksRes,
    cataloguesRes,
    pagesRes,
    pageItemsRes,
    seriesRaw,
  ] = await Promise.all([
    fetch(`${SUPABASE_URL}/items?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/item_variants?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/designers?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/glassworks?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/catalogues?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/catalogue_pages?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/catalogue_page_items?select=*`, { headers: supabaseHeaders }),
    safeFetchArray("series?select=*"),
  ]);

  if (!itemsRes.ok) {
    throw new Error(`Supabase error: ${itemsRes.status} ${await itemsRes.text()}`);
  }

  const [
    itemsRaw,
    variantsRaw,
    designersRaw,
    glassworksRaw,
    cataloguesRaw,
    pagesRaw,
    pageItemsRaw,
  ] = (
    await Promise.all([
      itemsRes.json(),
      variantsRes.json(),
      designersRes.json(),
      glassworksRes.json(),
      cataloguesRes.json(),
      pagesRes.json(),
      pageItemsRes.json(),
    ])
  ).map(asArray);

  const designerById = new Map(designersRaw.map((d: any) => [String(d.id), d.name]));
  const glassworkById = new Map(glassworksRaw.map((g: any) => [String(g.id), g.name]));
  const seriesById = new Map(seriesRaw.map((s: any) => [String(s.id), s]));

  const variantsByItemId = new Map<string, any[]>();
  for (const v of variantsRaw) {
    if (!v?.item_id) continue;
    const key = String(v.item_id);
    const list = variantsByItemId.get(key) || [];
    list.push(v);
    variantsByItemId.set(key, list);
  }

  const items = itemsRaw.map((item: any) => {
    const itemVariants = (variantsByItemId.get(String(item.id)) || [])
      .slice()
      .sort((a: any, b: any) => (a?.sort_order ?? 0) - (b?.sort_order ?? 0));
    const mainVar = itemVariants[0] || {};
    const seriesObj = item.series_id ? seriesById.get(String(item.series_id)) : null;

    return {
      id: item.id,
      model_code: item.model_code || "",
      series_id: item.series_id || null,
      series: seriesObj?.name || item.series || "",
      series_slug: seriesObj?.slug || "",
      author: designerById.get(String(item.designer_id)) || "",
      glassworks: glassworkById.get(String(item.glasswork_id)) || "",
      shape: item.category || "",
      year: item.year_period || "",
      note: item.note || { sk: "", en: "", cs: "" },
      image: mainVar.image_url || "",
      thumbImage: mainVar.thumb_url || mainVar.image_url || "",
      color: mainVar.color || "",
      height_cm: mainVar.height_cm ?? null,
      dimensions: mainVar.dimensions || "",
      uvReactive: Boolean(mainVar.uv_reactive),
      uvImage: mainVar.uv_image_url || "",
      uvNote: mainVar.uv_note || "",
      bottomImage: mainVar.bottom_image_url || "",
      variants: itemVariants.slice(1),
      allVariants: itemVariants,
    };
  });

  return {
    items,
    variants: variantsRaw,
    series: seriesRaw,
    designers: designersRaw,
    glassworks: glassworksRaw,
    catalogues: cataloguesRaw,
    pages: pagesRaw,
    pageItems: pageItemsRaw,
  };
}