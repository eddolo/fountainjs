import { TextExporter } from '../core/exporters/text-exporter';
import type { Schema } from '../core/schema';
import type { CommentAnchor, CommentAuthor, CommentMessage, CommentThread } from './index';

const epoch = '1970-01-01T00:00:00.000Z';

export function reviewDate(raw: string): string | undefined {
  if (!raw || raw.length > 50) return;
  const value = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(raw) ? raw : `${raw}Z`);
  if (Number.isFinite(value)) return new Date(value).toISOString();
}

export function nativeCommentDateMissing(message: CommentMessage): boolean {
  return Boolean(message.data?.nativeDateMissing || message.data?.writerDateMissing);
}

export interface NativeReviewBoundary { position: number; flat: number }

export function nativeTextAnchor(text: string, start?: NativeReviewBoundary, end?: NativeReviewBoundary): CommentAnchor | undefined {
  if (!start || !end || start.position > end.position) return;
  return { type: 'inline', status: 'attached', from: start.position, to: end.position,
    quote: text.slice(start.flat, end.flat).slice(0, 10_000),
    prefix: text.slice(Math.max(0, start.flat - 32), start.flat), suffix: text.slice(end.flat, end.flat + 32) };
}

export function nativeReviewThread(id: string, author: CommentAuthor, content: string, date?: string, anchor?: CommentAnchor): CommentThread {
  const createdAt = date ?? epoch;
  const message: CommentMessage = Object.freeze({ id: `${id}-message`, author, content,
    createdAt, reactions: Object.freeze([]), ...(!date ? { data: Object.freeze({ nativeDateMissing: true }) } : {}) });
  return Object.freeze({ id, anchor: Object.freeze<CommentAnchor>(anchor ?? { type: 'inline', status: 'orphaned', from: 0, to: 0 }),
    author, comments: Object.freeze([message]), resolved: false, archived: false, createdAt, updatedAt: createdAt, revision: 1 });
}

export function nativeCommentText(message: CommentMessage, schema: Schema, reportProjection: () => void): string {
  if (typeof message.content === 'string') return message.content;
  reportProjection();
  try { return TextExporter.export(schema.nodeFromJSON(message.content)); }
  catch { return '[Unsupported rich comment]'; }
}
