import { MarkdownExporter, type NodeJSON } from 'fountainjs-editor';
import { strToU8, zipSync } from 'fflate';
import { decodeBase64 } from '../../../../src/core/base64';
import { rasterType } from '../../../../src/core/raster-type';
import { renderedLinkDestination } from '../../../../src/core/link-destination';
import { parts } from './publication';
import { markdownImageBudget } from './markdown-images';
import { schema, maxCoverBytes, type Book } from './project';
import { isRunningTemplate } from './page-numbering';
import { simpleTitle, slug } from './markdown-headings';

export function exportMarkdownBook(book: Book) {
  const blocks: NodeJSON[] = [];
  const owners: string[] = [];
  const targets = new Map<string, string>();
  const counts = new Map<string, number>();
  const reserved = new Set<string>();
  const locations = new Map<string, Set<string>>();
  function warn(message: string, index: number) {
    const ids = locations.get(message) ?? new Set<string>();
    if (owners[index]) ids.add(owners[index]);
    locations.set(message, ids);
  }

  // Inspect the complete reading order before resolving forward links or
  // choosing asset names. Nested headings can also make a fragment ambiguous.
  function inspect(node: NodeJSON, top = false, bookmark?: string) {
    if (node.type === 'heading') {
      const title = schema.nodeFromJSON(node).textContent.trim();
      const key = slug(title.replace(/[^\p{L}\p{N}_ -]/gu, ''));
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (top && simpleTitle(title)) {
        const ids: string[] = [];
        for (const run of node.content ?? []) {
          if (run.type !== 'html_anchor' || run.content?.length) break;
          ids.push(String(run.attrs?.id || run.attrs?.name || ''));
        }
        if (node.content?.slice(ids.length).every(run => run.type === 'text')) {
          if (bookmark) ids.push(bookmark);
          for (const id of ids) if (id) targets.set(id, key);
        }
      }
    }
    if (node.type === 'image_super' || node.type === 'inline_image') {
      const src = String(node.attrs?.src ?? '');
      if (!src.startsWith('data:')) {
        try { reserved.add(decodeURIComponent(src.split(/[?#]/)[0]).split('/').pop()!.toLowerCase()); }
        catch { /* A malformed escape cannot match a generated filename. */ }
      }
    }
    node.content?.forEach(child => inspect(child));
  }
  for (const part of parts(book)) {
    if (!part.id) continue; // Skip the synthetic title page.
    const body = part.content.filter(node => !isRunningTemplate(node));
    body.forEach((node, index) => {
      inspect(node, true, index === 0 ? part.bookmark : undefined);
      blocks.push(node);
      owners.push(part.id!);
    });
  }

  const images = new Map<string, string>();
  const files: Record<string, Uint8Array> = {};
  let sequence = 0;
  let illustrationBytes = 0;
  function project(node: NodeJSON, index: number): NodeJSON {
    let attrs = node.attrs;
    if (node.type === 'image_super' || node.type === 'inline_image') {
      const src = String(attrs?.src ?? '');
      if (/^data:/i.test(src)) {
        let name = images.get(src);
        if (!name) {
          const match = /^data:image\/(png|jpeg|gif|webp);base64,(.+)$/i.exec(src);
          const bytes = match && decodeBase64(match[2]);
          const mime = bytes && rasterType(bytes);
          if (!bytes || !mime || mime !== 'image/' + match![1].toLowerCase())
            throw Error('Replace the unreadable or unsupported embedded image before exporting Markdown.');
          const ext = mime === 'image/jpeg' ? 'jpg' : mime.slice(6);
          do { name = 'figure-' + ++sequence + '.' + ext; } while (reserved.has(name));
          images.set(src, name);
          files[name] = bytes;
        }
        if (!/\.(png|jpg)$/.test(name)) warn('Studio can only reconnect PNG and JPEG files on Markdown import.', index);
        else {
          // Each reference becomes an embedded copy in a reopened project.
          illustrationBytes += files[name].length;
          if (files[name].length > maxCoverBytes || illustrationBytes > markdownImageBudget)
            warn('The ZIP includes the images, but reopening in Studio can skip illustrations above 4 MiB each or 16 MiB total including repeats.', index);
        }
        attrs = { ...attrs, src: name };
      } else if (!/^https?:/i.test(src)) warn('Local image references need their original files alongside the Markdown.', index);
    }
    const marks = node.marks?.flatMap(mark => {
      if (mark.type !== 'link' || typeof mark.attrs?.href !== 'string') return [mark];
      const href = renderedLinkDestination(mark.attrs.href, mark.attrs.htmlHref).trim();
      if (!href.startsWith('#')) return [mark];
      const key = targets.get(href.slice(1));
      if (!key || counts.get(key) !== 1) {
        warn('An internal link has no unique Markdown heading. Its text will appear without a link.', index);
        return [];
      }
      return [{ ...mark, attrs: { ...mark.attrs, href: '#' + key, htmlHref: undefined } }];
    });
    const content = node.content?.filter(child => child.type !== 'html_anchor' || child.content?.length)
      .map(child => project(child, index));
    return { ...node, attrs, marks, content };
  }
  const doc = schema.nodeFromJSON({ type: 'doc', content: blocks.map(project) });
  const result = MarkdownExporter.exportWithReport(doc);
  for (const loss of result.losses) warn(loss.detail, loss.path[0]);
  const blob = images.size
    ? new Blob([Uint8Array.from(zipSync({ ...files, 'manuscript.md': strToU8(result.markdown) }, { level: 0 }))], { type: 'application/zip' })
    : new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' });
  return { blob, warnings: [...locations.keys()], locations };
}
