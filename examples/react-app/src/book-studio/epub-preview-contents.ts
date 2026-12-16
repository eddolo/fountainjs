import { rasterType } from '../../../../src/core/raster-type';
import { rasterDimensions } from '../../../../src/core/raster-dimensions';
import { maxCoverBytes, type Book } from './project';
import { parse } from 'parse5';
import { readNCXContents, readSourceContents } from '../../../../src/epub/contents';
import { MAX_CHAPTER_BYTES, OPF, pageProgression, progression } from '../../../../src/epub/profile';
import { parseDOCXXML } from '../../../../src/docx/xml-parser';
import { epubPreviewAddress } from './epub-preview-document';

interface PreviewContentsEntry {
  sectionId?: string;
  label: string;
  depth: number;
  destination?: { index: number; hash: string };
}

const decoder = new TextDecoder('utf-8', { fatal: true });

function readNav(source: string) {
  const root = parse(source, { scriptingEnabled: false }).childNodes.find(node => 'tagName' in node && node.tagName === 'html');
  const body = root && 'tagName' in root && root.childNodes.find(node => 'tagName' in node && node.tagName === 'body');
  return body && 'tagName' in body ? readSourceContents(body) : undefined;
}

export function epubPreviewContents(archive: Record<string, Uint8Array>, packagePath: string, chapters: readonly string[],
  boundContents?: Book['contents'], sectionByBookmark?: Map<string, string>) {
  let language: string | undefined;
  let direction: ReturnType<typeof progression>;
  let cover: Blob | undefined;
  let coverSize: readonly [number, number] | undefined;
  const contents: PreviewContentsEntry[] = [];
  try {
    const xml = new DOMParser().parseFromString(decoder.decode(archive[packagePath]), 'application/xml');
    language = xml.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'language')[0]?.textContent ?? '';
    const spine = xml.getElementsByTagNameNS(OPF, 'spine')[0];
    direction = progression(spine?.getAttribute(pageProgression));
    const items = Array.from(xml.getElementsByTagNameNS(OPF, 'item'));
    const legacy = Array.from(xml.getElementsByTagNameNS(OPF, 'meta'))
      .find(meta => meta.getAttribute('name') === 'cover')?.getAttribute('content');
    const image = items.find(item => item.getAttribute('properties')?.split(/\s+/u).includes('cover-image'))
      ?? items.find(item => legacy && item.getAttribute('id') === legacy);
    const asset = image?.getAttribute('href');
    const path = asset && epubPreviewAddress(packagePath, asset)?.path;
    if (path && Object.hasOwn(archive, path) && archive[path].length <= maxCoverBytes) {
      const type = rasterType(archive[path]);
      if (type) {
        cover = new Blob([archive[path].slice()], { type });
        coverSize = rasterDimensions(archive[path], type);
      }
    }
    const nav = items.find(item => item.getAttribute('media-type') === 'application/xhtml+xml'
      && item.getAttribute('properties')?.split(/\s+/u).includes('nav'));
    const ncx = nav ? undefined : items.find(item => item.getAttribute('media-type') === 'application/x-dtbncx+xml'
      && item.getAttribute('id') === spine?.getAttribute('toc'));
    const href = (nav ?? ncx)?.getAttribute('href');
    const section = href ? epubPreviewAddress(packagePath, href)?.path : undefined;
    if (!section || !Object.hasOwn(archive, section) || archive[section].byteLength > MAX_CHAPTER_BYTES) return { contents, cover, coverSize, direction, language };
    const text = decoder.decode(archive[section]);
    // The bounded XML parser does not resolve the legacy NCX external DTD.
    const navigation = nav ? readNav(text) : readNCXContents(parseDOCXXML(text, { maxXmlDepth: 64, maxXmlNodes: 10_000 }));
    const entries: PreviewContentsEntry[] = [];
    // The importer binds each source entry to a stable bookmark without filtering
    // the tree. Match before dropping unresolved entries from the preview menu.
    type Bound = NonNullable<Book['contents']>['entries'];
    const visit = (items: NonNullable<typeof navigation>['entries'], depth: number, bound?: Bound) => {
      for (const [i, { label, href, children }] of items.entries()) {
        const entry = bound?.length === items.length && bound[i]?.label === label ? bound[i] : undefined;
        const target = href && epubPreviewAddress(section, href);
        const bookmark = boundContents ? entry?.target : target && target.hash.slice(1);
        const sectionId = bookmark ? sectionByBookmark?.get(bookmark) : undefined;
        const index = target ? chapters.indexOf(target.path) : -1;
        const destination = target && index !== -1 ? { index, hash: target.hash } : undefined;
        if (destination || children.length) entries.push({ label, depth, destination, sectionId });
        visit(children, depth + 1, entry?.children);
      }
    };
    if (navigation) visit(navigation.entries, 0, boundContents?.entries);
    return { contents: entries.some(entry => entry.destination) ? entries : contents, cover, coverSize, direction, language };
  } catch {
    // The reading-file menu remains available for malformed optional contents.
    return { contents, cover, coverSize, direction, language };
  }
}
