import { encodeBase64 } from '../../../../src/core/base64';

const xhtml = 'http://www.w3.org/1999/xhtml';
const origin = 'https://epub.invalid';
const sectionAttribute = 'data-fountain-epub-section';
export const epubPreviewSectionMessage = 'fountain-epub-section';
const linkAttribute = 'data-fountain-epub-link';
export const epubPreviewLinkMessage = 'fountain:epub-preview-link';
export type EPUBPreviewLocation = { index: number; hash: string };
const excluded = new Set(['script', 'iframe', 'frame', 'object', 'embed', 'applet', 'base', 'meta',
  'audio', 'video', 'source', 'track', 'animate', 'animatemotion', 'animatetransform', 'set', 'discard']);
const types = new Map(Object.entries({
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', svg: 'image/svg+xml', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
}));
const decoder = new TextDecoder('utf-8', { fatal: true });
const cssReferences = /\/\*[\s\S]*?\*\/|@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)|"([^"]*)"|'([^']*)')|\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/giu;

export function epubPreviewAddress(base: string, reference: string) {
  if (!reference.trim() || /^(?:[\w+.-]+:|[/\\]{2})/u.test(reference.trim())) return;
  try {
    const url = new URL(reference, origin + '/' + base.split('/').map(encodeURIComponent).join('/'));
    if (url.origin !== origin) return;
    return { path: decodeURIComponent(url.pathname.slice(1)), hash: url.hash };
  } catch {
    return;
  }
}

