export function xmlEscape(value: unknown): string {
  return String(value ?? '').replace(/[&<>"'\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, character => {
    const entity = ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character];
    if (entity) return entity;
    const code = character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
    throw new TypeError('DOCX cannot store U+' + code + ' in XML. Replace or delete this character before exporting.');
  });
}

// Review annotations have historically used a replacement character for
// malformed text. Keep that policy separate from document serialization.
export function escapeReviewText(text: string): string {
  return xmlEscape(text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '\ufffd'));
}

export const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

export const OFFICE_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export const OFFICE_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.';

export function relationshipXML(id: string, type: string, target: string, external = false): string {
  return `<Relationship Id="${id}" Type="${type}" Target="${xmlEscape(target)}"${external ? ' TargetMode="External"' : ''}/>`;
}

export function relationshipsXML(body: string): string {
  return `<Relationships xmlns="${REL_NS}">${body}</Relationships>`;
}
