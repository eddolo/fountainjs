import { WebSocketStatus } from "@hocuspocus/provider";
import { useLayoutEffect, useRef, useState } from "react";
import type { Doc } from "yjs";
import { useLocationSelector } from "~/hooks/useLocationSelector";
import type { CollaborationProvider } from "~/utils/multiplayer/CollaborationProvider";
import { mountOutlineRoom } from "./fountain-outline.mjs";

interface Props {
  room: Doc;
  provider: CollaborationProvider;
  ready: boolean;
  editable: boolean;
}

/** Renders the document body using the room owned by Outline's MultiplayerEditor. */
export function FountainDocumentBody({ room, provider, ready, editable }: Props) {
  const host = useRef<HTMLElement>(null);
  const surface = useRef<ReturnType<typeof mountOutlineRoom> | null>(null);
  const [cannotOpen, setCannotOpen] = useState(false);
  const stockLocation = useLocationSelector(({ pathname, search, hash }) => {
    const params = new URLSearchParams(search);
    params.delete("editor");
    const query = params.toString();
    return pathname + (query ? "?" + query : "") + hash;
  });

  useLayoutEffect(() => {
    if (!ready || !host.current) {
      return;
    }
    try {
      const node = host.current;
      surface.current = mountOutlineRoom(node, {
        room,
        connected: false,
        nonce: node.ownerDocument.querySelector<HTMLScriptElement>("script[nonce]")?.nonce,
      });
    } catch {
      setCannotOpen(true);
      return;
    }
    return () => {
      surface.current?.destroy();
      surface.current = null;
    };
  }, [ready, room]);

  useLayoutEffect(() => {
    function updateAccess() {
      surface.current?.setAccess({
        editable,
        connected: provider.status === WebSocketStatus.Connected && provider.synced,
      });
    }
    provider.on("status", updateAccess);
    provider.on("synced", updateAccess);
    updateAccess();
    return () => {
      provider.off("synced", updateAccess);
      provider.off("status", updateAccess);
    };
  }, [provider, editable, ready]);

  return (
    <>
      {!ready && <p role="status">Loading the Outline document…</p>}
      {cannotOpen && (
        <p role="status">
          Fountain cannot open this document safely. <a href={stockLocation}>Open in Outline’s editor</a>.
        </p>
      )}
      <section ref={host} aria-label="Fountain editor connected to Outline" />
    </>
  );
}
