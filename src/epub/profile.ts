export const pageProgression = 'page-progression-direction';
export function progression(value: unknown) {
  return value === 'rtl' || value === 'ltr' || value === 'default' ? value : undefined;
}

export const MIME = 'application/epub+zip';
export const CONTAINER = 'urn:oasis:names:tc:opendocument:xmlns:container';
export const OPF = 'http://www.idpf.org/2007/opf';
export const DC = 'http://purl.org/dc/elements/1.1/';
export const MAX_CHAPTER_BYTES = 1_048_576;
export const MAX_IMAGE_BYTES = 4 * MAX_CHAPTER_BYTES;
export const MAX_ARCHIVE_BYTES = 8 * MAX_CHAPTER_BYTES;
export const MAX_EXPANDED_BYTES = 24 * MAX_CHAPTER_BYTES;
export const MAX_ARCHIVE_ENTRIES = 1_200;

/** Larger media and document node budgets for local illustrated manuscripts. Total reading-order and metadata limits stay fixed. */
export interface EPUBProfileOptions {
  readonly profile?: 'standard' | 'illustrated';
}

export function epubLimits(options: EPUBProfileOptions) {
  return options.profile === 'illustrated'
    ? { chapter: 8 * MAX_CHAPTER_BYTES, nodes: 100_000, archive: 64 * MAX_CHAPTER_BYTES, expanded: 80 * MAX_CHAPTER_BYTES }
    : { chapter: MAX_CHAPTER_BYTES, nodes: 20_000, archive: MAX_ARCHIVE_BYTES, expanded: MAX_EXPANDED_BYTES };
}

export function exceeded(kind: string): never {
  throw new RangeError(`EPUB exceeds the ${kind} limit.`);
}

export function requireWithinLimit(size: number, limit: number, kind: string) {
  if (size > limit) exceeded(`${limit / MAX_CHAPTER_BYTES} MiB ${kind}`);
}

export function remainingArchiveEntries(count: number) {
  if (count > MAX_ARCHIVE_ENTRIES) exceeded('archive entry');
  return MAX_ARCHIVE_ENTRIES - count;
}
