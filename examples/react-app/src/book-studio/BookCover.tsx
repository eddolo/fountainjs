import { incompleteArtwork } from './book-images';
import { useEffect, useRef, useState } from 'react';
import type { NodeJSON } from 'fountainjs-editor';
import { downloadFile, filename, isBookCover, isBookIllustration, maxCoverBytes } from './project';

export function belowRecommendedCoverSize(width: number, height: number) {
  return width < 1600 || height < 2560;
}

export function storeCoverIssue(width: number, height: number) {
  const longest = Math.max(width, height);
  if (longest < 500) return 'The longest side must be at least 500 px.';
  if (longest > 10000) return 'Neither side can exceed 10,000 px.';
  if (longest > 500 * Math.min(width, height)) return 'The aspect ratio cannot exceed 500 to 1.';
}

export function coverFile(image: string) {
  const data = atob(image.slice(image.indexOf(',') + 1));
  return { bytes: Uint8Array.from(data, character => character.charCodeAt(0)),
    extension: image.startsWith('data:image/png;') ? 'png' : 'jpg' };
}

export function KindleCoverReview({ image, title, byline, settings }: {
  image?: string; title: string; byline: string; settings: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [actual, setActual] = useState(false);
  const [size, setSize] = useState<readonly [number, number] | null>();
  if (!image) return <div className="kindle-artwork">
    <small>Add a cover to prepare your Kindle files.</small>
    <button type="button" onClick={settings}>Add Kindle cover</button>
  </div>;
  const dimensions = size && size.join(' × ') + ' px';
  const issue = size && storeCoverIssue(...size);
  const small = size && belowRecommendedCoverSize(...size);
  return <div className="kindle-review">
    <div className="cover-summary">
      <img src={image} alt="" onLoad={({ currentTarget }) =>
        setSize([currentTarget.naturalWidth, currentTarget.naturalHeight])} onError={() => setSize(null)} />
      <div><strong>Kindle cover</strong>
        <small>{dimensions || (size === null ? 'Preview unavailable' : 'Checking image…')}</small>
      </div>
    </div>
    {size === null ? <small>Choose a readable JPEG or PNG before publishing.</small>
      : issue ? <small>Store cover · {issue}</small>
      : small && <small>Below the recommended store size of 1,600 × 2,560 px. Check the lettering at actual size.</small>}
    <button type="button" aria-haspopup={size ? 'dialog' : undefined} onClick={event => {
      if (!size) return settings();
      // WebKit can leave focus on the previous control after a pointer click.
      // Give the native dialog the right return target for Close and Escape.
      event.currentTarget.focus({ preventScroll: true });
      setActual(false);
      dialog.current?.showModal();
    }}>{size ? 'Inspect Kindle cover' : 'Go to cover settings'}</button>
    <dialog ref={dialog} className="paper-settings-dialog cover-inspection" aria-label="Inspect Kindle cover">
      <div className="row">
        <h2>Kindle cover</h2>
        <button type="button" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <p>{actual ? 'Scroll inside the image to inspect the details. Select Actual size again to fit the cover.'
        : 'Check the lettering against your book details.'}</p>
      <div className="cover-credits"><strong><bdi>{title || 'Title missing'}</bdi></strong>
        <bdi>{byline || 'Author missing'}</bdi></div>
      <div className="cover-view" tabIndex={0} role="region" aria-label="Cover artwork" data-actual={actual}>
        <img src={image} alt="Kindle cover artwork" />
      </div>
      <div className="row">
        <span>{dimensions}</span>
        <button type="button" aria-pressed={actual} onClick={() => setActual(value => !value)}>Actual size</button>
        <button type="button" onClick={() => { dialog.current?.close(); settings(); }}>Change artwork</button>
      </div>
    </dialog>
  </div>;
}

function CoverArtwork({ image, title, remove }: { image: string; title: string; remove: () => void }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>();
  const dimensions = size ? size.width + ' × ' + size.height + ' px' : size === null ? 'Preview unavailable' : '';
  const issue = size && storeCoverIssue(size.width, size.height);
  const png = image.startsWith('data:image/png;');
  function download() {
    const { bytes } = coverFile(image);
    downloadFile(new Blob([bytes], { type: png ? 'image/png' : 'image/jpeg' }),
      filename({ title }) + ' - cover.' + (png ? 'png' : 'jpg'));
  }
  return <>
    <img src={image} alt="Manuscript cover" onLoad={({ currentTarget }) =>
      setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })}
      onError={() => setSize(null)} />
    <small>{png ? 'PNG' : 'JPEG'}{dimensions && ' · ' + dimensions}</small>
    {issue ? <p className="cover-resolution" role="status">
      <strong>Outside KDP store cover limits</strong>
      {issue} Choose different artwork for the separate store upload.
      {' '}<a href="https://kdp.amazon.com/en_US/help/topic/G6GTK3T3NUHKLEFX" target="_blank" rel="noreferrer">Cover guidelines</a>
    </p> : size && belowRecommendedCoverSize(size.width, size.height) && (
      <p className="cover-resolution" role="status">
        <strong>Check cover resolution</strong>
        Small covers can look blurry on Kindle. If available, use a higher-resolution original.
        {' '}<a href="https://kdp.amazon.com/en_US/help/topic/G6GTK3T3NUHKLEFX" target="_blank" rel="noreferrer">Amazon recommends 1,600 × 2,560 px</a> for the separate store cover.
      </p>
    )}
    <div className="cover-actions">
      <button type="button" onClick={download}>Download cover</button>
      <button type="button" onClick={remove}>Remove cover</button>
    </div>
  </>;
}