export function epubPreviewDocument(archive: Record<string, Uint8Array>, chapter: string, chapters: readonly string[],
  sections: ReadonlyMap<string, number> = new Map()) {
  const parsed = new DOMParser().parseFromString(decoder.decode(archive[chapter]), 'application/xhtml+xml');
  const { documentElement: root, head } = parsed;
  if (root?.namespaceURI !== xhtml || root.localName !== 'html' || !head || !parsed.body) {
    throw Error('This reading file could not be opened as XHTML.');
  }

  const dataURLs = new Map<string, string>();
  const links: EPUBPreviewLocation[] = [];
  const chapterIndexes = new Map(chapters.map((path, index) => [path, index]));
  let remaining = 32 * 1024 * 1024;
  const include = (value: string) => {
    remaining -= value.length;
    if (remaining < 0) throw Error('This chapter is too large to preview with its packaged assets.');
    return value;
  };
  const asset = (base: string, reference: string, imageOnly = false) => {
    const address = epubPreviewAddress(base, reference);
    if (!address || !Object.hasOwn(archive, address.path)) return;
    const type = types.get(address.path.split('.').at(-1)!.toLowerCase());
    if (!type || imageOnly && !type.startsWith('image/')) return;
    let url = dataURLs.get(address.path);
    if (!url) {
      const bytes = archive[address.path];
      url = `data:${type};base64,${encodeBase64(bytes)}`;
      dataURLs.set(address.path, url);
    }
    return include(url + address.hash);
  };
  const stylesheet = (base: string, reference: string, imports: readonly string[]) => {
    const address = epubPreviewAddress(base, reference);
    if (!address || !/\.css$/iu.test(address.path) || !Object.hasOwn(archive, address.path)
      || imports.length >= 8 || imports.includes(address.path)) return;
    return css(decoder.decode(archive[address.path]), address.path, [...imports, address.path]);
  };
  const css = (source: string, base: string, imports: readonly string[] = []): string => source.replace(cssReferences,
    (token, importDouble, importSingle, importBare, importQuoted, importOther, urlDouble, urlSingle, urlBare) => {
      const imported = importDouble ?? importSingle ?? importBare ?? importQuoted ?? importOther;
      if (imported !== undefined) {
        const local = stylesheet(base, imported, imports);
        return `@import url("data:text/css,${local ? include(encodeURIComponent(local)) : ''}")`;
      }
      const address = urlDouble ?? urlSingle ?? urlBare;
      if (address === undefined || address.startsWith('#')) return token;
      return `url("${asset(base, address) ?? 'data:,'}")`;
    });

  for (const element of [root, ...Array.from(root.querySelectorAll('*'))]) {
    const name = element.localName.toLowerCase();
    if (excluded.has(name)) {
      element.remove();
      continue;
    }
    if (name === 'link') {
      const href = element.getAttribute('href');
      const style = href && element.getAttribute('rel')?.toLowerCase() === 'stylesheet' && stylesheet(chapter, href, []);
      if (style) {
        const replacement = parsed.createElementNS(xhtml, 'style');
        const media = element.getAttribute('media');
        if (media) replacement.setAttribute('media', media);
        replacement.textContent = style;
        element.replaceWith(replacement);
      } else element.remove();
      continue;
    }
    if (name === 'style') element.textContent = css(element.textContent ?? '', chapter);
    element.removeAttribute(linkAttribute);
    element.removeAttribute(sectionAttribute);
    for (const attr of Array.from(element.attributes)) {
      const key = attr.localName.toLowerCase();
      if (key === 'style') attr.value = css(attr.value, chapter);
      else if (key === 'href' || key === 'src' || key === 'background') {
        if (key === 'href' && !attr.namespaceURI && name === 'a' && element.namespaceURI === xhtml) {
          const address = epubPreviewAddress(chapter, attr.value);
          const index = address && chapterIndexes.get(address.path);
          if (address && index !== undefined) {
            element.setAttribute(linkAttribute, String(links.length));
            links.push({ index, hash: address.hash || '#' });
            attr.value = address.path === chapter ? address.hash || '#' : '#';
            continue;
          }
        }
        if (key === 'href' && attr.value.startsWith('#')) continue;
        const local = name === 'img' || name === 'image' || key === 'background'
          ? asset(chapter, attr.value, true) : undefined;
        if (local) attr.value = local;
        else element.removeAttributeNode(attr);
      } else if (key.startsWith('on') || ['base', 'srcset', 'srcdoc', 'lowsrc', 'dynsrc', 'target',
        'action', 'formaction', 'ping', 'poster', 'data'].includes(key)) {
        element.removeAttributeNode(attr);
      }
    }
  }
  // Only the preview copy gets markers. The bridge sees numeric menu positions,
  // never book-supplied strings interpolated into executable code.
  let tracksSections = false;
  for (const [hash, entry] of sections) {
    if (!hash.startsWith('#') || hash.length < 2) continue;
    let id: string;
    try { id = decodeURIComponent(hash.slice(1)); } catch { continue; }
    const target = parsed.getElementById(id);
    if (!target || !parsed.body.contains(target)) continue;
    target.setAttribute(sectionAttribute, String(entry));
    tracksSections = true;
  }
  const policy = parsed.createElementNS(xhtml, 'meta');
  policy.setAttribute('http-equiv', 'Content-Security-Policy');
  const nonce = links.length || tracksSections ? encodeBase64(crypto.getRandomValues(new Uint8Array(16))) : undefined;
  policy.setAttribute('content', "default-src 'none'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"
    + (nonce ? `; script-src 'nonce-${nonce}'` : ''));
  head.prepend(policy);
  if (nonce) {
    // The opaque frame can request a sanitized link index. The parent owns the destination.
    const bridge = parsed.createElementNS(xhtml, 'script');
    bridge.setAttribute('nonce', nonce);
    bridge.textContent = `document.addEventListener('click', event => {
      const link = event.target.closest?.('a[${linkAttribute}]');
      if (!link) return;
      event.preventDefault();
      parent.postMessage({ type: '${epubPreviewLinkMessage}', link: Number(link.getAttribute('${linkAttribute}')) },
        ${JSON.stringify(window.location.origin === 'null' ? '*' : window.location.origin)});
    });`;
    if (tracksSections) bridge.textContent += `
      document.addEventListener('DOMContentLoaded', () => {
        const markers = Array.from(document.querySelectorAll('[${sectionAttribute}]'));
        let manual = false, scheduled = false, last;
        // Let explicit contents jumps win even when a short final chapter
        // cannot scroll all the way to the top of the viewport.
        addEventListener('hashchange', () => { manual = false; last = undefined; });
        for (const name of ['wheel', 'touchmove', 'pointerdown', 'keydown'])
          addEventListener(name, () => { manual = true; }, { passive: true });
        addEventListener('scroll', () => {
          if (!manual || scheduled) return;
          scheduled = true;
          requestAnimationFrame(() => {
            scheduled = false;
            if (!manual) return;
            let entry = -1;
            const edge = innerHeight * 0.25;
            for (const marker of markers) {
              const rect = marker.getClientRects()[0];
              if (!rect) continue;
              if (rect.top > edge) break;
              entry = Number(marker.getAttribute('${sectionAttribute}'));
            }
            if (entry === last) return;
            last = entry;
            parent.postMessage({ type: '${epubPreviewSectionMessage}', entry, hash: location.hash },
              ${JSON.stringify(window.location.origin === 'null' ? '*' : window.location.origin)});
          });
        });
      });`;
    policy.after(bridge);
  }
  // Drop the source doctype and processing instructions along with their
  // external references. The original package remains the downloadable file.
  return { xhtml: '<!DOCTYPE html>' + new XMLSerializer().serializeToString(root), links, tracksSections };
}
