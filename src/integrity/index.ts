import {
  Selection,
  type Editor,
} from '../core';
import { comparePaths, getNodeAtPath } from '../core/transaction/path';

export type InvisibleCharacterKind =
  | 'space'
  | 'no-break-space'
  | 'tab'
  | 'line-feed'
  | 'carriage-return'
  | 'crlf'
  | 'zero-width-space'
  | 'zero-width-non-joiner'
  | 'zero-width-joiner'
  | 'word-joiner'
  | 'byte-order-mark'
  | 'bidi-control'
  | 'soft-hyphen'
  | 'combining-grapheme-joiner'
  | 'unpaired-surrogate'
  | 'control';

export type IntegritySeverity = 'informational' | 'warning';

export interface InvisibleCharacter {
  readonly kind: InvisibleCharacterKind;
  /** UTF-16 string offset, matching Fountain text selections. */
  readonly index: number;
  readonly length: number;
  readonly text: string;
  readonly codePoints: readonly string[];
  readonly name: string;
  readonly marker: string;
  readonly severity: IntegritySeverity;
}

export interface InvisibleScanOptions {
  /** Apply the findings limit to warnings only, skipping informational whitespace. */
  readonly warningsOnly?: boolean;
  readonly spaces?: boolean;
  readonly lineEndings?: boolean;
  readonly tabs?: boolean;
  readonly noBreakSpaces?: boolean;
  readonly zeroWidth?: boolean;
  readonly bidiControls?: boolean;
  readonly softHyphens?: boolean;
  readonly controls?: boolean;
  readonly maxInputLength?: number;
  readonly maxFindings?: number;
}

export interface UnicodeCodePointInspection {
  readonly index: number;
  readonly length: number;
  readonly text: string;
  readonly codePoint: string;
  readonly decimal: number;
  readonly utf8: readonly number[];
  readonly utf8Hex: string;
  readonly invisible?: InvisibleCharacterKind;
  readonly name?: string;
}

export interface LineEndingInspection {
  readonly lf: number;
  readonly crlf: number;
  readonly cr: number;
  readonly mixed: boolean;
}

export type UnicodeNormalizationForm = 'NFC' | 'NFD' | 'NFKC' | 'NFKD';

export interface UnicodeNormalizationInspection {
  readonly supported: boolean;
  readonly currentForms: readonly UnicodeNormalizationForm[];
  readonly differsFrom: readonly UnicodeNormalizationForm[];
}

/** Full scan totals, independent of the retained findings limit. */
export interface TextIntegrityInspection extends TextIntegrityReport {
  readonly invisibleCount: number;
  readonly warningCount: number;
}

export interface TextIntegrityReport {
  readonly text: string;
  readonly utf8: readonly number[];
  readonly utf8Hex: string;
  readonly codePoints: readonly UnicodeCodePointInspection[];
  readonly invisibleCharacters: readonly InvisibleCharacter[];
  readonly lineEndings: LineEndingInspection;
  readonly normalization: UnicodeNormalizationInspection;
  readonly truncated: boolean;
  readonly accessibleSummary: string;
}

export interface TextSanitizationPolicy {
  readonly zeroWidthSpace?: 'remove';
  /** Override the legacy zeroWidthSpace policy for U+180E only. */
  readonly mongolianVowelSeparator?: 'remove' | 'preserve';
  readonly zeroWidthNonJoiner?: 'remove';
  readonly zeroWidthJoiner?: 'remove';
  readonly wordJoiner?: 'remove';
  readonly byteOrderMark?: 'remove';
  readonly bidiControls?: 'remove';
  readonly softHyphen?: 'remove';
  readonly combiningGraphemeJoiner?: 'remove';
  readonly unpairedSurrogate?: 'remove' | 'replacement-character';
  readonly controls?: 'remove';
  readonly noBreakSpace?: 'space';
  readonly tabs?: 'spaces';
  readonly tabSize?: number;
  readonly lineEndings?: 'lf' | 'crlf';
  readonly normalization?: UnicodeNormalizationForm;
}

