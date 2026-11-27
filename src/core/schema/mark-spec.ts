import type { Mark } from './mark';
import type { AttributeSpec, DOMOutputSpec, DOMParseRule, HTMLParseRule } from './node-spec';

export interface MarkSpec {
  /** Additional application schemes permitted on anchors emitted by this mark's DOM spec. */
  readonly linkProtocols?: readonly string[];
  /** When extending a partially marked selection, reuse the first matching mark's attributes. */
  retainAttributesOnToggle?: boolean;
  attrs?: Record<string, AttributeSpec>;
  /** Safe HTML-import rules owned by this mark extension. */
  parseDOM?: readonly DOMParseRule[];
  /** HTML-import rules usable by both browser and server parsers. */
  parseHTML?: readonly HTMLParseRule[];
  /** A matching import rule represents all formatting on this element, including its CSS. */
  ownsHTMLFormatting?: boolean;
  /** Optional HTML export representation, including host overrides for built-in marks. */
  toHTML?: (mark: Mark) => DOMOutputSpec;
  toDOM?: (mark: Mark) => DOMOutputSpec;
}
