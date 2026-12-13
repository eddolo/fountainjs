import type { NodeJSON } from 'fountainjs-editor';
import { scanInvisibleCharacters, type InvisibleCharacter } from 'fountainjs-editor/integrity';
import { inReadingOrder, usesBodyHeading, type Book } from './project';

type Entry = { finding: InvisibleCharacter; count: number };
type Inventory = Map<string, Entry>;
const bodies = new WeakMap<NodeJSON, Inventory>();
const options = { spaces: false, tabs: false, lineEndings: false };

function add(result: Inventory, finding: InvisibleCharacter, count = 1) {
  const prior = result.get(finding.text);
  if (prior) prior.count += count;
  else result.set(finding.text, { finding, count });
}

function eachFinding(text: string, visit: (finding: InvisibleCharacter, index: number) => void) {
  // Stay below the scanner's findings cap even for dense runs of controls.
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + 16384, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    for (const finding of scanInvisibleCharacters(text.slice(start, end), options)) visit(finding, start + finding.index);
    start = end;
  }
}

function scan(result: Inventory, text: string) {
  eachFinding(text, finding => add(result, finding));
}

export function hiddenCharacters(book: Book) {
  const result: Inventory = new Map();
  for (const section of inReadingOrder(book)) {
    if (!usesBodyHeading(section)) scan(result, section.title);
    let inventory = bodies.get(section.body);
    if (!inventory) {
      const found: Inventory = new Map();
      const visit = (node: NodeJSON) => {
        if (node.type === 'text' && node.text) scan(found, node.text);
        node.content?.forEach(visit);
      };
      visit(section.body);
      bodies.set(section.body, found);
      inventory = found;
    }
    for (const { finding, count } of inventory.values()) add(result, finding, count);
  }
  return [...result.values()];
}

// Only for short review snippets. Never insert a direction override into the UI.
export function revealHidden(text: string) {
  let output = '', start = 0;
  const literal = (value: string) => value.replaceAll('⟦', '⟦⟦').replaceAll('⟧', '⟧⟧');
  eachFinding(text, (finding, index) => {
    output += literal(text.slice(start, index)) + '⟦' + finding.marker + '⟧';
    start = index + finding.length;
  });
  return output + literal(text.slice(start));
}
