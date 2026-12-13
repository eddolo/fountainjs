import type { NodeJSON } from 'fountainjs-editor';
import { incompleteArtwork, isFileReference } from './book-images';
import { rasterDataURL, rasterType } from '../../../../src/core/raster-type';
import { maxCoverBytes, type Book } from './project';

export type ManuscriptInput = { file: File; illustrations?: File[] };
export const markdownImageBudget = 16 * 1024 * 1024;
const markdown = /\.(?:md|markdown)$/i;
export const illustrationFiles = '.png,.jpg,.jpeg,.gif,.webp';
const image = /\.(?:png|jpe?g|gif|webp)$/i;

// Group before queuing. A second file selection must never supply images to
// a manuscript waiting for the Library or an earlier import to finish.
export function manuscriptInputs(files: File[]): ManuscriptInput[] {
  const books = files.filter(file => markdown.test(file.name));
  const images = files.filter(file => image.test(file.name));
  if (!images.length || books.length !== 1) return files.map(file => ({ file }));
  return files.filter(file => !image.test(file.name)).map(file =>
    file === books[0] ? { file, illustrations: images } : { file });
}

function localPath(source: string) {
  if (!source || /^(?:[a-z][a-z\d+.-]*:|[/\\#?])/i.test(source)) return;
  try {
    const path = decodeURIComponent(source.split(/[?#]/, 1)[0]).replace(/^(\.\/)+/, '');
    if (!path || /[\\:\u0000-\u001f]/.test(path) || path.split('/').some(part => !part || part === '..' || part === '.')) return;
    return path;
  } catch { return; }
}

function imageFile(node: NodeJSON) {
  if ((node.type === 'image_super' || node.type === 'inline_image') && typeof node.attrs?.src === 'string')
    return isFileReference(node.attrs.src) ? node.attrs.src : undefined;
}

// Keep signed query strings and credentials out of the report. Compare the
// original destinations when checking ambiguity, never the display labels.
export function webImage(node: NodeJSON) {
  if (node.type !== 'image_super' && node.type !== 'inline_image') return;
  const source = node.attrs?.src;
  if (typeof source !== 'string' || !/^(?:https?:)?\/\//i.test(source.trim())) return;
  try {
    const url = new URL(source, 'https://studio.invalid');
    const name = localPath(url.pathname.slice(url.pathname.lastIndexOf('/') + 1));
    return { source, name: name && !name.includes('/') ? name : undefined,
      label: url.host + '/' + url.pathname.slice(url.pathname.lastIndexOf('/') + 1) };
  } catch { return; }
}

export function localImagePath(node: NodeJSON) {
  const file = imageFile(node);
  if (file) return localPath(file) ?? (node.attrs?.localIllustration === true ? file : undefined);
}

async function resolveImages(bodies: NodeJSON[], files: File[], notes: Set<string>, signal: AbortSignal, mode: 'import' | 'repair', includeWeb = false) {
  const resolved = new Map<NodeJSON, string>();
  const supplied = new Map<string, File[]>();
  for (const file of files) {
    const matches = supplied.get(file.name) ?? [];
    matches.push(file);
    supplied.set(file.name, matches);
  }
  // File pickers flatten directories. Refuse to use one selected file for
  // two distinct source paths even when their last components match.
  const references = new Map<string, { paths: Set<string>; nodes: NodeJSON[] }>();
  const visit = (node: NodeJSON) => {
    const web = webImage(node);
    if (web && !includeWeb) {
      node.content?.forEach(visit);
      return;
    }
    const file = web ? undefined : imageFile(node);
    const path = file && localPath(file);
    if (file && !path) notes.add('Replace “' + file + '” individually in Write. Its path cannot be matched automatically.');
    if (web && !web.name) notes.add('Replace the image from “' + web.label + '” individually in Write. Its URL has no usable filename.');
    const name = web?.name ?? (path && path.slice(path.lastIndexOf('/') + 1));
    if (name) {
      const group = references.get(name) ?? { paths: new Set<string>(), nodes: [] as NodeJSON[] };
      group.paths.add(web ? 'url:' + web.source : 'file:' + path);
      group.nodes.push(node);
      references.set(name, group);
    }
    node.content?.forEach(visit);
  };
  bodies.forEach(visit);
  // Project JSON stores the bytes once per occurrence, including repeats.
  let remaining = markdownImageBudget;
  for (const [name, { paths, nodes }] of references) {
    signal.throwIfAborted();
    const matches = supplied.get(name);
    if (!matches) {
      notes.add(mode === 'import'
        ? 'Missing local illustration “' + name + '”. Choose Check links and images to attach the file.'
        : 'No file selected for “' + name + '”. Its current path will stay unchanged.');
      continue;
    }
    if (matches.length !== 1 || paths.size !== 1) {
      notes.add('Multiple images or paths use “' + name + '”. Choose distinct filenames or replace each image in Write.');
      continue;
    }
    // Replacing only src can leave the browser showing different artwork.
    // Keep the whole group intact until the author reviews each responsive image.
    if (nodes.some(node => node.attrs?.srcset || node.attrs?.sizes)) {
      notes.add('“' + name + '” has responsive image settings. Review and replace it individually in Write.');
      continue;
    }
    const file = matches[0];
    if (file.size > maxCoverBytes || file.size * nodes.length > remaining) {
      notes.add('Skipped “' + name + '”. Markdown illustrations allow 4 MiB per file and 16 MiB total including repeats.');
      continue;
    }
    let bytes: Uint8Array;
    try { bytes = new Uint8Array(await file.arrayBuffer()); }
    catch { notes.add('Could not read “' + name + '”. Replace the image in Write.'); continue; }
    signal.throwIfAborted();
    const type = rasterType(bytes);
    if (!type) {
      notes.add('“' + name + '” is not a recognized PNG, JPEG, GIF or WebP image. Replace the image in Write.');
      continue;
    }
    const src = rasterDataURL(bytes, type);
    if (incompleteArtwork(src)) {
      notes.add('Incomplete ' + type.slice(6).toUpperCase() + ' “' + name + '”. Replace the damaged image in Write.');
      continue;
    }
    if (typeof Image !== 'undefined') {
      const preview = new Image();
      preview.src = src;
      try { await preview.decode(); }
      catch { notes.add('Could not display “' + name + '”. Replace the damaged image in Write.'); continue; }
      finally { preview.removeAttribute('src'); }
      signal.throwIfAborted();
    }
    remaining -= file.size * nodes.length;
    for (const node of nodes) resolved.set(node, src);
  }
  for (const name of supplied.keys()) {
    if (!references.has(name)) notes.add('Unused illustration “' + name + '”. No matching image was found.');
  }
  return resolved;
}

export async function embedMarkdownImages(body: NodeJSON, files: File[], notes: Set<string>, signal: AbortSignal) {
  const resolved = await resolveImages([body], files, notes, signal, 'import');
  const assign = (node: NodeJSON) => {
    const src = resolved.get(node);
    if (src) node.attrs = { ...node.attrs, src };
    else if (imageFile(node))
      node.attrs = { ...node.attrs, localIllustration: true };
    node.content?.forEach(assign);
  };
  assign(body);
}

export async function planLocalImages(book: Book, files: File[], signal: AbortSignal, includeWeb = false) {
  const notes = new Set<string>();
  const resolved = await resolveImages(book.sections.map(section => section.body), files, notes, signal, 'repair', includeWeb);
  const pictures = new Map<string, { src: string; count: number }>();
  const changes = book.sections.flatMap(before => {
    let count = 0;
    const attach = (node: NodeJSON): NodeJSON => {
      const src = resolved.get(node);
      if (src) {
        count++;
        const web = webImage(node);
        const path = web ? 'Web image · ' + web.label : localImagePath(node)!;
        const picture = pictures.get(path) ?? { src, count: 0 };
        picture.count++;
        pictures.set(path, picture);
        const { localIllustration: _pending, ...attrs } = node.attrs!;
        return { ...node, attrs: { ...attrs, src } };
      }
      const children = node.content;
      if (!children) return node;
      const content = children.map(attach);
      return content.some((child, i) => child !== children[i]) ? { ...node, content } : node;
    };
    const body = attach(before.body);
    return count ? [{ before, after: { ...before, body }, count }] : [];
  });
  return { changes, pictures, notes: [...notes] };
}
