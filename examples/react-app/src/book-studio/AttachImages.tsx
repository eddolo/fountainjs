import { useEffect, useRef, useState } from 'react';
import type { Book } from './project';
import { illustrationFiles, planLocalImages } from './markdown-images';

type Plan = Awaited<ReturnType<typeof planLocalImages>>;

export function AttachImages({ book, count, webCount, apply }: {
  book: Book;
  count: number;
  webCount: number;
  apply: (changes: Plan['changes']) => boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController>(null);
  const [includeWeb, setIncludeWeb] = useState(false);
  const [plan, setPlan] = useState<Plan>();
  const [message, setMessage] = useState('');
  useEffect(() => () => pending.current?.abort(), []);
  const choose = async (files: File[]) => {
    if (!files.length) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setPlan(undefined);
    setMessage('Checking illustrations…');
    try {
      const result = await planLocalImages(book, files, controller.signal, includeWeb);
      if (controller.signal.aborted) return;
      setPlan(result);
      setMessage(result.changes.length ? 'Check each preview and how often it appears.' : 'No illustrations matched.');
    } catch {
      if (!controller.signal.aborted) setMessage('Could not check those files. Choose the images again.');
    }
  };
  return <div>
    {!!count && <p>{count === 1 ? '1 image uses a local path.' : count + ' images use local paths.'}</p>}
    {!!webCount && <label className="match-web-images"><input type="checkbox" checked={includeWeb} onChange={event => {
      pending.current?.abort();
      setPlan(undefined);
      setMessage('');
      setIncludeWeb(event.target.checked);
    }} /> Match web images by filename</label>}
    {!plan && <p>Choose PNG, JPEG, GIF or WebP files with matching names.</p>}
    <input type="file" hidden multiple accept={illustrationFiles} ref={picker} aria-label="Local illustration files"
      onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        void choose(files);
      }} />
    <button ref={trigger} disabled={!count && !includeWeb} onClick={() => picker.current?.click()}>Choose local images</button>
    <div role="status">{message}</div>
    {plan && <>
      {[...plan.pictures].map(([path, picture]) => <div className="attachment-match" key={path}>
        <img src={picture.src} alt="" />
        <span><bdi>{path}</bdi> ({picture.count} {picture.count === 1 ? 'use' : 'uses'})</span>
      </div>)}
      {!!plan.notes.length && <ul>{plan.notes.map(note => <li key={note}>{note}</li>)}</ul>}
      {!!plan.changes.length && <button className="primary" onClick={() => {
        if (!apply(plan.changes)) setMessage('The draft changed. Check links and images again.');
      }}>Attach matching images</button>}
      <button onClick={() => {
        setPlan(undefined);
        setMessage('');
        trigger.current?.focus();
      }}>Cancel image review</button>
    </>}
  </div>;
}
