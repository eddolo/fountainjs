import { expandedXMLName as expanded, qualifiedWordAttribute } from './xml-names';
import type { XMLElement } from './xml-types';

const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';


function one(parent: XMLElement | undefined, namespace: string, name: string): XMLElement | undefined {
  const matches = parent?.children.filter((item): item is XMLElement => typeof item !== 'string' && expanded(item) === `${namespace}|${name}`) ?? [];
  if (matches.length > 1) throw new Error(`Ambiguous Word theme element ${name}.`);
  return matches[0];
}
function wordAttribute(element: XMLElement | undefined, name: string): string | undefined {
  return element && qualifiedWordAttribute(element, name);
}

const WORD_COLOR_SLOTS = new Map([
  ['dark1', 'dk1'], ['light1', 'lt1'], ['dark2', 'dk2'], ['light2', 'lt2'],
  ...Array.from({ length: 6 }, (_, index) => {
    const name = `accent${index + 1}`;
    return [name, name] as const;
  }),
  ['hyperlink', 'hlink'], ['followedHyperlink', 'folHlink'],
]);
const MAPPED_COLOR_SLOTS = new Map([
  ['background1', ['bg1', 'light1']], ['text1', ['t1', 'dark1']],
  ['background2', ['bg2', 'light2']], ['text2', ['t2', 'dark2']],
  ...Array.from({ length: 6 }, (_, index): [string, string[]] => {
    const number = index + 1;
    return [`accent${number}`, [`accent${number}`, `accent${number}`]];
  }),
  ['hyperlink', ['hyperlink', 'hyperlink']], ['followedHyperlink', ['followedHyperlink', 'followedHyperlink']],
]);
export const WORD_HIGHLIGHTS: Readonly<Record<string, string>> = {
  black: '#000000', blue: '#0000ff', cyan: '#00ffff', green: '#00ff00', magenta: '#ff00ff',
  red: '#ff0000', yellow: '#ffff00', white: '#ffffff', darkBlue: '#000080', darkCyan: '#008080',
  darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', lightGray: '#c0c0c0',
  darkGray: '#808080',
};

export const WORD_RUN_THEME_COLOR_ATTRIBUTES = ['themeColor', 'themeTint', 'themeShade'] as const;
export const WORD_FILL_THEME_COLOR_ATTRIBUTES = ['themeFill', 'themeFillTint', 'themeFillShade'] as const;
export type WordThemeColorResolver = (element: XMLElement, target?: 'fill') => string | undefined;

