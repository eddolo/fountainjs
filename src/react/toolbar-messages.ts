import type { ToolbarMessage } from '../locales/he';
import { formatMessages, type FountainTranslate } from './messages';

export type FountainToolbarTranslate = FountainTranslate;
export const toolbarMessages = formatMessages<ToolbarMessage>;
