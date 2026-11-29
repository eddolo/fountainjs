import { isMathExpression, type MathExpression } from '../core/math-expression';
import { docxMathToTeX } from '../docx/math-parser';

export interface MathMLElement {
  readonly tagName: string;
  readonly namespaceURI: string;
  readonly attrs: readonly { readonly name: string; readonly value: string }[];
  readonly childNodes: readonly MathMLChild[];
}
type MathMLChild = MathMLElement | { readonly value: string } | { readonly nodeName: string };

export const MATHML = 'http://www.w3.org/1998/Math/MathML';
const MAX_TEX = 20_000;
const accents: Readonly<Record<string, string>> = { '^': '\u0302', '~': '\u0303', '˙': '\u0307', '¨': '\u0308', '´': '\u0301', '`': '\u0300', 'ˇ': '\u030c', '˘': '\u0306', '→': '\u20d7' };
const accentGlyphs = Object.fromEntries(Object.entries(accents).map(([glyph, mark]) => [mark, glyph]));
const readVariant = { normal: 'plain', italic: 'italic', bold: 'bold', 'bold-italic': 'bold-italic' } as const;

export function mathAttribute(node: MathMLElement, name: string): string | undefined {
  return node.attrs.find(attr => attr.name === name)?.value;
}

function displayText(node: MathMLElement): string {
  const pending: MathMLChild[] = [...node.childNodes].reverse();
  const result: string[] = [];
  for (let child = pending.pop(); child; child = pending.pop()) {
    if ('value' in child) result.push(child.value);
    if ('tagName' in child && child.namespaceURI === MATHML && child.tagName !== 'annotation' && child.tagName !== 'annotation-xml') {
      for (let index = child.childNodes.length - 1; index >= 0; index--) pending.push(child.childNodes[index]!);
    }
  }
  return result.join(' ').replace(/\s+/gu, ' ').trim();
}

function presentationChildren(node: MathMLElement): MathMLElement[] {
  const result: MathMLElement[] = [];
  for (const child of node.childNodes) {
    if ('tagName' in child) {
      if (child.namespaceURI !== MATHML) throw new Error('Unsupported MathML vocabulary.');
      result.push(child);
    } else if ('value' in child && child.value.trim()) throw new Error('Unexpected text outside a MathML token.');
  }
  return result;
}

function plainToken(node: MathMLElement): string {
  let value = '';
  for (const child of node.childNodes) {
    if ('value' in child) value += child.value;
    else if ('tagName' in child) throw new Error('Unsupported element inside a MathML token.');
  }
  return value;
}

function annotationSource(root: MathMLElement): string | undefined {
  const envelope = root.childNodes.find(child => 'tagName' in child && child.tagName === 'semantics' && child.namespaceURI === MATHML);
  if (!envelope || !('tagName' in envelope)) return;
  for (const child of envelope.childNodes) {
    if (!('tagName' in child) || child.namespaceURI !== MATHML || child.tagName !== 'annotation') continue;
    const encoding = mathAttribute(child, 'encoding')?.trim().toLowerCase();
    if (encoding !== 'application/x-tex' && encoding !== 'text/x-tex') continue;
    if (child.childNodes.some(part => 'tagName' in part)) continue;
    const source = plainToken(child);
    if (source.trim() && source.length <= MAX_TEX && !source.includes('\0')) return source;
  }
}