/** A Word tint/shade changes the HSL lightness at a constant hue and saturation. */
function shadeThemeColor(rgb: string, amount: number, tint: boolean): string {
  const channels = rgb.match(/../g)!.map(channel => Number.parseInt(channel, 16));
  const lightness = (Math.min(...channels) + Math.max(...channels)) / 2;
  const light = tint ? 255 - (255 - lightness) * amount : lightness * amount;
  const chromaRange = Math.min(lightness, 255 - lightness);
  const scale = chromaRange ? Math.min(light, 255 - light) / chromaRange : 0;
  return channels.map(channel => Math.round(light + (channel - lightness) * scale)
    .toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function readWordThemeColors(document: XMLElement, settings?: XMLElement): WordThemeColorResolver {
  const scheme = one(one(one(document, DRAWING_NS, 'theme'), DRAWING_NS, 'themeElements'), DRAWING_NS, 'clrScheme');
  const mapping = one(one(settings, WORD_NS, 'settings'), WORD_NS, 'clrSchemeMapping');
  const palette = new Map<string, string>();
  for (const [token, name] of WORD_COLOR_SLOTS) {
    const colors = one(scheme, DRAWING_NS, name)?.children.filter((item): item is XMLElement => typeof item !== 'string');
    if (colors?.length !== 1) continue;
    const color = colors[0]!;
    if (color.children.some(item => typeof item !== 'string')) continue;
    const kind = expanded(color);
    const attribute = kind === `${DRAWING_NS}|srgbClr` ? 'val' : kind === `${DRAWING_NS}|sysClr` ? 'lastClr' : undefined;
    const rgb = attribute && Object.hasOwn(color.attrs, attribute) ? color.attrs[attribute] : undefined;
    if (rgb && /^[\da-f]{6}$/iu.test(rgb)) palette.set(token, rgb.toUpperCase());
  }
  return (element, target) => {
    const [themeAttribute, tintAttribute, shadeAttribute] = target === 'fill' ? WORD_FILL_THEME_COLOR_ATTRIBUTES : WORD_RUN_THEME_COLOR_ATTRIBUTES;
    const token = wordAttribute(element, themeAttribute);
    if (!token) return;
    const alias = MAPPED_COLOR_SLOTS.get(token);
    const rgb = palette.get(alias ? wordAttribute(mapping, alias[0]!) ?? alias[1]! : token);
    if (!rgb) return;
    const tint = wordAttribute(element, tintAttribute), shade = wordAttribute(element, shadeAttribute);
    const modifier = tint ?? shade;
    if (modifier === undefined) return rgb;
    if (/^[\da-f]{2}$/iu.test(modifier)) return shadeThemeColor(rgb, Number.parseInt(modifier, 16) / 255, tint !== undefined);
  };
}

export type ThemeFontResult = { readonly name: string } | { readonly reason: 'unknown-theme-font' | 'missing-theme-font' | 'language-dependent-theme-font' };

/** Resolve the declared theme language, not the script of each text character.
 * Intl supplies BCP-47 likely subtags without a host-default locale or network.
 * Unknown/invalid languages stay unresolved. This is not a font loader.
 */
export function readWordThemeFonts(document: XMLElement, settings?: XMLElement) {
  const theme = one(document, DRAWING_NS, 'theme');
  if (!theme || document.children.filter(item => typeof item !== 'string').length !== 1) throw new Error('Invalid Word theme root.');
  const scheme = one(one(theme, DRAWING_NS, 'themeElements'), DRAWING_NS, 'fontScheme');
  const language = one(one(settings, WORD_NS, 'settings'), WORD_NS, 'themeFontLang');
  const languages = { latin: wordAttribute(language, 'val'), ea: wordAttribute(language, 'eastAsia'), cs: wordAttribute(language, 'bidi') };
  const scripts: Record<string, string | undefined> = {};
  for (const [region, tag] of Object.entries(languages)) {
    if (tag === undefined || tag.length > 128) continue;
    try {
      const locale = new Intl.Locale(tag);
      if ((!locale.language || locale.language === 'und') && !locale.script) continue;
      const script = locale.maximize().script;
      // DrawingML uses Hang for Korean's composite Kore script.
      scripts[region] = script === 'Kore' ? 'Hang' : script;
    } catch { /* Invalid tags or unavailable Intl must not abort an import. */ }
  }
  const groups = new Map<string, Readonly<Record<string, string | undefined>>>();
  for (const kind of ['major', 'minor']) {
    const group = one(scheme, DRAWING_NS, `${kind}Font`);
    const values: Record<string, string | undefined> = Object.create(null);
    for (const region of ['latin', 'ea', 'cs']) {
      const element = one(group, DRAWING_NS, region);
      // DrawingML typeface is unqualified. A foreign x:typeface is not a face.
      values[region] = element && Object.hasOwn(element.attrs, 'typeface') ? element.attrs.typeface : undefined;
    }
    for (const element of group?.children ?? []) {
      if (typeof element === 'string' || expanded(element) !== `${DRAWING_NS}|font`) continue;
      const script = Object.hasOwn(element.attrs, 'script') ? element.attrs.script : undefined;
      if (!script || !/^[A-Z][a-z]{3}$/.test(script)) continue;
      if (Object.hasOwn(values, script)) throw new Error(`Ambiguous Word theme script ${script}.`);
      values[script] = Object.hasOwn(element.attrs, 'typeface') ? element.attrs.typeface : undefined;
    }
    groups.set(kind, Object.freeze(values));
  }
  return Object.freeze({
    resolve(token: string): ThemeFontResult {
      const match = /^(major|minor)(Ascii|HAnsi|EastAsia|Bidi)$/.exec(token);
      if (!match) return Object.freeze({ reason: 'unknown-theme-font' });
      const region = match[2] === 'EastAsia' ? 'ea' : match[2] === 'Bidi' ? 'cs' : 'latin';
      const script = scripts[region];
      if (languages[region] !== undefined && !script) return Object.freeze({ reason: 'language-dependent-theme-font' });
      const fonts = groups.get(match[1]!)!;
      const name = script && Object.hasOwn(fonts, script) ? fonts[script] : fonts[region];
      return name ? Object.freeze({ name }) : Object.freeze({ reason: 'missing-theme-font' });
    },
  });
}