export function matchingArtwork(body: NodeJSON, image?: string): NodeJSON | undefined {
  const matches: NodeJSON[] = [];
  function visit(node: NodeJSON) {
    if (['image_super', 'inline_image'].includes(node.type) && (image === undefined || node.attrs?.src === image)) matches.push(node);
    node.content?.forEach(visit);
  }
  visit(body);
  return matches.length === 1 && !matches[0].attrs?.srcset ? matches[0] : undefined;
}

// A different illustration might be intentional. Only offer a choice for
// one embedded image that the author can inspect locally.
export function optionalKindleArtwork(body: NodeJSON) {
  const image = matchingArtwork(body);
  const src = image?.attrs?.src;
  if (!image || !isBookIllustration(src) || image.attrs?.caption) return;
  const withoutImage = kindleTitleBody(body, image);
  if (withoutImage) return { src, withoutImage };
}

// Kindle displays the package cover separately. Only remove an isolated copy
// from the export, never surrounding text, navigation targets or linked images.
export function kindleTitleBody(body: NodeJSON, artwork: NodeJSON): NodeJSON | undefined {
  const blocks = body.content;
  if (!blocks || artwork.marks?.some(mark => mark.type === 'link')) return;
  const index = blocks.findIndex(block =>
    (block === artwork && !block.content?.length && !block.attrs?.caption) ||
    (block.type === 'paragraph' && block.content?.includes(artwork) &&
      block.content.every(child => child === artwork ||
        (child.type === 'text' && /^[ \t\r\n]*$/u.test(child.text ?? '') && !child.marks?.some(mark => mark.type === 'link')))));
  if (index < 0) return;
  const remaining = blocks.filter((_, i) => i !== index);
  // Imported cover pages often pad the illustration with blank lines. Only
  // discard those spacers if no authored content remains after removing it.
  const spacersOnly = remaining.every(block => block.type === 'paragraph' &&
    (block.content ?? []).every(child => !child.marks?.some(mark => mark.type === 'link') &&
      (child.type === 'hard_break' || (child.type === 'text' && /^[ \t\r\n\u00a0]*$/u.test(child.text ?? '')))));
  return { ...body, content: spacersOnly ? [] : remaining };
}

export function replaceArtwork(body: NodeJSON, target: NodeJSON, src: string, ratio: number): NodeJSON {
  if (body === target) {
    const width = String(body.attrs?.width);
    const height = width.endsWith('px') && body.attrs?.height !== 'auto'
      ? Math.max(1, Math.round(parseFloat(width) * ratio)) + 'px' : 'auto';
    return { ...body, attrs: { ...body.attrs, src, height } };
  }
  return body.content ? { ...body, content: body.content.map(child => replaceArtwork(child, target, src, ratio)) } : body;
}

export function BookCover({ image, title, artwork, change }: {
  image?: string; title: string; artwork?: NodeJSON; change: (value?: string, ratio?: number) => void;
}) {
  const updateArtwork = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const read = useRef(0);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  useEffect(() => () => { read.current++; }, []);
  async function choose(file: File) {
    const both = updateArtwork.current?.checked;
    const request = ++read.current;
    setError('');
    try {
      if (file.size > maxCoverBytes) throw Error('Choose a cover of 4 MiB or smaller.');
      const source = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(Error('The cover file could not be read.'));
        reader.readAsDataURL(file);
      });
      if (!isBookCover(source)) throw Error('Choose a JPEG or PNG image.');
      if (incompleteArtwork(source)) throw Error('The cover file is incomplete. Choose a complete copy.');
      const img = new Image();
      img.src = source;
      try { await img.decode(); } catch { throw Error('The cover image could not be decoded.'); }
      if (request === read.current) change(source, both ? img.naturalHeight / img.naturalWidth : undefined);
    } catch (e) {
      if (request === read.current) setError(e instanceof Error ? e.message : String(e));
    }
  }
  return <div className="book-cover" data-dragging={dragging || undefined}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDragging(true);
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false);
    }}
    onDrop={event => {
      setDragging(false);
      if (event.defaultPrevented || !event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      const files = event.dataTransfer.files;
      if (files.length !== 1) {
        read.current++;
        setError('Drop one JPEG or PNG cover at a time.');
        return;
      }
      void choose(files[0]);
    }}>
    <div className="cover-heading">
      <span>Book cover</span>
      <button ref={picker} type="button" onClick={() => fileInput.current?.click()}>
        {image ? 'Replace cover' : 'Choose cover'}
      </button>
    </div>
    <p className="cover-drop-hint">{image ? 'Drop a replacement here' : 'Drop a cover here'} · JPEG or PNG up to 4 MiB</p>
    {artwork && <label className="cover-sync">
      <input key={image} ref={updateArtwork} type="checkbox" />Also replace matching title-page artwork
    </label>}
    <input hidden ref={fileInput} aria-label="Book cover" type="file" accept="image/jpeg,image/png" onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) void choose(file);
    }} />
    {image && <CoverArtwork key={image} image={image} title={title} remove={() => {
      read.current++;
      setError('');
      change(undefined);
      picker.current?.focus();
    }} />}
    {error && <small role="alert">{error}</small>}
  </div>;
}
