import { useEffect, useRef, useState } from 'react';
import { isBookCover, maxCoverBytes } from './project';

export function BookCover({ image, change }: { image?: string; change: (value?: string) => void }) {
  const [error, setError] = useState('');
  const read = useRef(0);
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
    <label>Book cover
      <input type="file" accept="image/jpeg,image/png" onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void choose(file);
      }} />
    </label>
    {image && <><img src={image} alt="Manuscript cover" />
      <button onClick={() => { read.current++; setError(''); change(undefined); }}>Remove cover</button></>}
    {error && <small role="alert">{error}</small>}
  </div>;
}
