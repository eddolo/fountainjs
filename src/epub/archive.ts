import { unzipSync } from 'fflate';
import { expandedXMLName } from '../docx/xml-names';
import { parseDOCXXML } from '../docx/xml-parser';
import type { XMLElement } from '../docx/xml-types';
import { CONTAINER, type epubLimits, MAX_ARCHIVE_ENTRIES, MAX_CHAPTER_BYTES, MAX_IMAGE_BYTES, MIME, OPF } from './profile';

export const decoder = new TextDecoder('utf-8', { fatal: true });

export function partPath(base: string, reference: string): string | undefined {
  if (!reference || reference.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(reference) || /[\\?#]/.test(reference)) return;
  const parts = base ? base.split('/').slice(0, -1) : [];
  for (const segment of reference.split('/')) {
    let decoded: string;
    try { decoded = decodeURIComponent(segment); }
    catch { return; }
    if (!decoded || /[\u0000-\u001f\u007f/\\]/.test(decoded)) return;
    if (decoded === '..') {
      if (!parts.length) return;
      parts.pop();
    } else if (decoded !== '.') parts.push(decoded);
  }
  return parts.join('/') || undefined;
}

function assertMimetypeHeader(bytes: Uint8Array): void {
  if (bytes.length < 38 + MIME.length) throw new Error('Invalid EPUB container.');
  const fields = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (fields.getUint32(0, true) !== 0x04034b50 || fields.getUint16(6, true) & 1
    || fields.getUint16(8, true) !== 0 || fields.getUint16(26, true) !== 8 || fields.getUint16(28, true) !== 0
    || decoder.decode(bytes.subarray(30, 38)) !== 'mimetype'
    || decoder.decode(bytes.subarray(38, 38 + MIME.length)) !== MIME) {
    throw new Error('EPUB must begin with a stored, unencrypted mimetype entry.');
  }
}

export function openPackage(input: ArrayBuffer | Uint8Array, limits: ReturnType<typeof epubLimits>) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length > limits.archive) throw new RangeError(`EPUB exceeds the ${limits.archive / 1048576} MiB archive limit.`);
  assertMimetypeHeader(bytes);
  const entries = new Set<string>();
  const cached = new Map<string, Uint8Array>();
  let expanded = 0;
  const read = (wanted: ReadonlySet<string>, inventory = false, limit = MAX_IMAGE_BYTES) => {
    let selectedBytes = 0;
    const parts = unzipSync(bytes, { filter: file => {
      if (inventory) {
        if (entries.size >= MAX_ARCHIVE_ENTRIES) throw new RangeError('EPUB exceeds the archive entry limit.');
        const name = file.name.endsWith('/') ? file.name.slice(0, -1) : file.name;
        if (!name || name.split('/').some(part => !part || part === '.' || part === '..' || part === '__proto__')
          || /[\\\u0000-\u001f\u007f]/.test(name) || entries.has(file.name)) {
          throw new Error('EPUB contains an unsafe or duplicate archive path.');
        }
        entries.add(file.name);
      }
      if (!wanted.has(file.name) || cached.has(file.name)) return false;
      selectedBytes += file.originalSize;
      if (file.originalSize > limit || expanded + selectedBytes > limits.expanded) {
        throw new RangeError('EPUB exceeds the selected expanded-content limit.');
      }
      return true;
    } });
    expanded += selectedBytes;
    for (const [name, content] of Object.entries(parts)) cached.set(name, content);
  };
  read(new Set(['mimetype', 'META-INF/container.xml', 'META-INF/encryption.xml']), true);
  if (cached.has('META-INF/encryption.xml')) throw new Error('Encrypted or obfuscated EPUB resources are unsupported.');
  if (decoder.decode(cached.get('mimetype')) !== MIME) throw new Error('Invalid EPUB media type.');
  const wrapper = children(xmlPart(cached.get('META-INF/container.xml')), CONTAINER, 'container')[0];
  const rootfiles = wrapper && children(wrapper, CONTAINER, 'rootfiles')[0];
  const packagePaths = rootfiles ? children(rootfiles, CONTAINER, 'rootfile')
    .filter(entry => entry.attrs['media-type'] === 'application/oebps-package+xml') : [];
  const packagePath = partPath('', packagePaths[0]?.attrs['full-path'] ?? '');
  if (!packagePath) throw new Error('EPUB is missing its package document.');
  read(new Set([packagePath]));
  const packageNode = children(xmlPart(cached.get(packagePath)), OPF, 'package')[0];
  return [packageNode, packagePath, packagePaths.length, cached, read] as const;
}

export function xmlPart(value: Uint8Array | undefined, legacyNCX = false): XMLElement {
  if (!value) throw new Error('EPUB package metadata is missing.');
  if (value.length > MAX_CHAPTER_BYTES) throw new RangeError('EPUB package metadata exceeds 1 MiB.');
  try {
    const text = decoder.decode(value);
    // The standard NCX declaration is optional and inert. Strip it without
    // resolving the DTD; arbitrary declarations remain disallowed.
    const source = legacyNCX ? text.replace(/^\s*(?:<\?xml[^?]*\?>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*)*<!DOCTYPE\s+ncx\s+(?:PUBLIC\s+("|')-\/\/NISO\/\/DTD ncx 2005-1\/\/EN\1\s+|SYSTEM\s+)("|')https?:\/\/www\.daisy\.org\/z3986\/2005\/ncx-2005-1\.dtd\2\s*>/u, '') : text;
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('XML declarations are disallowed.');
    return parseDOCXXML(source, { maxXmlNodes: 10_000, maxXmlDepth: 64 });
  } catch {
    throw new Error('Invalid EPUB package XML.');
  }
}

export function children(node: XMLElement, namespace: string, local: string): XMLElement[] {
  return node.children.filter((element): element is XMLElement =>
    typeof element !== 'string' && expandedXMLName(element) === `${namespace}|${local}`);
}
