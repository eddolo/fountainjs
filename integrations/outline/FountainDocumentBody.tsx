import { WebSocketStatus } from "@hocuspocus/provider";
import { observer } from "mobx-react";
import { type CSSProperties, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { v4 as uuidv4 } from "uuid";
import type { Doc } from "yjs";
import type { CommentAnchor } from "@shared/editor/commands/comment";
import FileHelper from "@shared/editor/lib/FileHelper";
import Frame from "@shared/editor/components/Frame";
import type { EmbedDescriptor } from "@shared/editor/embeds";
import { getMatchingEmbed } from "@shared/editor/lib/embeds";
import { emojiMartToGemoji, loadEmojiData, snakeCase } from "@shared/editor/lib/emoji";
import { AttachmentPreset, type ProsemirrorData } from "@shared/types";
import Storage from "@shared/utils/Storage";
import { LRUCache } from "@shared/utils/LRUCache";
import { presetColors } from "@shared/utils/color";
import { useDocumentContext } from "~/components/DocumentContext";
import { useLocationSelector } from "~/hooks/useLocationSelector";
import useEmbeds from "~/hooks/useEmbeds";
import useStores from "~/hooks/useStores";
import type { CollaborationProvider } from "~/utils/multiplayer/CollaborationProvider";
import { client } from "~/utils/ApiClient";
import { uploadFile } from "~/utils/files";
import { mountOutlineRoom } from "./fountain-outline.mjs";
import "katex/dist/katex.min.css";

interface Props {
  documentId: string;
  room: Doc;
  provider: CollaborationProvider;
  ready: boolean;
  editable: boolean;
  embedsDisabled?: boolean;
  onOpenComment?: (id: string) => void;
  onCreateComment?: (id: string, userId: string, options: { focus: boolean; anchor: CommentAnchor }) => void;
  onOpenCommentsSidebar?: () => void;
  userId?: string;
  onInit?: () => void;
  onDestroy?: () => void;
  onSynced?: () => Promise<void>;
}

const foldId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const toggleVisibility = {
  isFolded(id: string) {
    if (!foldId.test(id)) return undefined;
    const saved: unknown = Storage.get(`toggle:${id}`);
    if (saved && typeof saved === "object" && "fold" in saved && typeof saved.fold === "boolean") return saved.fold;
    return undefined;
  },
  setFolded(ids: readonly string[], fold: boolean) {
    // Hydrate the stock index when writing so another editor’s stored keys stay intact.
    const cache = new LRUCache<{ fold: boolean }>({ max: 500, namespace: "toggle", storage: "localStorage" });
    for (const id of ids) if (foldId.test(id)) cache.set(id, { fold });
  },
};

type EmbedPreview = { href: string; height?: number };
const restrictedSandbox = "allow-scripts allow-forms allow-popups";

function FountainEmbedPreviews({ previews, embeds }: { previews: ReadonlyMap<HTMLElement, EmbedPreview>; embeds: EmbedDescriptor[] }) {
  return Array.from(previews, ([element, { href, height }]) => {
    const match = getMatchingEmbed(embeds, href);
    if (!match || match.embed.disabled) return null;
    const { embed, matches } = match;
    const style: CSSProperties = { width: "100%", height: height ?? 400 };
    const Component = embed.component;
    if (Component) {
      const props = { embed, matches, attrs: { href }, isEditable: false, isSelected: false,
        style, sandbox: restrictedSandbox };
      return createPortal(<Component {...props} />, element, element.id);
    }
    const frame = embed.transformMatch?.(matches);
    if (!frame || !/^https?:\/\//i.test(frame)) return null;
    return createPortal(<Frame src={frame} style={style} title={embed.title} sandbox={restrictedSandbox}
      referrerPolicy="strict-origin-when-cross-origin" />, element, element.id);
  });
}

/** Renders the document body using the room owned by Outline's MultiplayerEditor. */
export const FountainDocumentBody = observer(function FountainDocumentBody({
  documentId,
  room,
  provider,
  ready,
  editable,
  embedsDisabled,
  onOpenComment,
  onCreateComment,
  onOpenCommentsSidebar,
  userId,
  onInit,
  onDestroy,
  onSynced,
}: Props) {
  const host = useRef<HTMLElement>(null);
  const { documents } = useStores();
  const embeds = useEmbeds(true);
  const embedDescriptors = useRef(embeds);
  const { setFountainCommentOrder, setFountainBody, clearFountainBody } = useDocumentContext();
  const surface = useRef<ReturnType<typeof mountOutlineRoom> | null>(null);
  const openComment = useRef(onOpenComment);
  const [cannotOpen, setCannotOpen] = useState(false);
  const [embedPreviews, setEmbedPreviews] = useState<ReadonlyMap<HTMLElement, EmbedPreview>>(() => new Map());
  const renderEmbedPreview = useCallback((target: HTMLElement, preview?: EmbedPreview) => {
    setEmbedPreviews(current => {
      if (!preview && !current.has(target)) return current;
      const next = new Map(current);
      if (preview) next.set(target, preview);
      else next.delete(target);
      return next;
    });
  }, []);
  const searchQuery = useLocationSelector(({ search }) => new URLSearchParams(search).get("q") ?? "");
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
    embedDescriptors.current = embeds;
  }, [embeds]);

  useLayoutEffect(() => {
    if (!ready || !host.current) {
      return;
    }
    const read = () => surface.current?.readDocument();
    const focus = () => surface.current?.focus();
    const openFindAndReplace = () => surface.current?.openFindAndReplace();
    const insertTemplate = (value: ProsemirrorData) => surface.current?.insertTemplate(value) ?? false;
    const restore = (value: ProsemirrorData) => surface.current?.restoreDocument(value) ?? false;
    try {
      const node = host.current;
      const checklistKey = (id: string) => `checklist-${id}-${userId ?? ""}-hidden`;
      surface.current = mountOutlineRoom(node, {
        room,
        connected: false,
        nonce: node.ownerDocument.querySelector<HTMLScriptElement>("script[nonce]")?.nonce,
        openComment: (id) => openComment.current?.(id),
        allowPdfPreviews: !embedsDisabled,
        renderEmbedPreview: embedsDisabled ? undefined : renderEmbedPreview,
        canPasteEmbed: embedsDisabled ? undefined : (href) => {
          const embed = getMatchingEmbed(embedDescriptors.current, href)?.embed;
          return embed?.matchOnInput === true && !embed.disabled;
        },
        createBlockId: uuidv4,
        toggleVisibility,
        highlightColors: presetColors,
        resolveEmojiGlyph: async (name) => {
          const glyphs = await loadEmojiData();
          const shortcode = name.replace(/:/g, "");
          return Object.hasOwn(glyphs, shortcode) ? glyphs[shortcode] : undefined;
        },
        searchEmoji: async (query) => {
          type CustomEmoji = { id: string; name: string; url: string };
          const [{ search }, { data }] = await Promise.all([
            import("@shared/utils/emoji"),
            client.post<{ data: CustomEmoji[] }>("/emojis.list", { query, limit: 15 }),
          ]);
          const customIds = new Set(data.map(({ id }) => id));
          return search({ customEmojis: data, query }).slice(0, 15).map((item) => customIds.has(item.id)
            ? { id: item.id, title: item.name }
            : { id: snakeCase(emojiMartToGemoji[item.id] ?? item.id), title: item.name, glyph: item.value });
        },
        mentionActorId: userId,
        searchMentions: async (query) => {
          type Named = { id: string; name: string };
          const { data } = await client.post<{ data: {
            users: Named[]; documents: { id: string; title: string }[]; groups: Named[];
            collections: (Named & { ownerId?: string | null })[];
          } }>("/suggestions.mention", { query, limit: query ? 25 : 5 });
          return [
            ...data.users.map(({ id, name }) => ({ id, title: name, type: "user" as const, kindLabel: "Person" })),
            ...data.documents.map(({ id, title }) => ({ id, title, type: "document" as const, kindLabel: "Document" })),
            ...data.groups.map(({ id, name }) => ({ id, title: name, type: "group" as const, kindLabel: "Group" })),
            ...data.collections.filter(collection => !collection.ownerId)
              .map(({ id, name }) => ({ id, title: name, type: "collection" as const, kindLabel: "Collection" })),
          ];
        },
        searchDocuments: async (query) => {
          const matches = await documents.searchTitles({
            query,
            limit: 25,
            filters: [
              { field: "archivedAt", operator: "isNull" },
              { field: "publishedAt", operator: "isNotNull" },
            ],
          });
          return matches.map(({ document }) => ({ title: document.title || "Untitled document", path: document.path }));
        },
        checklistVisibility: {
          isHidden: (id) => Boolean(Storage.get(checklistKey(id))),
          setHidden: (id, hidden) => Storage.set(checklistKey(id), hidden),
        },
        getVideoDimensions: FileHelper.getVideoDimensions,
        uploadAttachment: async (file) => {
          const upload = file.type ? file : new File([file], file.name, { type: "application/octet-stream" });
          return (await uploadFile(upload, { documentId, preset: AttachmentPreset.DocumentAttachment })).url;
        },
        onCommentOrder: setFountainCommentOrder,
        onBodyEmptyChange: (empty) => setFountainBody({ documentId, empty, read, focus, openFindAndReplace, insertTemplate, restore }),
      });
    } catch {
      clearFountainBody(read);
      setCannotOpen(true);
      return;
    }
    onInit?.();
    return () => {
      clearFountainBody(read);
      surface.current?.destroy();
      surface.current = null;
      onDestroy?.();
    };
  }, [documentId, documents, embedsDisabled, ready, renderEmbedPreview, room, userId, onInit, onDestroy, setFountainCommentOrder, setFountainBody, clearFountainBody]);

  useLayoutEffect(() => {
    surface.current?.setCommentAction(
      onCreateComment && onOpenCommentsSidebar && userId
        ? (anchor) => {
            onCreateComment(uuidv4(), userId, { focus: true, anchor });
            onOpenCommentsSidebar();
          }
        : undefined
    );
  }, [ready, room, onInit, onDestroy, setFountainCommentOrder, onCreateComment, onOpenCommentsSidebar, userId]);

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

  const onSyncedEvent = useEffectEvent(() => onSynced?.());
  useEffect(() => {
    surface.current?.setSearchQuery(searchQuery);
  }, [documentId, room, ready, searchQuery]);
  useEffect(() => {
    if (ready && surface.current) void onSyncedEvent();
  }, [documentId, room, ready]);

  return (
    <>
      {!ready && <p role="status">Loading the Outline document…</p>}
      {cannotOpen && (
        <p role="status">
          Fountain cannot open this document safely. <a href={stockLocation}>Open in Outline’s editor</a>.
        </p>
      )}
      <section ref={host} aria-label="Fountain editor connected to Outline" />
      {!embedsDisabled && embedPreviews.size > 0 && <FountainEmbedPreviews previews={embedPreviews} embeds={embeds} />}
    </>
  );
});