export interface TextSanitizationEdit {
  readonly kind: InvisibleCharacterKind | 'normalization';
  /** UTF-16 offsets in the original input for character-level edits. */
  readonly from: number;
  readonly to: number;
  readonly before: string;
  readonly after: string;
  readonly reason: string;
}

export interface TextSanitizationPreview {
  readonly source: string;
  readonly result: string;
  readonly changed: boolean;
  readonly policy: Readonly<TextSanitizationPolicy>;
  readonly edits: readonly TextSanitizationEdit[];
  readonly before: TextIntegrityReport;
  readonly after: TextIntegrityReport;
}

export interface SelectionSanitizationPreview extends TextSanitizationPreview {
  /** Present when the selection ends in a different formatted text run. */
  readonly endPath?: readonly number[];
  readonly path: readonly number[];
  readonly from: number;
  readonly to: number;
}

interface CharacterDescriptor {
  readonly kind: InvisibleCharacterKind;
  readonly name: string;
  readonly marker: string;
  readonly severity: IntegritySeverity;
}

function character(kind: InvisibleCharacterKind, name: string, marker: string, severity: IntegritySeverity = 'warning'): CharacterDescriptor {
  return { kind, name, marker, severity };
}

const CHARACTER_DESCRIPTORS: Readonly<Record<number, CharacterDescriptor>> = Object.freeze({
  0x0009: character('tab', 'CHARACTER TABULATION', '→', 'informational'),
  0x000a: character('line-feed', 'LINE FEED', '↵', 'informational'),
  0x000d: character('carriage-return', 'CARRIAGE RETURN', '␍'),
  0x0020: character('space', 'SPACE', '·', 'informational'),
  0x00a0: character('no-break-space', 'NO-BREAK SPACE', '⍽'),
  0x00ad: character('soft-hyphen', 'SOFT HYPHEN', 'SHY'),
  0x034f: character('combining-grapheme-joiner', 'COMBINING GRAPHEME JOINER', 'CGJ'),
  0x061c: character('bidi-control', 'ARABIC LETTER MARK', 'ALM'),
  0x180e: character('zero-width-space', 'MONGOLIAN VOWEL SEPARATOR', 'MVS'),
  0x200b: character('zero-width-space', 'ZERO WIDTH SPACE', 'ZWSP'),
  0x200c: character('zero-width-non-joiner', 'ZERO WIDTH NON-JOINER', 'ZWNJ'),
  0x200d: character('zero-width-joiner', 'ZERO WIDTH JOINER', 'ZWJ'),
  0x200e: character('bidi-control', 'LEFT-TO-RIGHT MARK', 'LRM'),
  0x200f: character('bidi-control', 'RIGHT-TO-LEFT MARK', 'RLM'),
  0x202a: character('bidi-control', 'LEFT-TO-RIGHT EMBEDDING', 'LRE'),
  0x202b: character('bidi-control', 'RIGHT-TO-LEFT EMBEDDING', 'RLE'),
  0x202c: character('bidi-control', 'POP DIRECTIONAL FORMATTING', 'PDF'),
  0x202d: character('bidi-control', 'LEFT-TO-RIGHT OVERRIDE', 'LRO'),
  0x202e: character('bidi-control', 'RIGHT-TO-LEFT OVERRIDE', 'RLO'),
  0x2060: character('word-joiner', 'WORD JOINER', 'WJ'),
  0x2066: character('bidi-control', 'LEFT-TO-RIGHT ISOLATE', 'LRI'),
  0x2067: character('bidi-control', 'RIGHT-TO-LEFT ISOLATE', 'RLI'),
  0x2068: character('bidi-control', 'FIRST STRONG ISOLATE', 'FSI'),
  0x2069: character('bidi-control', 'POP DIRECTIONAL ISOLATE', 'PDI'),
  0xfeff: character('byte-order-mark', 'ZERO WIDTH NO-BREAK SPACE / BYTE ORDER MARK', 'BOM'),
});

const MAXIMUM_INPUT_LENGTH = 5_000_000;
const MAXIMUM_FINDINGS = 50_000;
const MAXIMUM_CODE_POINTS = 100_000;

