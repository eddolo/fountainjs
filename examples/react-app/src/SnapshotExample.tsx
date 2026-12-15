import { useEffect, useRef, useState } from 'react';
import type { Sample } from './snapshot-readers';
import type { mountSnapshotRoom } from './snapshot-room';

type Room = Awaited<ReturnType<typeof mountSnapshotRoom>>;

export function SnapshotExample() {
  const host = useRef<HTMLDivElement>(null);
  const room = useRef<Room | null>(null);
  const [sample, setSample] = useState<Sample>('Plain text');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<Room['compare']>>>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pending.current?.abort();
    room.current?.destroy();
    room.current = null;
  }, []);

  async function run() {
    if (pending.current) return;
    const controller = pending.current = new AbortController();
    setBusy(true);
    setResult(undefined);
    setError('');
    try {
      const { mountSnapshotRoom } = await import('./snapshot-room');
      if (!host.current || controller.signal.aborted) return;
      if (!room.current) {
        const mounted = await mountSnapshotRoom(host.current, () => { setResult(undefined); setError(''); }, controller.signal, sample);
        if (controller.signal.aborted) { mounted.destroy(); return; }
        room.current = mounted;
        setReady(true);
        // Let the virtualized writer display before encoding the full
        // 5,000-block room and serializing the comparison model.
        await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
        if (controller.signal.aborted) return;
      }
      const checked = await room.current.compare();
      if (!controller.signal.aborted) setResult(checked);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setResult(undefined);
      setError(cause instanceof Error ? cause.message : 'Unable to compare snapshots.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="dev-snapshot" aria-labelledby="local-snapshot">
    <h4 id="local-snapshot">Try a large shared document</h4>
    <p>Edit the sample and reopen its snapshot in two fresh readers. Your draft stays in this tab until you reload or leave.</p>
    <div className="dev-snapshot__actions">
      {ready ? <span>{sample}</span> : <label>Sample
        <select value={sample} disabled={busy} onChange={e => setSample(e.target.value as Sample)}>
          <option>Plain text</option>
          <option>Bold text</option>
          <option>Mixed formatting</option>
        </select>
      </label>}
      <button type="button" disabled={busy} onClick={run}>{busy ? ready ? 'Checking…' : 'Opening…' : ready ? 'Check current snapshot' : 'Open 5,000 paragraphs'}</button>
    </div>
    <div role="status">{error || (result
      ? <><strong>Both readers matched</strong> · {result.blocks.toLocaleString('en-US')} blocks · {result.bytes.toLocaleString('en-US')} identical bytes</>
      : busy ? ready ? 'Checking the snapshot. You can keep editing.' : 'Preparing the local room.' : ready ? 'Document changed. Check again to verify your edits.' : null)}</div>
    {ready && <dl>
      {(['stock', 'trusted'] as const).map(key => (
        <div key={key}>
          <dt>{key === 'stock' ? 'Stock Yjs V1' : 'FountainJS trusted V1'}</dt>
          <dd>{result ? <>
            {result[key].total.toFixed(1)} ms
            <span>Replay {result[key].replay.toFixed(1)} ms + setup {result[key].setup.toFixed(1)} ms</span>
          </> : 'Pending'}</dd>
        </div>
      ))}
    </dl>}
    <div className="dev-snapshot__editor" ref={host} />
    <small>Each total measures one local run through reader setup. Replay includes creating the Y.Doc. Setup builds the editor model. Rendering and verification are excluded. Each check reverses the loading order.</small>
  </section>;
}
