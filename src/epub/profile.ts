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