function parsePresentation(root: MathMLElement): MathExpression {
  let count = 0;
  const check = (node: MathMLElement, allowed: readonly string[] = []) => {
    if (node.attrs.some(attr => !allowed.includes(attr.name))) throw new Error('Unsupported MathML attributes.');
  };
  const row = (content: readonly MathExpression[]): MathExpression => content.length === 1 ? content[0]! : { type: 'row', content };
  const visit = (node: MathMLElement, depth: number): MathExpression => {
    if (++count > 10_000 || depth > 64) throw new RangeError('MathML exceeds the expression limit.');
    const tag = node.tagName;
    if (['mi', 'mn', 'mo', 'mtext'].includes(tag)) {
      check(node, tag === 'mo' ? ['mathvariant', 'stretchy', 'fence', 'separator'] : ['mathvariant']);
      const value = plainToken(node).replace(/\s+/gu, ' ').trim();
      const variant = mathAttribute(node, 'mathvariant');
      if (variant !== undefined && !Object.hasOwn(readVariant, variant)) throw new Error('Unsupported MathML token style.');
      if (tag === 'mtext' && /\s/u.test(value)) throw new Error('MathML prose requires its TeX source.');
      return { type: 'text', value, ...(variant === undefined ? {} : { style: readVariant[variant as keyof typeof readVariant] }) };
    }
    const children = presentationChildren(node);
    const project = (part: MathMLElement) => visit(part, depth + 1);
    const arg = (i: number) => project(children[i]!);
    const arity = (length: number) => {
      if (children.length !== length) throw new Error('Unexpected MathML argument count.');
    };
    switch (tag) {
      case 'math':
        check(node, ['xmlns', 'display', 'alttext', 'aria-label', 'id', 'class']);
        return row(children.map(project));
      case 'semantics':
        check(node);
        if (!children.length || children.slice(1).some(child => child.tagName !== 'annotation' && child.tagName !== 'annotation-xml')) {
          throw new Error('MathML needs one presentation branch.');
        }
        return arg(0);
      case 'mrow': check(node); return row(children.map(project));
      case 'mfrac': {
        check(node, ['linethickness']); arity(2);
        const thickness = mathAttribute(node, 'linethickness');
        if (thickness !== undefined && !/^0(?:px|pt|em|ex)?$/.test(thickness)) throw new Error('Unsupported fraction line thickness.');
        return { type: 'fraction', numerator: arg(0), denominator: arg(1), ...(thickness === undefined ? {} : { bar: false }) };
      }
      case 'msqrt': check(node); return { type: 'radical', body: row(children.map(project)) };
      case 'mroot': check(node); arity(2); return { type: 'radical', body: arg(0), degree: arg(1) };
      case 'msub': case 'msup': case 'msubsup':
        check(node); arity(tag === 'msubsup' ? 3 : 2);
        return { type: 'script', base: arg(0), ...(tag === 'msup' ? {} : { sub: arg(1) }), ...(tag === 'msub' ? {} : { sup: arg(tag === 'msup' ? 1 : 2) }) };
      case 'munder': case 'mover': {
        check(node, tag === 'mover' ? ['accent'] : ['accentunder']); arity(2);
        const name = tag === 'mover' ? 'accent' : 'accentunder';
        const accent = mathAttribute(node, name);
        if (accent === 'true') {
          if (tag !== 'mover') throw new Error('Unsupported MathML under-accent.');
          const mark = children[1]!;
          const character = mark.tagName === 'mo' ? accents[plainToken(mark)] : undefined;
          if (!character) throw new Error('Unsupported MathML over-accent.');
          check(mark, ['stretchy']);
          return { type: 'accent', body: arg(0), character };
        }
        if (accent !== undefined && accent !== 'false') throw new Error('Unsupported MathML accent mode.');
        return { type: 'limit', base: arg(0), limit: arg(1), position: tag === 'munder' ? 'lower' : 'upper' };
      }
      case 'mtable': {
        check(node);
        if (!children.length || children.length > 100) throw new Error('Unsupported MathML matrix height.');
        const rows = children.map(item => {
          check(item);
          const cells = presentationChildren(item);
          if (item.tagName !== 'mtr' || !cells.length || cells.length > 100) throw new Error('Unsupported MathML matrix row.');
          return cells.map(cell => {
            check(cell);
            if (cell.tagName !== 'mtd') throw new Error('Unsupported MathML matrix cell.');
            return row(presentationChildren(cell).map(project));
          });
        });
        return { type: 'matrix', rows };
      }
      default: throw new Error('Unsupported MathML presentation element.');
    }
  };
  const result = visit(root, 0);
  if (!isMathExpression(result)) throw new Error('MathML exceeds the semantic expression limits.');
  return result;
}

