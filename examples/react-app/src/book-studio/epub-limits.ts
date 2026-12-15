import { epubLimits } from '../../../../src/epub/profile';

export const studioEPUB = { profile: 'illustrated' } as const;
export const studioLimits = epubLimits(studioEPUB);
export const { chapter: maxReadingFileBytes, archive: maxEPUBBytes, expanded: maxExpandedEPUBBytes } = studioLimits;
export const epubSizeError = `Choose an EPUB of ${maxEPUBBytes / 1048576} MiB or smaller.`;
