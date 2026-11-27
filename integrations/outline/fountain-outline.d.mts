import type { Doc } from "yjs";
import type { ProsemirrorData } from "@shared/types";

interface Access {
  connected: boolean;
  editable: boolean;
}

export interface OutlineCommentAnchor {
  anchorText: string;
  anchorPrefix: string;
  anchorSuffix: string;
}

interface Options extends Partial<Access> {
  room: Doc;
  nonce?: string;
  uploadAttachment?: (file: File) => Promise<string>;
  getVideoDimensions?: (file: File) => Promise<{ width: number; height: number } | undefined>;
  allowPdfPreviews?: boolean;
  renderEmbedPreview?: (target: HTMLElement, preview?: { href: string; height?: number }) => void;
  canPasteEmbed?: (href: string) => boolean;
  createBlockId?: () => string;
  highlightColors?: readonly { hex: string; name: string }[];
  checklistVisibility?: {
    isHidden(id: string): boolean;
    setHidden(id: string, hidden: boolean): void;
  };
  toggleVisibility?: {
    isFolded(id: string): boolean | undefined;
    setFolded(ids: readonly string[], fold: boolean): void;
  };
  searchDocuments?: (query: string) => Promise<readonly { title: string; path: string }[]>;
  resolveEmojiGlyph?: (name: string) => Promise<string | undefined>;
  searchEmoji?: (query: string) => Promise<readonly { id: string; title: string; glyph?: string }[]>;
  mentionActorId?: string;
  searchMentions?: (query: string) => Promise<readonly {
    id: string; title: string; type: "user" | "document" | "group" | "collection"; kindLabel: string;
  }[]>;
  openComment?: (id: string) => void;
  onCommentOrder?: (ids: string[]) => void;
  onBodyEmptyChange?: (empty: boolean) => void;
}

interface OutlineSurface {
  destroy(): void;
  setSearchQuery(query: string): void;
  openFindAndReplace(): void;
  readDocument(): ProsemirrorData | undefined;
  insertTemplate(value: ProsemirrorData): boolean;
  restoreDocument(value: ProsemirrorData): boolean;
  focus(): void;
  setAccess(access: Access): void;
  setCommentAction(action?: (anchor: OutlineCommentAnchor) => void): void;
}

export declare function mountOutlineRoom(host: HTMLElement, options: Options): OutlineSurface;
