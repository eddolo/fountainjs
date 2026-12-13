import { useEffect, useRef, useState } from 'react';
import { downloadFile, filename, isBookCover, maxCoverBytes } from './project';

function CoverArtwork({ image, title, remove }: { image: string; title: string; remove: () => void }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>();
  const dimensions = size ? size.width + ' × ' + size.height + ' px' : size === null ? 'Preview unavailable' : '';
  const png = image.startsWith('data:image/png;');
  function download() {
    const data = atob(image.slice(image.indexOf(',') + 1));
    const bytes = Uint8Array.from(data, character => character.charCodeAt(0));
    downloadFile(new Blob([bytes], { type: png ? 'image/png' : 'image/jpeg' }),
      filename({ title }) + ' - cover.' + (png ? 'png' : 'jpg'));
  }
  return <>
    <img src={image} alt="Manuscript cover" onLoad={({ currentTarget }) =>
      setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })}
      onError={() => setSize(null)} />
    <small>{png ? 'PNG' : 'JPEG'}{dimensions && ' · ' + dimensions}</small>
    {size && (size.width < 1600 || size.height < 2560) && (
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

export function BookCover({ image, title, change }: { image?: string; title: string; change: (value?: string) => void }) {
  const [error, setError] = useState('');
  const read = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  useEffect(() => () => { read.current++; }, []);
  async function choose(file: File) {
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
      const img = new Image();
      img.src = source;
      try { await img.decode(); } catch { throw Error('The cover image could not be decoded.'); }
      if (request === read.current) change(source);
    } catch (e) {
      if (request === read.current) setError(e instanceof Error ? e.message : String(e));
    }
  }
  return <div className="book-cover">
    <div className="cover-heading">
      <span>Book cover</span>
      <button ref={picker} type="button" onClick={() => fileInput.current?.click()}>
        {image ? 'Replace cover' : 'Choose cover'}
      </button>
    </div>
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
