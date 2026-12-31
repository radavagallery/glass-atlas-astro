export type Lang = 'sk' | 'en' | 'cs';

export const UI_TEXT: Record<Lang, Record<string, string>> = {
  sk: {
    backToCatalog: '← Späť na katalóg',
    backToCatalogues: '← Späť na katalógy',
    home: 'Domov',
    archive: 'Archív',
    pattern: 'Vzor',
    year: 'Rok',
    color: 'Farba',
    height: 'Výška',
    dimensions: 'Rozmery',
    series: 'Séria',
    detail: 'Detail >',
    searchPlaceholder: 'Hľadať autora, vzor, skláreň...',
    uvReactive: 'UV reaktívne sklo',
    myPhoto: 'Moja fotka',
    catalog: 'Katalóg',
    periodCatalogs: 'Dobové katalógy',
    periodCatalogsDesc: 'Vyber skláreň alebo edíciu a zobrazia sa všetky jej ročníky a vydania.',
    noCatalogues: 'Zatiaľ nie sú pridané žiadne katalógy.',
    noCover: 'Bez obálky',
    scanRef: 'Referencia v katalógovom skene',
    designers: 'Dizajnéri',
    footerNote: 'Informačný a porovnávací archív československého skla.',
  },
  en: {
    backToCatalog: '← Back to catalog',
    backToCatalogues: '← Back to catalogs',
    home: 'Home',
    archive: 'Archive',
    pattern: 'Pattern',
    year: 'Year',
    color: 'Color',
    height: 'Height',
    dimensions: 'Dimensions',
    series: 'Series',
    detail: 'Detail >',
    searchPlaceholder: 'Search author, pattern, glassworks...',
    uvReactive: 'UV reactive glass',
    myPhoto: 'My photo',
    catalog: 'Catalog',
    periodCatalogs: 'Historical catalogs',
    periodCatalogsDesc: 'Select a glassworks or edition to view all its years and releases.',
    noCatalogues: 'No catalogs have been added yet.',
    noCover: 'No cover',
    scanRef: 'Catalog scan reference',
    designers: 'Designers',
    footerNote: 'Informational and comparison archive of Czechoslovak glass.',
  },
  cs: {
    backToCatalog: '← Zpět na katalog',
    backToCatalogues: '← Zpět na katalogy',
    home: 'Domů',
    archive: 'Archiv',
    pattern: 'Vzor',
    year: 'Rok',
    color: 'Barva',
    height: 'Výška',
    dimensions: 'Rozměry',
    series: 'Série',
    detail: 'Detail >',
    searchPlaceholder: 'Hledat autora, vzor, sklárnu...',
    uvReactive: 'UV reaktivní sklo',
    myPhoto: 'Moje fotka',
    catalog: 'Katalog',
    periodCatalogs: 'Dobové katalogy',
    periodCatalogsDesc: 'Vyberte sklárnu nebo edici a zobrazí se všechny její ročníky a vydání.',
    noCatalogues: 'Zatím nejsou přidány žádné katalogy.',
    noCover: 'Bez obálky',
    scanRef: 'Reference v katalogovém skenu',
    designers: 'Designéři',
    footerNote: 'Informační a porovnávací archiv československého skla.',
  },
};

export function pluralizeCatalog(count: number, lang: Lang = 'sk'): string {
  const n = Math.abs(Number(count) || 0);
  if (lang === 'en') return n === 1 ? 'catalog' : 'catalogs';
  if (lang === 'cs') {
    if (n === 1) return 'katalog';
    if (n >= 2 && n <= 4) return 'katalogy';
    return 'katalogů';
  }
  if (n === 1) return 'katalóg';
  if (n >= 2 && n <= 4) return 'katalógy';
  return 'katalógov';
}

export function pluralizeGroup(count: number, lang: Lang = 'sk'): string {
  const n = Math.abs(Number(count) || 0);
  if (lang === 'en') return n === 1 ? 'group' : 'groups';
  if (lang === 'cs') {
    if (n === 1) return 'skupina';
    if (n >= 2 && n <= 4) return 'skupiny';
    return 'skupin';
  }
  if (n === 1) return 'skupina';
  if (n >= 2 && n <= 4) return 'skupiny';
  return 'skupín';
}

export function pickLocalizedNote(
  note: any,
  lang: Lang = 'sk'
): string {
  if (!note) return '';
  if (typeof note === 'string') return note;
  return note[lang] || note.sk || note.en || note.cs || '';
}