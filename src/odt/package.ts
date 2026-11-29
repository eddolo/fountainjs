import { unzipSync } from 'fflate';
import { expandedXMLName, qualifiedAttribute } from '../docx/xml-names';
import { parseDOCXXML } from '../docx/xml-parser';
import type { XMLElement } from '../docx/xml-types';

export const MIME = 'application/vnd.oasis.opendocument.text';
export const MAX_PART = 4 * 1024 * 1024;
export const ARCHIVE_LIMIT = 8 * 1024 * 1024;
export const EXPANDED_LIMIT = 24 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });

export const ODF = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
  style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
  svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0',
  manifest: 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0',
  loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0',
  dc: 'http://purl.org/dc/elements/1.1/',
  xlink: 'http://www.w3.org/1999/xlink',
} as const;
export type Namespace = keyof typeof ODF;
const namespaces = new Map<string, string>(Object.entries(ODF).map(([key, value]) => [value, key]));

export function kind(node: XMLElement): string {
  const [ns, name] = expandedXMLName(node).split('|');
  const prefix = ns && namespaces.get(ns);
  return prefix ? `${prefix}:${name}` : '';
}

export function attr(node: XMLElement, ns: Namespace, name: string): string | undefined {
  return qualifiedAttribute(node, name, ODF[ns]);
}

export function children(node: XMLElement, type?: string): XMLElement[] {
  return node.children.filter((child): child is XMLElement => typeof child !== 'string' && (!type || kind(child) === type));
}

export function xmlPart(bytes: Uint8Array | undefined): XMLElement {
  if (!bytes) throw new Error('An ODT package XML part is missing.');
  if (bytes.length > MAX_PART) throw new RangeError('An ODT XML part exceeds 4 MiB.');
  try {
    const source = decoder.decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('External and custom XML entities are unavailable.');
    return parseDOCXXML(source, { maxXmlNodes: 35_000, maxXmlDepth: 64 });
  } catch {
    throw new Error('ODT contains invalid or oversized package XML.');
  }
}

function safePath(name: string): boolean {
  return !!name && !/[\\\u0000-\u001f\u007f]/u.test(name)
    && name.split('/').every(part => part && part !== '.' && part !== '..' && part !== '__proto__');
}

export function resourcePath(reference: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:|^[\/\\]|[?#]/i.test(reference)) return;
  try {
    const path = reference.replace(/^\.\//, '').split('/').map(part => decodeURIComponent(part));
    if (path.some(part => part.includes('/'))) return;
    const name = path.join('/');
    return safePath(name) ? name : undefined;
  } catch {
    return;
  }
}

export function openODT(input: ArrayBuffer | Uint8Array) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length > ARCHIVE_LIMIT) throw new RangeError('ODT exceeds the 8 MiB archive limit.');
  if (bytes.length < 38 + MIME.length) throw new Error('Invalid ODT package.');
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint32(0, true) !== 0x04034b50 || (header.getUint16(6, true) & 1)
    || header.getUint16(8, true) !== 0 || header.getUint16(26, true) !== 8 || header.getUint16(28, true) !== 0
    || decoder.decode(bytes.subarray(30, 38)) !== 'mimetype'
    || decoder.decode(bytes.subarray(38, 38 + MIME.length)) !== MIME) {
    throw new Error('ODT must start with its stored OpenDocument Text media type.');
  }
  const known = new Set<string>();
  const parts = new Map<string, Uint8Array>();
  let expanded = 0;
  const read = (wanted: ReadonlySet<string>, inventory = false) => {
    const entries = unzipSync(bytes, { filter: file => {
      if (inventory) {
        if (known.size >= 1200 || !safePath(file.name.replace(/\/$/, '')) || known.has(file.name)) throw new Error('Invalid or duplicate ODT archive path.');
        known.add(file.name);
      }
      if (!wanted.has(file.name) || parts.has(file.name)) return false;
      expanded += file.originalSize;
      if (file.originalSize > MAX_PART || expanded > EXPANDED_LIMIT) throw new RangeError('ODT exceeds the selected expanded-content limit.');
      return true;
    } });
    for (const [name, content] of Object.entries(entries)) parts.set(name, content);
  };
  read(new Set(['mimetype', 'META-INF/manifest.xml', 'content.xml', 'styles.xml']), true);
  if (decoder.decode(parts.get('mimetype')) !== MIME) throw new Error('Invalid ODT media type.');
  return { read, get: (name: string) => parts.get(name) };
}
