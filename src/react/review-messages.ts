import type { ReviewMessage } from '../locales/he/review';
import { formatMessages, type FountainTranslate } from './messages';

export interface FountainReviewLocalization {
  translate?: FountainTranslate;
  lang?: string;
  dir?: 'ltr' | 'rtl';
}

export const reviewMessages = formatMessages<ReviewMessage>;
