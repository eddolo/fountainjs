import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { kindleArchive } from './kindle-files';
import { belowRecommendedCoverSize, matchingArtwork } from './BookCover';
import { epubPreviewContents } from './epub-preview-contents';
import { epubPreviewDocument, epubPreviewLinkMessage, epubPreviewSectionMessage, type EPUBPreviewLocation } from './epub-preview-document';
import { prepareOriginalLayoutEPUB, unpackOriginalEPUB } from './original-layout-epub';
import { kindleLanguageIssue, hasVisibleText, PublicationImageError, downloadFile, filename, inReadingOrder, type Book } from './project';
import { openingBookmarks } from './book-contents';
import { publication, reviewExportArtwork } from './publication';

function ReadingFileControls({ index, count, rtl, move }: {
  index: number; count: number; rtl: boolean; move: (index: number) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const focusAt = useRef<number | undefined>(undefined);
  const last = count - 1;
  const turn = (next: number) => {
    if (next === index || next < 0 || next > last) return;
    // At a boundary the focused button may become disabled. Keep keyboard
    // navigation in this group without moving focus on a contents-menu jump.
    focusAt.current = group.current?.contains(document.activeElement) ? next : undefined;
    move(next);
  };
  useLayoutEffect(() => {
    // An edition switch can commit the old index again before the keypress
    // takes effect. Only consume the request at its destination.
    if (focusAt.current !== index) return;
    focusAt.current = undefined;
    const active = document.activeElement;
    if ((index === 0 || index === last) && (active === document.body || group.current?.contains(active))) {
      group.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus();
    }
  }, [index, last]);
  const control = (left: boolean) => {
    const forward = left === rtl;
    const name = forward ? 'Next file' : 'Previous file';
    return <button disabled={forward ? index === last : index === 0}
      aria-keyshortcuts={left ? 'ArrowLeft' : 'ArrowRight'}
      onClick={() => turn(index + (forward ? 1 : -1))}>
      {left && <span aria-hidden="true">&larr; </span>}{name}{!left && <span aria-hidden="true"> &rarr;</span>}
    </button>;
  };
  return <div className="epub-file-controls" ref={group} role="group" aria-label="Reading file navigation"
    onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
      switch (event.key) {
        case 'ArrowLeft': turn(index + (rtl ? 1 : -1)); break;
        case 'ArrowRight': turn(index + (rtl ? -1 : 1)); break;
        case 'Home': turn(0); break;
        case 'End': turn(last); break;
        default: return;
      }
      event.preventDefault();
    }}>
    {control(true)}
    <span role="status">File {index + 1} of {count}</span>
    {control(false)}
  </div>;
}

type Edition = 'kindle-layout' | 'edited' | 'repaired' | 'imported' | 'rebuilt' | 'kindle';
type Published = Awaited<ReturnType<typeof publication>>;
type ArtworkReview = Parameters<typeof reviewExportArtwork>[0];
async function prepareEdition(book: Book, edition: Edition, kindle: Book | undefined, signal: AbortSignal) {
  if (edition === 'imported') return prepareOriginalLayoutEPUB(book, edition);
  if (edition === 'edited' || edition === 'repaired' || edition === 'kindle-layout') {
    let skipped: string | undefined;
    if (edition === 'kindle-layout') {
      const title = book.sections.find(section => section.titlePage);
      if (!kindle || !title) throw Error('The artwork selection changed. Choose Edited EPUB or select the image to skip again.');
      // Studio supplies a Kindle copy only after matching the cover or
      // after the author explicitly chooses to skip a different image.
      const image = matchingArtwork(title.body, book.coverImage) ?? matchingArtwork(title.body);
      if (typeof image?.attrs?.src !== 'string') throw Error('Choose the rebuilt Kindle edition for this title page.');
      skipped = image.attrs.src;
    }
    const source = await prepareOriginalLayoutEPUB(book, edition, skipped);
    signal.throwIfAborted();
    const artwork: ArtworkReview = { warnings: [] };
    await reviewExportArtwork(artwork, edition === 'kindle-layout' && kindle ? kindle : book, book, true, signal);
    return { ...source, artwork };
  }
  const manuscript = edition === 'kindle' ? kindle : book;
  if (!manuscript) throw Error('The title page changed. Choose the rebuilt EPUB or select the Kindle artwork again.');
  const result = await publication(manuscript, 'epub', book, 'preview', signal);
  signal.throwIfAborted();
  if (!('readingOrder' in result) || !result.readingOrder) throw Error('Missing EPUB reading order.');
  await reviewExportArtwork(result, manuscript, book, true, signal);
  signal.throwIfAborted();
  return { bytes: new Uint8Array(await result.blob.arrayBuffer()), chapters: result.readingOrder,
    packagePath: 'EPUB/package.opf', sectionByFile: result.sectionByFile, sectionByBookmark: result.sectionByBookmark, boundContents: undefined, result };
}
type PreviewSource = Awaited<ReturnType<typeof prepareOriginalLayoutEPUB>> & {
  result?: Published;
  artwork?: ArtworkReview;
  repairs?: string[];
  archive: ReturnType<typeof unpackOriginalEPUB>;
} & ReturnType<typeof epubPreviewContents>;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
type Position = { index: number; hash?: string; entry?: number };

