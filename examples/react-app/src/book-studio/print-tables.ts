// Use identical cell constraints when measuring DOCX drawings and printed sheets.
export const printTableStyles = `
    :is(#book-page-measure, #book-page-output) table[style*="--fountain-grid-width"] { width: min(100%, var(--fountain-grid-width)) !important; }
    :is(#book-page-measure, #book-page-output) table[data-fountain-table-layout='fixed'] > tbody > tr > :is(td, th)[data-colwidth] { width: auto !important; }
    :is(#book-page-measure, #book-page-output) table { max-width: 100%; overflow-wrap: anywhere; }
    :is(#book-page-measure, #book-page-output) table:has([data-colwidth]) { table-layout: fixed !important; }
    :is(#book-page-measure, #book-page-output) img {
      max-width: 100%; max-height: var(--book-image-height); object-fit: contain;
    }
`;
