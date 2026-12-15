import { studioLimits } from './epub-limits';
import { children, openPackage } from '../../../../src/epub/archive';
import { DC, OPF } from '../../../../src/epub/profile';
import { qualifiedAttribute } from '../../../../src/docx/xml-names';
import type { XMLElement } from '../../../../src/docx/xml-types';
import { invalidXMLText } from './project';

interface Detail { property: 'role' | 'file-as'; value: string; scheme?: string }
export interface Credit { name: string; details: Detail[] }

function text(element: XMLElement) {
  const value = element.children.filter(item => typeof item === 'string').join('').trim();
  if (invalidXMLText.test(value)) throw Error('Invalid character in EPUB credit');
  return value;
}

// Read only the package, even for a book with hundreds of chapters. Never
// copy source XML, arbitrary attributes or IDs into the new publication.
export function readCredits(bytes: Uint8Array, warnings: string[]) {
  const [packageNode] = openPackage(bytes, studioLimits);
  const metadata = packageNode && children(packageNode, OPF, 'metadata')[0];
  if (!metadata) throw Error('Missing EPUB metadata');
  const refs = new Map<string, Detail[]>();
  let omitted = false;
  for (const meta of children(metadata, OPF, 'meta')) {
    const { refines, property, scheme } = meta.attrs;
    if (!refines?.startsWith('#') || (property !== 'role' && property !== 'file-as')) continue;
    const value = text(meta);
    if (!value || (scheme && (property !== 'role' || scheme !== 'marc:relators'))) {
      omitted = true;
      continue;
    }
    const list = refs.get(refines) ?? [];
    list.push({ property, value, scheme });
    refs.set(refines, list);
  }
  const ids = new Set<string>();
  function credit(node: XMLElement): Credit {
    const name = text(node).replace(/[\r\n]+/gu, ' ');
    const id = node.attrs.id;
    if (id && ids.has(id)) throw Error('Ambiguous EPUB credit');
    if (id) ids.add(id);
    const details = id ? refs.get('#' + id) ?? [] : [];
    for (const property of ['role', 'file-as'] as const) {
      const value = qualifiedAttribute(node, property, OPF)?.trim();
      if (!value) continue;
      if (invalidXMLText.test(value)) throw Error('Invalid character in EPUB credit');
      if (!details.some(item => item.property === property))
        details.push({ property, value, scheme: property === 'role' && /^[a-z]{3}$/.test(value) ? 'marc:relators' : undefined });
    }
    return { name, details };
  }
  const creators = children(metadata, DC, 'creator').map(credit);
  const contributors = children(metadata, DC, 'contributor').map(credit);
  if (omitted) warnings.push('Some EPUB credit roles or sort names use an unsupported scheme or have no value. Original layout keeps them.');
  return { creators, contributors };
}

export function restoreCredits(bytes: Uint8Array | undefined, metadata: Element, warnings: string[], edited?: Credit[]) {
  let source: ReturnType<typeof readCredits> = { creators: [], contributors: [] };
  if (bytes) {
    try { source = readCredits(bytes, warnings); }
    catch {
      warnings.push('Could not read credits from the source EPUB. Check contributors, roles and sort names before publishing.');
    }
  }
  const doc = metadata.ownerDocument;
  let sequence = 0;
  function refine(element: Element, details: Detail[]) {
    if (!details.length) return;
    element.id = 'studio-credit-' + ++sequence;
    for (const detail of details) {
      const meta = doc.createElementNS(OPF, 'meta');
      meta.setAttribute('refines', '#' + element.id);
      meta.setAttribute('property', detail.property);
      if (detail.scheme) meta.setAttribute('scheme', detail.scheme);
      meta.textContent = detail.value;
      metadata.append(meta);
    }
  }
  const targets = Array.from(metadata.getElementsByTagNameNS(DC, 'creator'));
  const names = targets.map(element => element.textContent?.trim() ?? '');
  const sameOrder = names.length === source.creators.length && source.creators.every((entry, i) => entry.name === names[i]);
  const unique = new Map<string, Element | null>();
  names.forEach((name, i) => unique.set(name, unique.has(name) ? null : targets[i]));
  const seen = new Set<string>();
  for (const { name } of source.creators) {
    if (seen.has(name)) unique.set(name, null);
    seen.add(name);
  }
  let unmatched = false;
  source.creators.forEach(({ name, details }, i) => {
    if (!details.length) return;
    const target = sameOrder ? targets[i] : unique.get(name);
    if (target) refine(target, details);
    else unmatched = true;
  });
  if (unmatched) warnings.push('A creator changed or has an ambiguous name. Their original role or sort name will be omitted. Check the credits before publishing.');
  for (const { name, details } of edited ?? source.contributors) {
    if (!name) continue;
    const contributor = doc.createElementNS(DC, 'dc:contributor');
    contributor.textContent = name;
    metadata.append(contributor);
    refine(contributor, details);
  }
}