function boundedInteger(value: number | undefined, fallback: number, minimum: number, maximum: number, name: string): number {
  const selected = value ?? fallback;
  if (!Number.isInteger(selected) || selected < minimum || selected > maximum) {
    throw new RangeError(`${name} must be an integer from ${minimum} to ${maximum}.`);
  }
  return selected;
}

function codePointLabel(value: number): string {
  return `U+${value.toString(16).toUpperCase().padStart(4, '0')}`;
}

function utf8BytesForCodePoint(value: number): readonly number[] {
  // Standard Web UTF-8 encoders replace isolated UTF-16 surrogates with U+FFFD.
  if (value >= 0xd800 && value <= 0xdfff) value = 0xfffd;
  if (value <= 0x7f) return [value];
  if (value <= 0x7ff) return [0xc0 | (value >> 6), 0x80 | (value & 0x3f)];
  if (value <= 0xffff) return [
    0xe0 | (value >> 12),
    0x80 | ((value >> 6) & 0x3f),
    0x80 | (value & 0x3f),
  ];
  return [
    0xf0 | (value >> 18),
    0x80 | ((value >> 12) & 0x3f),
    0x80 | ((value >> 6) & 0x3f),
    0x80 | (value & 0x3f),
  ];
}

function hexBytes(bytes: readonly number[]): string {
  return bytes.map((value) => value.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

function included(descriptor: CharacterDescriptor, options: InvisibleScanOptions): boolean {
  if (options.warningsOnly && descriptor.severity !== 'warning') return false;
  switch (descriptor.kind) {
    case 'space': return options.spaces !== false;
    case 'line-feed': case 'carriage-return': case 'crlf': return options.lineEndings !== false;
    case 'tab': return options.tabs !== false;
    case 'no-break-space': return options.noBreakSpaces !== false;
    case 'zero-width-space': case 'zero-width-non-joiner': case 'zero-width-joiner':
    case 'word-joiner': case 'byte-order-mark': case 'combining-grapheme-joiner':
      return options.zeroWidth !== false;
    case 'bidi-control': return options.bidiControls !== false;
    case 'soft-hyphen': return options.softHyphens !== false;
    case 'unpaired-surrogate':
    case 'control': return options.controls !== false;
  }
}

function controlDescriptor(value: number): CharacterDescriptor | undefined {
  if (value >= 0xd800 && value <= 0xdfff) {
    return { kind: 'unpaired-surrogate', name: 'UNPAIRED UTF-16 SURROGATE', marker: codePointLabel(value), severity: 'warning' };
  }
  if ((value >= 0 && value <= 0x08) || (value >= 0x0b && value <= 0x0c)
    || (value >= 0x0e && value <= 0x1f) || value === 0x7f) {
    return { kind: 'control', name: 'CONTROL CHARACTER', marker: `CTRL ${codePointLabel(value)}`, severity: 'warning' };
  }
  return undefined;
}

function occurrence(
  descriptor: CharacterDescriptor,
  index: number,
  text: string,
  values: readonly number[],
): InvisibleCharacter {
  return Object.freeze({
    ...descriptor,
    index,
    length: text.length,
    text,
    codePoints: Object.freeze(values.map(codePointLabel)),
  });
}

/** Finds invisible and integrity-sensitive characters without changing input. */
export function scanInvisibleCharacters(text: string, options: InvisibleScanOptions = {}): readonly InvisibleCharacter[] {
  return scan(text, options, false).findings;
}

const CRLF = character('crlf', 'CARRIAGE RETURN + LINE FEED', 'CRLF', 'informational');

// Standalone scans can stop at the cap. Reports still need accurate totals
// for the whole input, without allocating occurrences beyond the limit.
function scan(text: string, options: InvisibleScanOptions, complete: boolean) {
  if (typeof text !== 'string') throw new TypeError('Integrity scanning requires a string.');
  const maximumLength = boundedInteger(options.maxInputLength, MAXIMUM_INPUT_LENGTH, 1, 50_000_000, 'Maximum input length');
  const maximumFindings = boundedInteger(options.maxFindings, MAXIMUM_FINDINGS, 1, 1_000_000, 'Maximum findings');
  if (text.length > maximumLength) throw new RangeError(`Integrity input exceeds ${maximumLength} UTF-16 code units.`);
  const results: InvisibleCharacter[] = [];
  let count = 0, warnings = 0, lf = 0, crlf = 0, cr = 0;
  for (let index = 0; index < text.length && (complete || count < maximumFindings);) {
    const value = text.codePointAt(index)!;
    const pair = value === 13 && text.charCodeAt(index + 1) === 10;
    if (pair) crlf++;
    else if (value === 13) cr++;
    else if (value === 10) lf++;
    const descriptor = pair ? CRLF : CHARACTER_DESCRIPTORS[value] ?? controlDescriptor(value);
    const length = pair || value > 0xffff ? 2 : 1;
    if (descriptor && included(descriptor, options)) {
      count++;
      if (descriptor.severity === 'warning') warnings++;
      if (count <= maximumFindings) {
        results.push(occurrence(descriptor, index, text.slice(index, index + length), pair ? [13, 10] : [value]));
      }
    }
    index += length;
  }
  const mixed = Number(lf > 0) + Number(crlf > 0) + Number(cr > 0) > 1;
  return { findings: Object.freeze(results), count, warnings, maximumFindings,
    endings: Object.freeze({ lf, crlf, cr, mixed }) };
}

function normalization(text: string): UnicodeNormalizationInspection {
  if (typeof text.normalize !== 'function') {
    return Object.freeze({ supported: false, currentForms: Object.freeze([]), differsFrom: Object.freeze([]) });
  }
  const forms: UnicodeNormalizationForm[] = ['NFC', 'NFD', 'NFKC', 'NFKD'];
  const currentForms = forms.filter((form) => text.normalize(form) === text);
  return Object.freeze({
    supported: true,
    currentForms: Object.freeze(currentForms),
    differsFrom: Object.freeze(forms.filter((form) => !currentForms.includes(form))),
  });
}

function summary(count: number, warnings: number, endings: LineEndingInspection, normal: UnicodeNormalizationInspection): string {
  const parts = [`${count} invisible character${count === 1 ? '' : 's'} found`, `${warnings} warning${warnings === 1 ? '' : 's'}`];
  if (endings.mixed) parts.push('mixed line endings');
  if (normal.supported && !normal.currentForms.includes('NFC')) parts.push('text is not NFC-normalized');
  return `${parts.join('; ')}.`;
}

/** Returns code points, UTF-8 bytes, invisibles, line endings, and normalization facts. */
export function inspectTextIntegrity(text: string, options: InvisibleScanOptions = {}): TextIntegrityInspection {
  const { findings, count, warnings, maximumFindings, endings } = scan(text, options, true);
  const maximumCodePoints = Math.min(MAXIMUM_CODE_POINTS, maximumFindings);
  const points: UnicodeCodePointInspection[] = [];
  const bytes: number[] = [];
  let totalPoints = 0;
  for (let index = 0; index < text.length;) {
    const value = text.codePointAt(index) as number;
    const character = String.fromCodePoint(value);
    const encoded = utf8BytesForCodePoint(value);
    bytes.push(...encoded);
    if (totalPoints < maximumCodePoints) {
      const descriptor = CHARACTER_DESCRIPTORS[value] ?? controlDescriptor(value);
      points.push(Object.freeze({
        index,
        length: character.length,
        text: character,
        codePoint: codePointLabel(value),
        decimal: value,
        utf8: Object.freeze(encoded),
        utf8Hex: hexBytes(encoded),
        ...(descriptor ? { invisible: descriptor.kind, name: descriptor.name } : {}),
      }));
    }
    totalPoints += 1;
    index += character.length;
  }
  const normal = normalization(text);
  return Object.freeze({
    text,
    utf8: Object.freeze(bytes),
    utf8Hex: hexBytes(bytes),
    codePoints: Object.freeze(points),
    invisibleCharacters: findings,
    lineEndings: endings,
    normalization: normal,
    // The code point limit never exceeds the findings limit.
    truncated: totalPoints > maximumCodePoints,
    invisibleCount: count, warningCount: warnings,
    accessibleSummary: summary(count, warnings, endings, normal),
  });
}

function removal(action?: string): string | undefined {
  return action === 'remove' ? '' : undefined;
}

function sanitizedReplacement(kind: InvisibleCharacterKind, policy: TextSanitizationPolicy, value: number): string | undefined {
  switch (kind) {
    case 'zero-width-space':
      return removal(value === 0x180e ? policy.mongolianVowelSeparator ?? policy.zeroWidthSpace : policy.zeroWidthSpace);
    case 'zero-width-non-joiner': return removal(policy.zeroWidthNonJoiner);
    case 'zero-width-joiner': return removal(policy.zeroWidthJoiner);
    case 'word-joiner': return removal(policy.wordJoiner);
    case 'byte-order-mark': return removal(policy.byteOrderMark);
    case 'bidi-control': return removal(policy.bidiControls);
    case 'soft-hyphen': return removal(policy.softHyphen);
    case 'combining-grapheme-joiner': return removal(policy.combiningGraphemeJoiner);
    case 'unpaired-surrogate':
      return policy.unpairedSurrogate === 'remove'
        ? ''
        : policy.unpairedSurrogate === 'replacement-character' ? '\ufffd' : undefined;
    case 'control': return removal(policy.controls);
    case 'no-break-space': return policy.noBreakSpace === 'space' ? ' ' : undefined;
    case 'tab': return policy.tabs === 'spaces' ? ' '.repeat(boundedInteger(policy.tabSize, 2, 1, 16, 'Tab size')) : undefined;
    default: return undefined;
  }
}

function policySnapshot(policy: TextSanitizationPolicy): Readonly<TextSanitizationPolicy> {
  if (policy.normalization && !['NFC', 'NFD', 'NFKC', 'NFKD'].includes(policy.normalization)) {
    throw new TypeError('Sanitization normalization must be NFC, NFD, NFKC, or NFKD.');
  }
  if (policy.lineEndings && !['lf', 'crlf'].includes(policy.lineEndings)) {
    throw new TypeError('Sanitization lineEndings must be lf or crlf.');
  }
  if (policy.tabs === 'spaces') boundedInteger(policy.tabSize, 2, 1, 16, 'Tab size');
  return Object.freeze({ ...policy });
}

/** Builds an immutable, non-applying sanitizer preview from explicit choices. */
export function previewTextSanitization(text: string, supplied: TextSanitizationPolicy): TextSanitizationPreview {
  if (!supplied || typeof supplied !== 'object') throw new TypeError('Sanitization requires an explicit policy object.');
  const policy = policySnapshot(supplied);
  const edits: TextSanitizationEdit[] = [];
  const result = clean(text, policy, edits);
  return Object.freeze({
    source: text, result, changed: result !== text, policy, edits: Object.freeze(edits),
    before: inspectTextIntegrity(text), after: inspectTextIntegrity(result),
  });
}

function clean(text: string, policy: TextSanitizationPolicy, edits?: TextSanitizationEdit[]): string {
  let result = '';
  for (let index = 0; index < text.length;) {
    const isCRLF = text.charCodeAt(index) === 0x0d && text.charCodeAt(index + 1) === 0x0a;
    const value = text.codePointAt(index) as number;
    const character = isCRLF ? '\r\n' : String.fromCodePoint(value);
    const descriptor = isCRLF
      ? CRLF
      : CHARACTER_DESCRIPTORS[value] ?? controlDescriptor(value);
    let replacement = descriptor ? sanitizedReplacement(descriptor.kind, policy, value) : undefined;
    if (policy.lineEndings && descriptor && ['line-feed', 'carriage-return', 'crlf'].includes(descriptor.kind)) {
      replacement = policy.lineEndings === 'lf' ? '\n' : '\r\n';
    }
    const after = replacement ?? character;
    result += after;
    if (after !== character && descriptor) {
      edits?.push(Object.freeze({
        kind: descriptor.kind,
        from: index,
        to: index + character.length,
        before: character,
        after,
        reason: `${descriptor.name}: explicit ${after ? 'replacement' : 'removal'}`,
      }));
    }
    index += character.length;
  }
  if (policy.normalization) {
    const normalized = result.normalize(policy.normalization);
    if (normalized !== result) {
      edits?.push(Object.freeze({
        kind: 'normalization',
        from: 0,
        to: text.length,
        before: result,
        after: normalized,
        reason: `Explicit Unicode ${policy.normalization} normalization`,
      }));
      result = normalized;
    }
  }
  return result;
}

/** Convenience alias; returns a preview/result and never mutates its input. */
export function sanitizeText(text: string, policy: TextSanitizationPolicy): TextSanitizationPreview {
  return previewTextSanitization(text, policy);
}

// Only inspect adjacent text siblings. Walking the selected parent avoids a
// full document traversal and never silently skips an atom or a hard break.
function selectedRuns({ state: { selection, doc } }: Editor) {
  // Select All projects to the outermost text leaves, skipping edge atoms.
  // Accept that projection only when it covers the entire block.
  if (selection.kind === 'all') {
    if (doc.content.length !== 1 || selection.path.length !== 2 || selection.path[1] !== 0
      || selection.endPath[1] !== doc.child(0).content.length - 1) return;
  } else if (selection.kind !== 'text') return;
  const { path, endPath, from, to } = selection;
  const parent = path.slice(0, -1);
  if (comparePaths(parent, endPath.slice(0, -1))) return;
  const block = getNodeAtPath(doc, parent);
  const runs = [], first = path.at(-1)!, last = endPath.at(-1)!;
  for (let i = first; i <= last; i++) {
    const node = block.child(i);
    if (!node.isText) return;
    const text = node.text ?? '';
    const start = i === first ? from : 0;
    const end = i === last ? to : text.length;
    runs.push({ path: [...parent, i], start, end, text: text.slice(start, end) });
  }
  return runs;
}

export function inspectSelectionIntegrity(editor: Editor): TextIntegrityInspection | null {
  const runs = selectedRuns(editor);
  return runs ? inspectTextIntegrity(runs.map(run => run.text).join('')) : null;
}

// Only apply a transformation across formatting if cleaning each run gives
// exactly the same characters as cleaning the whole selection.
function results(texts: string[], preview: TextSanitizationPreview) {
  const parts = texts.length === 1 ? [preview.result] : texts.map(text => clean(text, preview.policy));
  return parts.join('') === preview.result ? parts : null;
}

export function previewSelectionSanitization(
  editor: Editor,
  policy: TextSanitizationPolicy,
): SelectionSanitizationPreview | null {
  const { selection } = editor.state;
  const texts = selectedRuns(editor)?.map(run => run.text);
  if (!texts || selection.isCollapsed) return null;
  const preview = previewTextSanitization(texts.join(''), policy);
  if (!results(texts, preview)) return null;
  const { path, from, to, endPath } = selection;
  return Object.freeze({ ...preview, path, from, to, ...(!selection.isSingleText && { endPath }) });
}

/** Applies an unchanged preview target; stale selection/content fails closed. */
export function applySelectionSanitization(editor: Editor, preview: SelectionSanitizationPreview): boolean {
  const { selection } = editor.state;
  if (!editor.editable || !preview.changed || selection.from !== preview.from || selection.to !== preview.to
    || comparePaths(selection.path, preview.path) || comparePaths(selection.endPath, preview.endPath ?? preview.path)) return false;
  const runs = selectedRuns(editor);
  if (!runs) return false;
  const texts = runs.map(run => run.text);
  if (texts.join('') !== preview.source) return false;
  const parts = results(texts, preview);
  if (!parts) return false;
  const transaction = editor.state.createTransaction();
  runs.forEach(({ path, start, end, text }, i) => {
    if (parts[i] !== text) transaction.replaceText(path, start, end, parts[i]);
  });
  return editor.dispatch(transaction.setSelection(Selection.range(selection.path, selection.from,
    selection.endPath, runs.at(-1)!.start + parts.at(-1)!.length)));
}
