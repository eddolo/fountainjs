export const pdfFileLimit = 100 * 1024 * 1024;
export const pdfFileLimitMessage = 'Choose a PDF of 100 MiB or smaller.';
export const isPDFName = (name: string) => /\.pdf$/iu.test(name);

export function openPDFWorkspace(file: File) {
  const source = URL.createObjectURL(file);
  const destination = new URL('./pdf-workspace.html', location.href);
  destination.hash = new URLSearchParams({ pdf: source, name: file.name }).toString();
  window.open(destination, '_blank', 'noopener,noreferrer');
  // The workspace revokes the URL after reading it. Expire unused handoffs too.
  window.setTimeout(() => URL.revokeObjectURL(source), 120_000);
}

export function receivePDFHandoff(): Promise<File> | undefined {
  const transfer = new URLSearchParams(location.hash.slice(1));
  if (!transfer.has('pdf')) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  return readLocalPDF(transfer.get('pdf'), transfer.get('name'));
}

async function readLocalPDF(source: string | null, name: string | null): Promise<File> {
  const url = source && URL.canParse(source) ? new URL(source) : null;
  const unavailable = 'The selected PDF is unavailable. Choose the file again.';
  if (!name || !isPDFName(name) || url?.protocol !== 'blob:' || url.origin !== location.origin
    || url.search || url.hash) throw new Error(unavailable);
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(unavailable);
    if (Number(response.headers.get('Content-Length')) > pdfFileLimit) throw new Error(pdfFileLimitMessage);
    return new File([await response.blob()], name, { type: 'application/pdf' });
  } catch (error) {
    if (error instanceof TypeError) throw new Error(unavailable);
    throw error;
  } finally {
    URL.revokeObjectURL(url.href);
  }
}
