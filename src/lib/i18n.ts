export type Lang = 'sk' | 'en' | 'cs';

export const UI_TEXT: Record<Lang, Record<string, string>> = {
  sk: {
    backToCatalog: '← Späť na katalóg',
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
    designers: 'Dizajnéri',
    footerNote: 'Informačný a porovnávací archív československého skla.',
  },
  en: {
    backToCatalog: '← Back to catalog',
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
    periodCatalogs: 'Period catalogs',
    designers: 'Designers',
    footerNote: 'Informational and comparison archive of Czechoslovak glass.',
  },
  cs: {
    backToCatalog: '← Zpět na katalog',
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
    designers: 'Designéři',
    footerNote: 'Informační a porovnávací archiv československého skla.',
  },
};

export function pickLocalizedNote(
  note: any,
  lang: Lang = 'sk'
): string {
  if (!note) return '';
  if (typeof note === 'string') return note;
  return note[lang] || note.sk || note.en || note.cs || '';
}