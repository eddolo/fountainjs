import type { WhiteboardItem } from 'fountainjs-editor/whiteboard';

export const boardRoomKey = 'whiteboard:launch';
export const boardSchemaVersion = 'shared-whiteboard-v2';
export const launchNoteId = 'launch-note';
export const launchNote = 'Check the dates.';
export interface BoardUser { id: string; name: string; color: string }

export const boardUsers: readonly [BoardUser, BoardUser] = [
  { id: 'ada', name: 'Ada', color: '#5c41c8' },
  { id: 'grace', name: 'Grace', color: '#087560' },
] as const;

export const launchBoard: readonly WhiteboardItem[] = [
  { kind: 'note', id: launchNoteId, x: 18, y: 20, width: 190, height: 128, color: 'sun', text: launchNote,
    body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: launchNote }] }] } },
  { kind: 'rectangle', id: 'review', x: 248, y: 90, width: 158, height: 87, color: 'mint', text: 'Review before launch' },
  { kind: 'connector', id: 'handoff', from: launchNoteId, to: 'review' },
];
