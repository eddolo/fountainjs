import { checkSnapshot, seedSnapshot, type Check, type Sample } from './snapshot-readers';

self.onmessage = (event: MessageEvent<Check | Sample>) => {
  try {
    if (typeof event.data !== 'string') self.postMessage({ result: checkSnapshot(event.data) });
    else {
      // The worker no longer needs the seed once the writer takes it.
      const result = seedSnapshot(event.data);
      self.postMessage({ result }, { transfer: [result.buffer] });
    }
  } catch (cause) {
    self.postMessage({ error: cause instanceof Error ? cause.message : 'Unable to compare snapshots.' });
  }
};
