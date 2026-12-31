const SUPABASE_URL = "https://trtlhglkdukllkqumlqp.supabase.co/rest/v1";
const SUPABASE_KEY = "sb_publishable_JF3Jge3Y6u1EDvAkwIHg3Q_wkkgEFN6";
const R2_PUBLIC_BASE = ""; // napr. "https://pub-xxxx.r2.dev" ak chceš dopĺňať IMG_0795.jpg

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

export function normalizeDesignerKey(name: string): string {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const toSlug = (val: unknown) => normalizeDesignerKey(String(val || ""));

const resolveMediaUrl = (raw: unknown): string => {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/^https?:\/\//i.test(val) || val.startsWith("/")) return val;
  if (R2_PUBLIC_BASE) return `${R2_PUBLIC_BASE.replace(/\/+$/, "")}/${val.replace(/^\/+/, "")}`;
  return "";
};

const inferSeriesName = (cat: any): string => {
  const raw =
    cat?.series ||
    cat?.group_name ||
    cat?.groupName ||
    cat?.collection ||
    cat?.glasswork ||
    cat?.glassworkName ||
    "";
  const trimmed = String(raw).trim();
  if (trimmed) return trimmed;

  const title = String(cat?.title || cat?.name || "").trim();
  const match = title.match(/^([A-Za-zÀ-ž-]+(?:\s+[A-Za-zÀ-ž-]+)?)\s+(?:\d{4}|vydanie|katal[oó]g)/i);
  return match ? match[1].trim() : title || "Ostatné";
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

export function buildCatalogues(data: {
  catalogues?: any[];
  pages?: any[];
  pageItems?: any[];
  items?: any[];
}) {
  const catalogues = asArray(data?.catalogues);
  const pages = asArray(data?.pages);
  const pageItems = asArray(data?.pageItems);
  const items = asArray(data?.items);

  const itemById = new Map(items.map((it: any) => [String(it?.id), it]));

  const pagesByCatalogue = new Map<string, any[]>();
  for (const p of pages) {
    const catId = String(p?.catalogue_id ?? p?.catalog_id ?? "");
    if (!catId) continue;
    const list = pagesByCatalogue.get(catId) || [];
    list.push(p);
    pagesByCatalogue.set(catId, list);
  }

  const itemsByPage = new Map<string, any[]>();
  for (const pi of pageItems) {
    const pageId = String(pi?.page_id ?? pi?.catalogue_page_id ?? "");
    if (!pageId) continue;
    const linkedItem = itemById.get(String(pi?.item_id ?? "")) || null;
    const list = itemsByPage.get(pageId) || [];
    list.push({ ...pi, item: linkedItem });
    itemsByPage.set(pageId, list);
  }

  return catalogues.map((cat: any) => {
    const catId = String(cat?.id ?? "");
    const title = String(cat?.title || cat?.name || "Katalóg");
    const year = cat?.year ? String(cat.year).trim() : "";
    const seriesName = inferSeriesName(cat);
    const seriesSlug = toSlug(seriesName) || "ostatne";

    const catPages = (pagesByCatalogue.get(catId) || [])
      .slice()
      .sort(
        (a: any, b: any) =>
          Number(a?.page_number ?? a?.number ?? a?.sort_order ?? 0) -
          Number(b?.page_number ?? b?.number ?? b?.sort_order ?? 0)
      )
      .map((p: any) => ({
        ...p,
        pageNumber: p?.page_number ?? p?.number ?? p?.sort_order ?? "",
        imageUrl: resolveMediaUrl(p?.image_url || p?.thumb_url || p?.url || ""),
        entries: itemsByPage.get(String(p?.id ?? "")) || [],
      }));

    const coverUrl =
      resolveMediaUrl(cat?.cover_image_url || cat?.cover_url || cat?.image_url) ||
      catPages[0]?.imageUrl ||
      resolveMediaUrl(catPages[0]?.entries?.[0]?.item?.thumbImage) ||
      resolveMediaUrl(catPages[0]?.entries?.[0]?.item?.image) ||
      "";

    const totalEntries = catPages.reduce((sum: number, p: any) => sum + p.entries.length, 0);

    // Slug ročníka sa skladá primárne z aktuálneho názvu + roka (napr. skrdlovice-1976)
    const rawSlug = String(cat?.slug || "").trim();
    const nameYearSlug = year ? toSlug(`${title}-${year}`) : "";
    const safeSlug =
      rawSlug && toSlug(rawSlug) !== seriesSlug
        ? toSlug(rawSlug)
        : nameYearSlug || toSlug(catId) || toSlug(`${title}-vydanie`);

    return {
      ...cat,
      id: catId,
      series: seriesName,
      seriesSlug,
      year,
      slug: safeSlug,
      title,
      coverUrl,
      pages: catPages,
      pageCount: catPages.length,
      totalEntries,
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
    designerBiosRaw,
  ] = await Promise.all([
    fetch(`${SUPABASE_URL}/items?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/item_variants?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/designers?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/glassworks?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/catalogues?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/catalogue_pages?select=*`, { headers: supabaseHeaders }),
    fetch(`${SUPABASE_URL}/catalogue_page_items?select=*`, { headers: supabaseHeaders }),
    safeFetchArray("series?select=*"),
    safeFetchArray("designer_bios?select=*"),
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

  const bioByKey = new Map<string, any>();
  for (const b of designerBiosRaw) {
    const keys = [
      normalizeDesignerKey(b?.author_key || ""),
      normalizeDesignerKey(b?.author_name || ""),
    ].filter(Boolean);
    for (const k of keys) bioByKey.set(k, b);
  }

  const designers = designersRaw.map((d: any) => {
    const slugKey = normalizeDesignerKey(d.slug || "");
    const nameKey = normalizeDesignerKey(d.name || "");
    const extBio = bioByKey.get(slugKey) || bioByKey.get(nameKey) || null;

    const bioSk = String(extBio?.bio_sk || "").trim();
    const bioEn = String(extBio?.bio_en || "").trim();
    const bioCs = String(extBio?.bio_cs || "").trim();

    return {
      ...d,
      slug: d.slug || nameKey,
      years: String(extBio?.years || d.years || "").trim(),
      bio_sk: bioSk,
      bio_en: bioEn,
      bio_cs: bioCs,
      bio: {
        sk: bioSk,
        en: bioEn,
        cs: bioCs,
      },
    };
  });

  const designerObjById = new Map<string, any>(
    designers.map((d: any) => [String(d.id), d])
  );
  const designerById = new Map<string, string>(
    designers.map((d: any) => [String(d.id), d.name])
  );
  const designerByKey = new Map<string, any>(
    designers.map((d: any) => [normalizeDesignerKey(d.slug || d.name || ""), d])
  );
  const glassworkById = new Map<string, string>(
    glassworksRaw.map((g: any) => [String(g.id), g.name])
  );
  const seriesById = new Map<string, any>(
    seriesRaw.map((s: any) => [String(s.id), s])
  );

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
    const designerObj = designerObjById.get(String(item.designer_id));

    return {
      id: item.id,
      model_code: item.model_code || "",
      series_id: item.series_id || null,
      series: seriesObj?.name || item.series || "",
      series_slug: seriesObj?.slug || "",
      author: designerById.get(String(item.designer_id)) || "",
      author_bio: {
        sk: designerObj?.bio_sk || "",
        en: designerObj?.bio_en || "",
        cs: designerObj?.bio_cs || "",
        years: designerObj?.years || "",
      },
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
    designers,
    designerByKey,
    designerBios: designerBiosRaw,
    glassworks: glassworksRaw,
    catalogues: cataloguesRaw,
    pages: pagesRaw,
    pageItems: pageItemsRaw,
  };
}