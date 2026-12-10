import type { CommentAdapterResult, CommentsAdapter, CommentsAdapterContext, CommentThread } from 'fountainjs-editor/comments';

/** Example browser transport for a single review panel and document. */
export function createHttpCommentsAdapter(documentURL: string, token: string, pollMs = 750): CommentsAdapter {
  let session: AbortController | undefined;
  let pending: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let snapshotRevision: number | undefined;

  function disconnect() {
    session?.abort();
    session = undefined;
    clearTimeout(timer);
    pending = Promise.resolve();
    snapshotRevision = undefined;
  }

  function enqueue<T>(signal: AbortSignal, action: () => Promise<T>): Promise<T> {
    const job = pending.then(() => {
      signal.throwIfAborted();
      return action();
    });
    pending = job.catch(() => {});
    return job;
  }

  function request(signal: AbortSignal, path = '', body?: string) {
    return fetch(documentURL + path, {
      method: body ? 'POST' : 'GET', body, cache: 'no-store',
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    });
  }

  async function read<T>(response: Response): Promise<T> {
    const data = await response.json();
    if (!response.ok) throw Error(data.message ?? 'The review server rejected the request.');
    return data as T;
  }

  async function snapshot(context: CommentsAdapterContext, signal: AbortSignal) {
    const data = await read<{ revision: number; threads: CommentThread[] }>(await request(signal));
    signal.throwIfAborted();
    if (data.revision !== snapshotRevision) {
      context.replaceThreads(data.threads);
      snapshotRevision = data.revision;
    }
  }

  function schedule(context: CommentsAdapterContext, signal: AbortSignal, reconnecting = false) {
    if (signal.aborted) return;
    timer = setTimeout(async () => {
      try {
        await enqueue(signal, () => snapshot(context, signal));
        if (reconnecting && !signal.aborted) context.setStatus('connected');
        schedule(context, signal);
      } catch {
        if (!reconnecting && !signal.aborted) context.setStatus('reconnecting', 'Could not load the latest comments.');
        schedule(context, signal, true);
      }
    }, pollMs);
  }

  return {
    async connect(context) {
      disconnect();
      session = new AbortController();
      const { signal } = session;
      await enqueue(signal, () => snapshot(context, signal));
      schedule(context, signal);
    },
    apply(operation) {
      if (!session) throw Error('Connect to the review server before making changes.');
      const { signal } = session;
      const body = JSON.stringify(operation);
      // Serializing the poll and write receipts prevents an older in-flight poll from
      // replacing a newer local acknowledgement or resurrecting a deleted thread.
      return enqueue(signal, async () => {
        let response: Response;
        try { response = await request(signal, '/operations', body); }
        catch {
          signal.throwIfAborted();
          response = await request(signal, '/operations', body);
        }
        const receipt = await read<{ result: CommentAdapterResult }>(response);
        signal.throwIfAborted();
        return receipt.result;
      });
    },
    disconnect,
  };
}
