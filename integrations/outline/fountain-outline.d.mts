import type { Doc } from "yjs";

interface Access {
  connected: boolean;
  editable: boolean;
}

interface Options extends Partial<Access> {
  room: Doc;
  nonce?: string;
}

interface OutlineSurface {
  destroy(): void;
  setAccess(access: Access): void;
}

export declare function mountOutlineRoom(host: HTMLElement, options: Options): OutlineSurface;
