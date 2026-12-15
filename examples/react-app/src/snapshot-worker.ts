import { checkSnapshot, seedSnapshot, type Check } from './snapshot-readers';

self.onmessage = (event: MessageEvent<Check | null>) => {
  try {
    const result = event.data ? checkSnapshot(event.data) : seedSnapshot();
    self.postMessage({ result });
  } catch (cause) {
    self.postMessage({ error: cause instanceof Error ? cause.message : 'Unable to compare snapshots.' });
  }
};
