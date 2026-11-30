import type { NodeJSON } from 'fountainjs-editor/core';
import type { WhiteboardDocumentFrame, WhiteboardItem } from 'fountainjs-editor/whiteboard';

export const boardRoomKey = 'whiteboard:launch';
export const boardSchemaVersion = 'shared-whiteboard-v2';
export const checklistSchemaVersion = 'launch-checklist-v1';
export const checklistFrame: WhiteboardDocumentFrame = {
  kind: 'document-frame', id: 'checklist-frame', documentId: 'launch-checklist', title: 'Launch checklist',
  x: 18, y: 169, width: 465, height: 260, heightMode: 'auto',
};
export const checklistRoomKey = `${boardRoomKey}:document:${checklistFrame.documentId}`;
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

const paragraph = (text: string): NodeJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
export const launchChecklist: NodeJSON = {
  type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: checklistFrame.title }] },
    paragraph('Review the release criteria before publishing.'),
    { type: 'table', content: [['Milestone', 'Owner'], ['Release notes', 'Mina'], ['Support handoff', 'Ada']].map((row, index) => ({
      type: 'table_row', content: row.map(value => ({ type: index ? 'table_cell' : 'table_header', content: [paragraph(value)] })),
    })) },
    paragraph('Add review notes here.'),
  ],
};