export function readMathML(root: MathMLElement): {
  latex?: string; expression?: MathExpression; label: string; text: string; presentationLost: boolean;
} {
  const source = annotationSource(root);
  const label = (mathAttribute(root, 'alttext') || mathAttribute(root, 'aria-label') || '').slice(0, 1_000);
  const text = label || displayText(root);
  try {
    const expression = parsePresentation(root);
    const latex = source ?? docxMathToTeX(expression);
    if (latex.trim() && latex.length <= MAX_TEX) return { latex, expression, label, text, presentationLost: false };
  } catch {
    // A valid source annotation can still be saved when the model cannot
    // express the complete presentation tree.
  }
  return { latex: source, label, text, presentationLost: true };
}

export function writeMathML(expression: MathExpression, latex: string, label: string, display: boolean, escape: (text: string) => string): string {
  const certainOperators = /^[^\p{L}\p{N}\s]$/u;
  const visit = (value: MathExpression): string => {
    switch (value.type) {
      case 'text': {
        const tag = /^\d+(?:\.\d+)?$/.test(value.value) ? 'mn' : certainOperators.test(value.value) ? 'mo'
          : /^\p{L}+$/u.test(value.value) ? 'mi' : 'mtext';
        const style = value.style === 'plain' ? 'normal' : value.style;
        return `<${tag}${style ? ` mathvariant="${style}"` : ''}>${escape(value.value)}</${tag}>`;
      }
      case 'row': return `<mrow>${value.content.map(visit).join('')}</mrow>`;
      case 'fraction': return `<mfrac${value.bar === false ? ' linethickness="0"' : ''}>${visit(value.numerator)}${visit(value.denominator)}</mfrac>`;
      case 'radical': return value.degree ? `<mroot>${visit(value.body)}${visit(value.degree)}</mroot>` : `<msqrt>${visit(value.body)}</msqrt>`;
      case 'script': return withScripts(visit(value.base), value.sub, value.sup);
      case 'delimiter': return `<mrow><mo fence="true" stretchy="true">${escape(value.open)}</mo>${visit(value.body)}<mo fence="true" stretchy="true">${escape(value.close)}</mo></mrow>`;
      case 'nary': return `<mrow>${withScripts(`<mo>${escape(value.symbol)}</mo>`, value.sub, value.sup, value.limits === 'above-below')}${visit(value.body)}</mrow>`;
      case 'matrix': return table(value.rows);
      case 'equation_array': return table(value.rows.map(row => [row]));
      case 'accent': return `<mover accent="true">${visit(value.body)}<mo>${escape(accentGlyphs[value.character] ?? value.character)}</mo></mover>`;
      case 'function': return `<mrow>${visit(value.name)}<mo>&#x2061;</mo>${visit(value.argument)}</mrow>`;
      case 'limit': return value.position === 'lower' ? withScripts(visit(value.base), value.limit, undefined, true)
        : withScripts(visit(value.base), undefined, value.limit, true);
    }
  };
  const withScripts = (base: string, sub?: MathExpression, sup?: MathExpression, aboveBelow = false) => {
    if (!sub && !sup) return base;
    const tag = aboveBelow ? (sub && sup ? 'munderover' : sub ? 'munder' : 'mover') : (sub && sup ? 'msubsup' : sub ? 'msub' : 'msup');
    return `<${tag}>${base}${sub ? visit(sub) : ''}${sup ? visit(sup) : ''}</${tag}>`;
  };
  const table = (rows: readonly (readonly MathExpression[])[]) => `<mtable>${rows.map(row => `<mtr>${row.map(cell => `<mtd>${visit(cell)}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
  return `<math xmlns="${MATHML}" display="${display ? 'block' : 'inline'}" alttext="${escape(label || latex)}"><semantics>${visit(expression)}<annotation encoding="application/x-tex">${escape(latex)}</annotation></semantics></math>`;
}
