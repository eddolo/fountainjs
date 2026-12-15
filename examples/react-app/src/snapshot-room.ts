import { EditorView, getCollaborationState } from 'fountainjs-editor';
import { openTrustedYjsSnapshotV1 } from 'fountainjs-editor/yjs';
import * as Y from 'yjs';
import { checkSnapshot, connect, seedSnapshot, type Check, type Sample } from './snapshot-readers';

// The guide serializes checks. Only the local writer owns editable state.
function readers() {
  let worker: Worker | undefined;
  let cancel: (() => void) | undefined;
  async function run<T>(input: Check | Sample, fallback: () => T): Promise<T> {
    try {
      worker ??= new Worker(new URL('./snapshot-worker.ts', import.meta.url), { type: 'module' });
    } catch { return fallback(); }
    const current = worker;
    return new Promise<T>((resolve, reject) => {
      cancel = () => reject(new Error('Snapshot example closed.'));
      current.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.result);
      current.onerror = current.onmessageerror = () => {
        current.terminate();
        worker = undefined;
        try { resolve(fallback()); } catch (error) { reject(error); }
      };
      current.postMessage(input);
    }).finally(() => {
      cancel = undefined;
      current.onmessage = current.onerror = current.onmessageerror = null;
    });
  }
  return {
    seed: (sample: Sample) => run(sample, () => seedSnapshot(sample)),
    check: (data: Check) => run(data, () => checkSnapshot(data)),
    destroy() { worker?.terminate(); cancel?.(); },
  };
}

export async function mountSnapshotRoom(host: HTMLElement, changed: () => void, signal: AbortSignal, sample: Sample) {
  const background = readers();
  signal.addEventListener('abort', background.destroy, { once: true });
  let writer: Y.Doc | undefined;
  let editor: ReturnType<typeof connect> | undefined;
  try {
    const seed = await background.seed(sample);
    signal.throwIfAborted();
    const document = writer = openTrustedYjsSnapshotV1(seed);
    let revision = 0;
    const active = editor = connect(document, undefined, () => { revision++; changed(); });
    const view = new EditorView(host, active, {
      ariaLabel: 'Local shared document', virtualization: { scrollContainer: host, overscanPx: 300 },
    });
    let trustedFirst = false;
    return {
      destroy() {
        signal.removeEventListener('abort', background.destroy);
        background.destroy();
        view.destroy();
        active.destroy();
        document.destroy();
      },
      async compare() {
        if (getCollaborationState(active)?.status !== 'connected') throw Error('The writer disconnected.');
        const before = revision;
        const bytes = Y.encodeStateAsUpdate(document);
        const expected = JSON.stringify(active.getJSON());
        const times = await background.check({ bytes, expected, trustedFirst });
        trustedFirst = !trustedFirst;
        if (before !== revision) return undefined;
        return { ...times, bytes: bytes.length, blocks: active.state.doc.childCount };
      },
    };
  } catch (error) {
    signal.removeEventListener('abort', background.destroy);
    background.destroy();
    editor?.destroy();
    writer?.destroy();
    throw error;
  }
}
