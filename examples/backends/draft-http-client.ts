import { encodeFountainDocument, migrateFountainDocument } from 'fountainjs-editor/migrations';
import type { NodeJSON } from 'fountainjs-editor/core';

export class DraftConflict extends Error {}

export function createHttpDraftClient(url: string, token: string) {
  async function read(response: Response) {
    if (response.status === 412) throw new DraftConflict('A newer version is saved. Your draft is still open.');
    if (!response.ok) throw Error(`The draft request failed (HTTP ${response.status}).`);
    const etag = response.headers.get('ETag');
    if (!etag) throw Error('The server did not return a draft revision.');
    const { envelope } = migrateFountainDocument(await response.json());
    return { etag, envelope };
  }
  const authorization = { Authorization: 'Bearer ' + token };
  return {
    async load() {
      return read(await fetch(url, { cache: 'no-store', headers: authorization, signal: AbortSignal.timeout(5_000) }));
    },
    async save(document: NodeJSON, etag: string | null) {
      return read(await fetch(url, {
        method: 'PUT', cache: 'no-store', body: JSON.stringify(encodeFountainDocument(document)),
        headers: {
          ...authorization, 'Content-Type': 'application/json',
          ...(etag === null ? { 'If-None-Match': '*' } : { 'If-Match': etag }),
        },
        signal: AbortSignal.timeout(5_000),
      }));
    },
  };
}
