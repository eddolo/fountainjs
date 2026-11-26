import { FOUNTAIN_CLIPBOARD_MIME } from '../../src/core/clipboard-write';

const formats = ['web ' + FOUNTAIN_CLIPBOARD_MIME, FOUNTAIN_CLIPBOARD_MIME, 'text/html', 'text/plain'];

export async function clipboardAction(action, editor, surface) {
  if (!surface || !editor.editable || editor.isDestroyed) return '';
  const doc = surface.ownerDocument;
  const browser = doc.defaultView;
  const shortcut = /Mac|iPhone|iPad/.test(browser.navigator.platform) ? '⌘' : 'Ctrl+';
  const fallback = 'Use ' + shortcut + ({ copy: 'C', cut: 'X', paste: 'V' })[action] + ' in the editor to ' + action + '.';
  try {
    if (!surface.contains(doc.activeElement)) return fallback;
    if (action !== 'paste') {
      // Route through the browser's real copy/cut event. The editor supplies
      // its rich and native formats and owns removal and cut-move history.
      if (editor.state.selection.isCollapsed) return '';
      return doc.execCommand(action) ? '' : fallback;
    }
    if (doc.queryCommandEnabled?.('paste') && doc.execCommand('paste')) return '';
    const clipboard = browser.navigator.clipboard;
    if (!clipboard) return fallback;
    const before = editor.state;
    const data = new browser.DataTransfer();
    if (clipboard.read) {
      const items = await clipboard.read();
      // Choose one item as a unit. Its plain-text and HTML alternatives must
      // describe the same selection.
      const item = formats.map(type => items.find(entry => entry.types.includes(type))).find(Boolean);
      if (item) {
        for (const type of item.types.filter(type => formats.includes(type))) {
          data.setData(type.replace(/^web /, ''), await (await item.getType(type)).text());
        }
      }
    } else if (clipboard.readText) {
      const text = await clipboard.readText();
      if (text) data.setData('text/plain', text);
    }
    if (!data.types.length) return fallback;
    if (editor.isDestroyed || !editor.editable || !surface.isConnected || !surface.contains(doc.activeElement)
        || editor.state.doc !== before.doc || !editor.state.selection.eq(before.selection)) {
      return 'The editing position changed. Choose where to paste and try again.';
    }
    const event = new browser.ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    surface.dispatchEvent(event);
    return event.defaultPrevented ? '' : fallback;
  } catch {
    return fallback;
  }
}
