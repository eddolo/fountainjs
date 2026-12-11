import { useEffect, useState } from 'react';
import { epubPreviewDocument } from './epub-preview-document';
import { prepareOriginalLayoutEPUB, unpackOriginalEPUB } from './original-layout-epub';
import { downloadFile, filename, type Book } from './project';

type Edition = 'edited' | 'imported';
type PreviewSource = Awaited<ReturnType<typeof prepareOriginalLayoutEPUB>> & {
  archive: ReturnType<typeof unpackOriginalEPUB>;
};
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export function OriginalEPUBPreview({ book }: { book: Book }) {
  const [edition, setEdition] = useState<Edition>('edited');
  const [index, setIndex] = useState(0);
  const [prepared, setPrepared] = useState<{ book: Book; edition: Edition; source?: PreviewSource; error?: string }>();
  const [page, setPage] = useState<{ source: PreviewSource; chapter: string; url?: string; error?: string }>();
  const current = prepared?.book === book && prepared.edition === edition ? prepared : undefined;
  const source = current?.source;
  const chapter = source?.chapters[index] ?? source?.chapters[0];
  const reading = page?.source === source && page?.chapter === chapter ? page : undefined;
  useEffect(() => {
    let active = true;
    void prepareOriginalLayoutEPUB(book, edition === 'imported').then(result => {
      if (!active) return;
      const archive = unpackOriginalEPUB(result.bytes);
      if (!result.chapters.length) throw Error('The EPUB has no reading files to preview.');
      setPrepared({ book, edition, source: { ...result, archive } });
    }).catch(error => {
      if (active) setPrepared({ book, edition, error: message(error) });
    });
    return () => { active = false; };
  }, [book, edition]);
  useEffect(() => {
    if (!source || !chapter) return;
    try {
      const xhtml = epubPreviewDocument(source.archive, chapter);
      const url = URL.createObjectURL(new Blob([xhtml], { type: 'application/xhtml+xml' }));
      setPage({ source, chapter, url });
      return () => URL.revokeObjectURL(url);
    } catch (error) {
      setPage({ source, chapter, error: message(error) });
    }
  }, [source, chapter]);
  return <>
    <div className="print-layout-controls epub-preview-controls">
      <label>Edition <select value={edition} onChange={event => setEdition(event.currentTarget.value === 'imported' ? 'imported' : 'edited')}>
        <option value="edited">Edited EPUB</option>
        <option value="imported">Imported EPUB</option>
      </select></label>
      {source && <label>Reading file <select value={chapter} onChange={event => setIndex(event.currentTarget.selectedIndex)}>
        {source.chapters.map((path, position) => <option key={path} value={path}>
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
        ? <iframe className="preview" title="Original-layout EPUB preview" sandbox="" src={reading.url} />
        : <p className="preview-note" role="status">Preparing the EPUB preview…</p>}
  </>;
}
