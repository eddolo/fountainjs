// Illustrated manuscripts share the same media budget on import and export.
// The DOCX adapter still enforces its expanded archive, XML and file-count limits.
export const wordArchiveMiB = 64;
export const wordMediaBytes = 64 * 1024 * 1024;
export const wordImportLimits = {
  includeCoreProperties: true,
  maxArchiveBytes: wordArchiveMiB * 1024 * 1024,
  maxMediaBytes: wordMediaBytes,
};