function sectionPosition(source: PreviewSource, book: Book, id: string): Position | undefined {
  const entry = source.contents.findIndex(item => item.sectionId === id && item.destination);
  const target = source.contents[entry]?.destination;
  if (target) return { ...target, entry };
  const index = source.chapters.findIndex(path => source.sectionByFile.get(path) === id);
  if (index < 0) return;
  // A rebuilt file can still use the original chapter's opening anchor.
  // A link to a later subheading in that file is not its chapter opening.
  const section = source.result && inReadingOrder(book).find(item => item.id === id);
  const hashes = section ? openingBookmarks(section).map(key => '#' + key) : [];
  const opening = source.contents.findIndex(({ destination }) => destination?.index === index
    && (!destination.hash || hashes.includes(destination.hash)));
  return { index, entry: opening < 0 ? undefined : opening };
}

function PackagedCover({ cover }: { cover: Blob }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setURL] = useState<string>();
  const [size, setSize] = useState('');
  useEffect(() => {
    if (url) return () => URL.revokeObjectURL(url);
  }, [url]);
  return <>
    <button type="button" onClick={() => {
      setSize('');
      setURL(URL.createObjectURL(cover));
      dialog.current?.showModal();
    }}>View packaged cover</button>
    <dialog className="paper-settings-dialog epub-cover-dialog" ref={dialog} aria-label="Packaged cover"
      onClose={() => setURL(undefined)} onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}>
      <h2>Packaged cover</h2>
      {url && <img alt="Packaged EPUB cover" src={url} onLoad={({ currentTarget }) =>
        setSize(currentTarget.naturalWidth + ' × ' + currentTarget.naturalHeight + ' px')}
        onError={() => setSize('Unable to display this cover.')} />}
      <p role="status">{size}</p>
      <button type="button" onClick={() => dialog.current?.close()}>Close cover</button>
    </dialog>
  </>;
}

