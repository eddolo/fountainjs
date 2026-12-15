import { zipSync, type Unzipped } from 'fflate';

export function packEPUB({ mimetype, ...entries }: Unzipped) {
  return zipSync({ mimetype: [mimetype!, { level: 0 }], ...entries }, { level: 6 });
}
