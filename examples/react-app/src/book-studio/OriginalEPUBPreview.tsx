import { useEffect, useRef, useState } from 'react';
import { epubPreviewContents } from './epub-preview-contents';
import { epubPreviewDocument, epubPreviewLinkMessage, type EPUBPreviewLocation } from './epub-preview-document';
import { prepareOriginalLayoutEPUB, unpackOriginalEPUB } from './original-layout-epub';
import { downloadFile, filename, type Book } from './project';

type Edition = 'edited' | 'imported';
type PreviewSource = Awaited<ReturnType<typeof prepareOriginalLayoutEPUB>> & {
  archive: ReturnType<typeof unpackOriginalEPUB>;
  contents: ReturnType<typeof epubPreviewContents>;
};
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export function OriginalEPUBPreview({ book }: { book: Book }) {
  const [edition, setEdition] = useState<Edition>('edited');
  const [location, setLocation] = useState<{ index: number; hash?: string; entry?: number }>({ index: 0 });
  const [prepared, setPrepared] = useState<{ book: Book; edition: Edition; source?: PreviewSource; error?: string }>();
  const [page, setPage] = useState<{ source: PreviewSource; chapter: string; url?: string; links?: EPUBPreviewLocation[]; error?: string }>();
  const frame = useRef<HTMLIFrameElement>(null);
  const current = prepared?.book === book && prepared.edition === edition ? prepared : undefined;
  const source = current?.source;
  const chapter = source?.chapters[location.index] ?? source?.chapters[0];
  const reading = page?.source === source && page?.chapter === chapter ? page : undefined;
  useEffect(() => {
    let active = true;
    void prepareOriginalLayoutEPUB(book, edition === 'imported').then(result => {
      if (!active) return;
      const archive = unpackOriginalEPUB(result.bytes);
      if (!result.chapters.length) throw Error('The EPUB has no reading files to preview.');
      const contents = epubPreviewContents(archive, result.packagePath, result.chapters);
      setPrepared({ book, edition, source: { ...result, archive, contents } });
    }).catch(error => {
      if (active) setPrepared({ book, edition, error: message(error) });
    });
    return () => { active = false; };
  }, [book, edition]);
  useEffect(() => {
    if (!source || !chapter) return;
    try {
      const { xhtml, links } = epubPreviewDocument(source.archive, chapter, source.chapters);
      const url = URL.createObjectURL(new Blob([xhtml], { type: 'application/xhtml+xml' }));
      setPage({ source, chapter, url, links });
      return () => URL.revokeObjectURL(url);
    } catch (error) {
      setPage({ source, chapter, error: message(error) });
    }
  }, [source, chapter]);
  useEffect(() => {
    if (location.hash && reading?.url) frame.current?.scrollIntoView({ block: 'nearest' });
  }, [location, reading?.url]);
  useEffect(() => {
    if (!reading?.links?.length) return;
    const followLink = (event: MessageEvent) => {
      const { data } = event;
      if (event.origin !== 'null' || event.source !== frame.current?.contentWindow
        || data?.type !== epubPreviewLinkMessage || !Number.isInteger(data.link)) return;
      const target = reading.links?.[data.link];
      if (target) setLocation(target);
    };
    window.addEventListener('message', followLink);
    return () => window.removeEventListener('message', followLink);
  }, [reading]);
  return <>
    <div className="print-layout-controls epub-preview-controls">
      <label>Edition <select value={edition} onChange={event => setEdition(event.currentTarget.value === 'imported' ? 'imported' : 'edited')}>
        <option value="edited">Edited EPUB</option>
        <option value="imported">Imported EPUB</option>
      </select></label>
      {!!source?.contents.length && <label>Contents <select value={location.entry ?? ''} onChange={event => {
        const value = event.currentTarget.value;
        if (!value) {
          setLocation({ index: location.index, hash: '#' });
          return;
        }
        const entry = Number(value);
        const target = source.contents[entry]?.destination;
        if (target) setLocation({ ...target, hash: target.hash || '#', entry });
      }}>
        <option value="">Start of reading file</option>
        {source.contents.map(({ label, depth, destination }, entry) => (
          <option key={entry} value={entry} disabled={!destination}>{'\u00a0\u00a0'.repeat(depth) + label}</option>
        ))}
      </select></label>}
      {source && (source.chapters.length > 1 || !source.contents.length) && <label>Reading file <select value={location.index}
        onChange={event => setLocation({ index: event.currentTarget.selectedIndex, hash: '#' })}>
        {source.chapters.map((path, position) => <option key={position} value={position}>
          {position + 1}. {path.split('/').at(-1)}
        </option>)}
      </select></label>}
      <button disabled={!source} onClick={() => {
        if (source) downloadFile(new Blob([source.bytes], { type: 'application/epub+zip' }),
          edition === 'imported' ? book.originalEPUB!.name : filename(book) + ' - original layout.epub');
      }}>Download this EPUB</button>
    </div>
    <p className="preview-note">Scrolling preview with packaged styles and assets. Open Page layout for printed sheets.</p>
    {current?.error || reading?.error
      ? <p className="preview-note" role="alert">{current?.error || reading?.error}</p>
      : reading?.url
        ? <iframe key={reading.url} ref={frame} className="preview" title="Original-layout EPUB preview"
          sandbox={reading.links?.length ? 'allow-scripts' : ''} src={reading.url + (location.hash ?? '')} />
        : <p className="preview-note" role="status">Preparing the EPUB preview…</p>}
  </>;
}
