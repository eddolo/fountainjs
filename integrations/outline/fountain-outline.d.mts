import type { Doc } from "yjs";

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
  openComment?: (id: string) => void;
  onCommentOrder?: (ids: string[]) => void;
}

interface OutlineSurface {
  destroy(): void;
  setAccess(access: Access): void;
  setCommentAction(action?: (anchor: OutlineCommentAnchor) => void): void;
}

export declare function mountOutlineRoom(host: HTMLElement, options: Options): OutlineSurface;
