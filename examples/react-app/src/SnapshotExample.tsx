import { useEffect, useRef, useState } from 'react';
import type { mountSnapshotRoom } from './snapshot-room';

type Room = ReturnType<typeof mountSnapshotRoom>;

export function SnapshotExample() {
  const host = useRef<HTMLDivElement>(null);
  const room = useRef<Room | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ReturnType<Room['compare']>>();
  useEffect(() => () => { room.current?.destroy(); room.current = null; }, []);

  async function run() {
    setBusy(true);
    setError('');
    try {
      const { mountSnapshotRoom } = await import('./snapshot-room');
      if (!host.current) return;
      room.current ??= mountSnapshotRoom(host.current, () => { setResult(undefined); setError(''); });
      setReady(true);
      setResult(room.current.compare());
    } catch (cause) {
      setResult(undefined);
      setError(cause instanceof Error ? cause.message : 'Unable to compare snapshots.');
    } finally { setBusy(false); }
  }

  return <section className="dev-snapshot" aria-labelledby="local-snapshot">
    <h4 id="local-snapshot">Try a large shared document</h4>
    <p>Edit the sample and reopen its snapshot in two fresh readers. Your draft stays in this tab until you reload or leave.</p>
    <button type="button" disabled={busy} onClick={run}>{busy ? 'Opening…' : ready ? 'Check current snapshot' : 'Open 5,000 paragraphs'}</button>
    <div role="status">{error || (result
      ? <><strong>Both readers matched</strong> · {result.blocks.toLocaleString('en-US')} blocks · {result.bytes.toLocaleString('en-US')} identical bytes</>
      : ready ? 'Document changed. Check again to verify your edits.' : null)}</div>
    {ready && <dl>
      <div><dt>Stock Yjs V1</dt><dd>{result ? result.stock.toFixed(1) + ' ms' : 'Pending'}</dd></div>
      <div><dt>FountainJS trusted V1</dt><dd>{result ? result.trusted.toFixed(1) + ' ms' : 'Pending'}</dd></div>
    </dl>}
    <div className="dev-snapshot__editor" ref={host} />
    <small>One local measurement per loader, including Y.Doc creation and snapshot replay. Reader setup, rendering and verification are excluded. Each check reverses the loading order.</small>
  </section>;
}
