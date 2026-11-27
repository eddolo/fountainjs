import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { outlineEditorVersion } from './pin.mjs';
import { mountOutlineRoom } from './surface';

export { buildId } from './surface';

function connect(provider) {
  return new Promise((resolve, reject) => {
    function finish(error) {
      clearTimeout(timer);
      provider.off('synced', synced);
      provider.off('authenticationFailed', rejected);
      if (error) reject(error);
      else resolve();
    }
    const synced = ({ state }) => { if (state) finish(); };
    const rejected = () => finish(new Error('Outline rejected the collaboration session'));
    const timer = setTimeout(() => finish(new Error('The Outline collaboration room did not sync')), 15_000);
    provider.on('synced', synced);
    provider.on('authenticationFailed', rejected);
    provider.connect().catch(finish);
  });
}

export async function mountOutlineEditor(host, { documentId, token, url, editable = false, nonce }) {
  const room = new Y.Doc();
  const provider = new HocuspocusProvider({
    connect: false, url, name: 'document.' + documentId, token, document: room,
    parameters: { editorVersion: outlineEditorVersion },
  });
  let surface;
  function destroy() {
    surface?.destroy();
    provider.destroy();
    room.destroy();
  }
  try {
    await connect(provider);
    surface = mountOutlineRoom(host, { room, editable, nonce });
    provider.on('status', ({ status: connection }) => {
      if (connection !== 'connected') surface.setAccess({ editable, connected: false });
    });
    provider.on('synced', ({ state }) => surface.setAccess({ editable, connected: state }));
    return { destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}
