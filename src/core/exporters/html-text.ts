/** Browser innerHTML spelling for text nodes. Retain CR through HTML tokenization. */
export function browserHTMLText(text: string): string {
  return text.replace(/[&<>\u00a0\r]/gu, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '\u00a0': '&nbsp;', '\r': '&#13;',
  })[char]!);
}
