import { expandedXMLName } from '../docx/xml-names';
import type { XMLElement } from '../docx/xml-types';
import { MATHML, readMathML, type MathMLElement } from '../mathml/presentation';
import { attr, children, resourcePath } from './package';

export const FORMULA_MIME = 'application/vnd.oasis.opendocument.formula';
export const MAX_FORMULA_PARTS = 256;
export const MAX_FORMULA_BYTES = 256 * 1024;

export function formulaPath(object: XMLElement): string | undefined {
  return resourcePath(attr(object, 'xlink', 'href')?.replace(/\/$/u, '') ?? '');
}

export function mathRoot(document: XMLElement): XMLElement | undefined {
  return children(document).find(element => expandedXMLName(element) === `${MATHML}|math`);
}

export function readFormula(root: XMLElement) {
  function project(element: XMLElement): MathMLElement {
    const [namespaceURI = '', tagName = ''] = expandedXMLName(element).split('|');
    return {
      tagName, namespaceURI,
      attrs: Object.entries(element.attrs).flatMap(([name, value]) => {
        if (name === 'xmlns' || name.startsWith('xmlns:')) return [];
        const [namespace, local] = expandedXMLName(element, name, true).split('|');
        return [{ name: !namespace || namespace === MATHML ? local! : name, value }];
      }),
      childNodes: element.children.map(child => typeof child === 'string' ? { value: child } : project(child)),
    };
  }
  const result = readMathML(project(root));
  if (!result.latex && result.presentationLost) {
    const annotation = children(root).find(child => expandedXMLName(child) === `${MATHML}|semantics`);
    const source = annotation && children(annotation).find(child => expandedXMLName(child) === `${MATHML}|annotation`
      && /^StarMath (?:5\.0|6\.0)$/i.test(child.attrs.encoding ?? '') && child.children.every(part => typeof part === 'string'));
    const literal = source?.children.join('').trim();
    if (literal && literal.length <= 20_000) return { ...result, text: literal };
  }
  return result;
}