export function OriginalEPUBPreview({ book, kindle, download, clearReview, busy, activeId, edit, onSection, fixPicture, coverSettings }: {
  fixPicture: (issue: PublicationImageError) => void;
  coverSettings: () => void;
  onSection: (id?: string) => void;
  activeId: string; edit: (section: string) => void;
  busy: boolean; clearReview: (trigger: HTMLButtonElement) => void;
  book: Book; kindle?: Book; download: (result: Published | (ArtworkReview & { blob: Blob }), name: string, trigger: HTMLButtonElement) => void;
}) {
  const [edition, setEdition] = useState<Edition>(book.originalEPUB ? 'edited' : 'rebuilt');
  const needsAuthor = (edition === 'kindle' || edition === 'rebuilt') && !hasVisibleText(book.author);
  const oneCover = edition === 'kindle' || edition === 'kindle-layout';
  const layoutName = edition === 'kindle-layout' ? 'Kindle repaired' : edition === 'repaired' ? 'repaired layout' : 'original layout';
  const selectedKindle = oneCover ? kindle : undefined;
  const pendingSection = useRef<string | undefined>(undefined);
  const [location, navigate] = useState<Position>({ index: 0 });
  const [scrolled, setScrolled] = useState<{ url: string; entry: number }>();
  const [repeat, setRepeat] = useState(0);
  const [prepared, setPrepared] = useState<{ book: Book; edition: Edition; selectedKindle?: Book; source?: PreviewSource; picture?: PublicationImageError; error?: string }>();
  const [page, setPage] = useState<{ source: PreviewSource; chapter: string; url?: string; links?: EPUBPreviewLocation[]; tracksSections?: boolean; error?: string }>();
  const frame = useRef<HTMLIFrameElement>(null);
  const downloadButton = useRef<HTMLButtonElement>(null);
  const zipButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const trigger = downloadButton.current;
    return () => { if (trigger) clearReview(trigger); };
  }, [edition, clearReview]);
  const current = prepared?.book === book && prepared.edition === edition && prepared.selectedKindle === selectedKindle ? prepared : undefined;
  const source = current?.source;
  const footnoteWarning = source?.result && 'footnoteWarning' in source.result && source.result.footnoteWarning;
  const picture = current?.picture;
  const review = source?.result ?? source?.artwork;
  // Edited editions have already been reimported and checked against book.coverImage.
  // Their cover can be an illustration without a separate OPF declaration.
  const zipCover = (source?.cover || source?.artwork) && book.coverImage;
  useEffect(() => {
    const trigger = zipButton.current;
    return () => { if (trigger) clearReview(trigger); };
  }, [source, clearReview]);
  // Retained editions can have different metadata from the current draft.
  const languageIssue = source && (oneCover || (zipCover && review)) && kindleLanguageIssue(source.language ?? book.language);
  const kindleCover = oneCover ? source?.coverSize : undefined;
  const smallCover = kindleCover && belowRecommendedCoverSize(...kindleCover);
  const index = source?.chapters[location.index] ? location.index : 0;
  const chapter = source?.chapters[index];
  const reading = page?.source === source && page?.chapter === chapter ? page : undefined;
  const observed = scrolled && scrolled.url === reading?.url ? scrolled.entry : undefined;
  const setLocation = (next: Position) => {
    // Revisit the same fragment after manual scrolling without navigating on every scroll.
    if (observed !== undefined && next.index === index && next.hash === location.hash) setRepeat(n => n + 1);
    setScrolled(undefined);
    navigate(next);
  };
  const selectedEntry = observed !== undefined ? source?.contents[observed] : source?.contents.find(item => item.destination?.index === index
    && item.destination.hash === (location.hash ?? '') && item.sectionId);
  const sectionId = selectedEntry?.sectionId ?? (chapter && source?.sectionByFile.get(chapter));
  useEffect(() => {
    onSection(sectionId || undefined);
    return () => onSection(undefined);
  }, [sectionId, onSection]);
  const destination = source && sectionPosition(source, book, activeId);
  useEffect(() => {
    const scan = new AbortController();
    const timer = setTimeout(() => void prepareEdition(book, edition, selectedKindle, scan.signal).then(result => {
      if (scan.signal.aborted) return;
      const archive = ('result' in result && result.result?.archive) || unpackOriginalEPUB(result.bytes);
      if (!result.chapters.length) throw Error('The EPUB has no reading files to preview.');
      const navigation = epubPreviewContents(archive, result.packagePath, result.chapters, result.boundContents, result.sectionByBookmark);
      const nextSource = { ...result, archive, ...navigation };
      if (pendingSection.current) {
        navigate(sectionPosition(nextSource, book, pendingSection.current) ?? { index: 0 });
        pendingSection.current = undefined;
      }
      setPrepared({ book, edition, selectedKindle, source: nextSource });
    }).catch(error => {
      if (!scan.signal.aborted) setPrepared({ book, edition, selectedKindle, error: message(error),
        picture: error instanceof PublicationImageError ? error : undefined });
    }), edition === 'rebuilt' || edition === 'kindle' ? 200 : 0);
    return () => { clearTimeout(timer); scan.abort(); };
  }, [book, edition, selectedKindle]);
  useEffect(() => {
    if (!source || !chapter) return;
    try {
      const sections = new Map<string, number>();
      source.contents.forEach(({ destination, sectionId }, entry) => {
        if (sectionId && destination && source.chapters[destination.index] === chapter)
          sections.set(destination.hash, entry);
      });
      const { xhtml, links, tracksSections } = epubPreviewDocument(source.archive, chapter, source.chapters, sections);
      const url = URL.createObjectURL(new Blob([xhtml], { type: 'application/xhtml+xml' }));
      setPage({ source, chapter, url, links, tracksSections });
      return () => URL.revokeObjectURL(url);
    } catch (error) {
      setPage({ source, chapter, error: message(error) });
    }
  }, [source, chapter]);
  useEffect(() => {
    if (location.hash && reading?.url) frame.current?.scrollIntoView({ block: 'nearest' });
  }, [location, reading?.url]);
  useEffect(() => {
    if (!reading?.links?.length && !reading?.tracksSections) return;
    const followLink = (event: MessageEvent) => {
      const { data } = event;
      if (event.origin !== 'null' || event.source !== frame.current?.contentWindow) return;
      if (data?.type === epubPreviewSectionMessage && reading.tracksSections && reading.url
        && data.hash === (location.hash === '#' ? '' : location.hash ?? '') && Number.isInteger(data.entry)) {
        const item = reading.source.contents[data.entry];
        if (data.entry === -1 || (item?.sectionId && item.destination?.index === index))
          setScrolled({ url: reading.url, entry: data.entry });
        return;
      }
      if (data?.type !== epubPreviewLinkMessage || !Number.isInteger(data.link)) return;
      const target = reading.links?.[data.link];
      if (target) setLocation(target);
    };
    window.addEventListener('message', followLink);
    return () => window.removeEventListener('message', followLink);
  }, [reading, location, observed, index]);
  return <>
    <div className="print-layout-controls epub-preview-controls">
      <label>Edition <select value={edition} onChange={event => {
        const next = event.currentTarget.value as Edition;
        // The same chapter may be a fragment in one edition and a whole
        // file in another. Keep the last known chapter during rapid switches.
        const repackaged = next === 'rebuilt' || next === 'kindle' || edition === 'rebuilt' || edition === 'kindle';
        // Preserve links inside a chapter when both editions share its XHTML.
        if (source) pendingSection.current = repackaged || selectedEntry ? sectionId : undefined;
        if (repackaged) setLocation({ index: 0 });
        setEdition(next);
      }}>
        {book.originalEPUB && <option value="edited">Edited EPUB</option>}
        {book.originalEPUB && <option value="repaired">Repaired EPUB</option>}
        {book.originalEPUB && (kindle || edition === 'kindle-layout') &&
          <option value="kindle-layout">Kindle · repaired layout</option>}
        {book.originalEPUB && <option value="imported">Imported EPUB</option>}
        <option value="rebuilt">Rebuilt EPUB</option>
        {(kindle || edition === 'kindle') && <option value="kindle">Kindle EPUB · one cover</option>}
      </select></label>
      {!!source?.contents.length && <label>Contents <select value={observed === -1 ? '' : observed ?? location.entry ?? ''} onChange={event => {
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
      {source && (source.chapters.length > 1 || !source.contents.length) && <label>Reading file <select value={index}
        onChange={event => setLocation({ index: event.currentTarget.selectedIndex, hash: '#' })}>
        {source.chapters.map((path, position) => <option key={position} value={position}>
          {position + 1}. {path.split('/').at(-1)}
        </option>)}
      </select></label>}
      {source?.cover && <PackagedCover cover={source.cover} />}
      <button ref={downloadButton} disabled={!source || busy || needsAuthor || !!footnoteWarning || (oneCover && !!languageIssue)} onClick={event => {
        if (source?.result) download(source.result, filename(book) + (edition === 'kindle' ? ' - Kindle.epub' : '.epub'), event.currentTarget);
        else if (source) {
          const blob = new Blob([source.bytes], { type: 'application/epub+zip' });
          if (source.artwork) download({ ...source.artwork, blob }, filename(book) + ' - ' + layoutName + '.epub', event.currentTarget);
          else downloadFile(blob, book.originalEPUB!.name);
        }
      }}>Download this EPUB</button>
      {source && zipCover && review && <button ref={zipButton} type="button" disabled={busy || needsAuthor || !!footnoteWarning || !!languageIssue} onClick={event => {
        // Package the displayed archive without rebuilding or replacing its artwork.
        const bundle = kindleArchive(source.bytes, zipCover);
        const warnings = [...review.warnings];
        if (bundle.warning) warnings.push(bundle.warning);
        if (!source.cover) warnings.push('This EPUB uses its title-page illustration as the cover. ' + (kindle
          ? 'Choose the one-cover Kindle edition to move it off the title page.'
          : 'Choose Rebuilt EPUB for a separate cover.'));
        else if (!oneCover && kindle) warnings.push(
          'This edition keeps the title-page image. Select the one-cover Kindle edition to skip that image.');
        const label = edition === 'kindle' ? 'one cover' : edition === 'rebuilt' ? 'rebuilt' : layoutName;
        download({ ...review, blob: bundle.blob, warnings }, filename(book) + ' - Kindle files (' + label + ').zip', event.currentTarget);
      }}>Download Kindle ZIP</button>}
    </div>
    {source && (source.chapters.length > 1 || sectionId || destination) && <div className="print-layout-controls epub-file-navigation">
      {sectionId !== activeId && destination &&
        <button onClick={() => setLocation(destination)}>
          Preview current section
        </button>}
      {source.chapters.length > 1 && <ReadingFileControls index={index} count={source.chapters.length}
        rtl={source.direction === 'rtl'} move={index => setLocation({ index })} />}
      {sectionId && <button onClick={() => edit(sectionId)}>
        {selectedEntry ? 'Edit selected section' : 'Edit this section'}
      </button>}
    </div>}
    {kindleCover && <div className="kindle-cover-check" data-small={smallCover}>
      <span>Packaged cover · {kindleCover.join(' × ')} px
        {smallCover && ' · Check sharpness in Kindle Previewer. Use a higher-resolution original if available.'}</span>
      <button type="button" onClick={coverSettings}>Cover settings</button>
    </div>}
    {languageIssue && <p className="preview-note" role="status">{languageIssue}</p>}
    {needsAuthor && <p className="preview-note">Draft preview. Add an author in Book details to enable the download.</p>}
    {footnoteWarning && <p className="preview-note" role="status">Draft preview. {footnoteWarning} Use Check links and images to find the markers before downloading.</p>}
    <p className="preview-note">{oneCover
      ? 'The cover is packaged separately from the title page. Check device layout in Kindle Previewer.'
      : 'Read the exported ebook with its packaged styles and images. Text reflows with the screen. Use Page layout for printed sheets.'}
      {source?.result && 'hiddenNumbers' in source.result && source.result.hiddenNumbers !== undefined &&
        ' Hidden print references: ' + source.result.hiddenNumbers + '.'}
      {source && zipCover && review && ' The Kindle ZIP contains this EPUB and its cover image.'}
      {!!review?.warnings.length && ' Review export warnings before downloading.'}</p>
    {source?.repairs && <p className="preview-note" role="status">
      {source.repairs.length ? source.repairs.join(' ') : 'No matching repairs found. The edited file is unchanged.'} Check the download with EPUBCheck.
    </p>}
    {current?.error || reading?.error
      ? <p className="preview-note" role="alert">{current?.error || reading?.error}
        {picture && <> <button type="button" onClick={() => fixPicture(picture)}>Find image</button></>}
      </p>
      : reading?.url
        ? <iframe key={reading.url + ':' + repeat} ref={frame} className="preview" title={source?.result ? 'Published EPUB preview' : 'Original-layout EPUB preview'}
          sandbox={reading.links?.length || reading.tracksSections ? 'allow-scripts' : ''} src={reading.url + (location.hash ?? '')} />
        : <div className="studio-loading" role="status"><progress aria-label="Preparing EPUB" />Preparing the EPUB preview…</div>}
  </>;
}
