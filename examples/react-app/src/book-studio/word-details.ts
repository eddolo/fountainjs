import { strFromU8, unzipSync } from 'fflate';
import { parseDOCXXML } from '../../../../src/docx/xml-parser';
import { expandedXMLName } from '../../../../src/docx/xml-names';
import type { XMLElement } from '../../../../src/docx/xml-types';
import type { Book } from './project';

const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
// LibreOffice Writer 24.2 uses this legacy relationship on DOCX resave.
const coreLinks = new Set([relationships + '/metadata/core-properties',
  'http://schemas.openxmlformats.org/officedocument/2006/relationships/metadata/core-properties']);
const core = 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties';
const dc = 'http://purl.org/dc/elements/1.1/';
const children = (node: XMLElement) => node.children.filter((value): value is XMLElement => typeof value !== 'string');

// Only inspect the conventional package parts written by Studio and Writer.
// A Word account name on an arbitrary uploaded chapter is not a book byline.
export function restoreWordDetails(book: Book, source: Uint8Array, notes: string[]) {
  try {
    const paths = new Set(['_rels/.rels', 'docProps/core.xml']);
    const found = new Set<string>();
    const files = unzipSync(source, { filter: entry => {
      if (!paths.has(entry.name)) return false;
      if (found.has(entry.name) || entry.originalSize > 1024 * 1024) throw Error();
      found.add(entry.name);
      return true;
    } });
    if (!files['docProps/core.xml']) return;
    function root(path: string, name: string) {
      const roots = children(parseDOCXXML(strFromU8(files[path]!), { maxXmlNodes: 4096, maxXmlDepth: 16 }));
      if (roots.length !== 1 || expandedXMLName(roots[0]) !== name) throw Error();
      return roots[0];
    }
    const links = children(root('_rels/.rels', relationships + '|Relationships')).filter(node =>
      expandedXMLName(node) === relationships + '|Relationship' && coreLinks.has(node.attrs.Type));
    if (links.length !== 1 || ![undefined, 'Internal'].includes(links[0].attrs.TargetMode) ||
        !['docProps/core.xml', '/docProps/core.xml'].includes(links[0].attrs.Target)) throw Error();
    const fields = children(root('docProps/core.xml', core + '|coreProperties'));
    function read(key: string) {
      const matches = fields.filter(node => expandedXMLName(node) === dc + '|' + key);
      if (matches.length > 1 || matches[0]?.children.some(child => typeof child !== 'string')) throw Error();
      return matches[0]?.children.join('') ?? '';
    }
    const title = read('title'), author = read('creator'), description = read('description');
    if (title.length > 512 || /[\r\n]/.test(title + author)) throw Error();
    if ((title.trim() && book.title !== title) || (author.trim() && book.author !== author)) {
      notes.push('Word properties differ from the title page. Check the publishing title and author in Book details before exporting.');
    }
    if (title.trim()) book.title = title;
    if (author.trim()) book.author = author;
    book.description = description;
  } catch {
    notes.push('Word document properties could not be read safely. Check the title, author and description in Book details.');
  }
}
