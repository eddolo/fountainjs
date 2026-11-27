import { WebSocketStatus } from "@hocuspocus/provider";
import { useLayoutEffect, useRef, useState } from "react";
import type { Doc } from "yjs";
import { useDocumentContext } from "~/components/DocumentContext";
import { useLocationSelector } from "~/hooks/useLocationSelector";
import type { CollaborationProvider } from "~/utils/multiplayer/CollaborationProvider";
import { mountOutlineRoom } from "./fountain-outline.mjs";

interface Props {
  room: Doc;
  provider: CollaborationProvider;
  ready: boolean;
  editable: boolean;
  onOpenComment?: (id: string) => void;
  onInit?: () => void;
  onDestroy?: () => void;
}

/** Renders the document body using the room owned by Outline's MultiplayerEditor. */
export function FountainDocumentBody({
  room,
  provider,
  ready,
  editable,
  onOpenComment,
  onInit,
  onDestroy,
}: Props) {
  const host = useRef<HTMLElement>(null);
  const { setFountainCommentOrder } = useDocumentContext();
  const surface = useRef<ReturnType<typeof mountOutlineRoom> | null>(null);
  const openComment = useRef(onOpenComment);
  const [cannotOpen, setCannotOpen] = useState(false);
  const stockLocation = useLocationSelector(({ pathname, search, hash }) => {
    const params = new URLSearchParams(search);
    params.delete("editor");
    const query = params.toString();
    return pathname + (query ? "?" + query : "") + hash;
  });

  useLayoutEffect(() => {
    openComment.current = onOpenComment;
  }, [onOpenComment]);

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
        openComment: (id) => openComment.current?.(id),
        onCommentOrder: setFountainCommentOrder,
      });
    } catch {
      setCannotOpen(true);
      return;
    }
    onInit?.();
    return () => {
      surface.current?.destroy();
      surface.current = null;
      onDestroy?.();
    };
  }, [ready, room, onInit, onDestroy, setFountainCommentOrder]);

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
