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

  const designerById = Object.fromEntries(designersRaw.map((d: any) => [d.id, d.name]));
  const glassworkById = Object.fromEntries(glassworksRaw.map((g: any) => [g.id, g.name]));
  const seriesById = new Map(seriesRaw.map((s: any) => [s.id, s]));

  const items = itemsRaw.map((item: any) => {
    const itemVariants = variantsRaw
      .filter((v: any) => v.item_id === item.id)
      .sort((a: any, b: any) => (a?.sort_order ?? 0) - (b?.sort_order ?? 0));
    const mainVar = itemVariants[0] || {};
    const seriesObj = item.series_id ? seriesById.get(item.series_id) : null;

    return {
      id: item.id,
      model_code: item.model_code || "",
      series_id: item.series_id || null,
      series: seriesObj?.name || item.series || "",
      series_slug: seriesObj?.slug || "",
      author: designerById[item.designer_id] || "",
      glassworks: glassworkById[item.glasswork_id] || "",
      shape: item.category || "",
      year: item.year_period || "",
      note: item.note || { sk: "", en: "", cs: "" },
      image: mainVar.image_url || "",
      thumbImage: mainVar.thumb_url || mainVar.image_url || "",
      color: mainVar.color || "",
      height_cm: mainVar.height_cm || null,
      dimensions: mainVar.dimensions || "",
      uvReactive: mainVar.uv_reactive || false,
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