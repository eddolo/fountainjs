// @vitest-environment node
import { readFileSync } from 'node:fs';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportLab, importLab, labImages, labSchema } from '../examples/react-app/src/conversion-lab';
import { importODT } from 'fountainjs-editor/odt';
import type { Node } from 'fountainjs-editor';

const fixture = new URL('./fixtures/native-odt/creek-monitoring.odt', import.meta.url);
const MIME = 'application/vnd.oasis.opendocument.text';
const namespace = 'urn:oasis:names:tc:opendocument:xmlns:';

function testODT(body: string, extraManifest = ''): Uint8Array {
  return zipSync({
    mimetype: [strToU8(MIME), { level: 0 }],
    'content.xml': strToU8(`<o:document-content xmlns:o="${namespace}office:1.0"
      xmlns:t="${namespace}text:1.0" xmlns:g="${namespace}drawing:1.0"
      xmlns:table="${namespace}table:1.0" xmlns:x="http://www.w3.org/1999/xlink"><o:body><o:text>${body}</o:text></o:body></o:document-content>`),
    'META-INF/manifest.xml': strToU8(`<m:manifest xmlns:m="${namespace}manifest:1.0">
      <m:file-entry m:full-path="/" m:media-type="${MIME}"/>
      <m:file-entry m:full-path="content.xml" m:media-type="text/xml"/>${extraManifest}</m:manifest>`),
  });
}

function find(node: Node, type: string): Node[] {
  const found: Node[] = [];
  node.descendants(child => { if (child.type.name === type) found.push(child); });
  return found;
}

describe('ODT body interchange', () => {
  it('recovers the LibreOffice-authored fixture in pure Node and reopens its Word conversion', () => {
    expect(typeof globalThis.document).toBe('undefined');
    const source = readFileSync(fixture);
    const result = importODT(source, labSchema);
    expect(find(result.document, 'heading').map(node => node.textContent)).toEqual(['Sampling protocol', 'Observations']);
    const leaves = find(result.document, 'text');
    expect(leaves.find(node => node.text === 'upstream station')?.marks.map(mark => mark.type.name)).toContain('strong');
    expect(leaves.find(node => node.text === 'rising discharge')?.marks.map(mark => mark.type.name)).toContain('em');
    expect(leaves.find(node => node.text === '2')?.marks.map(mark => mark.type.name)).toContain('superscript');
    expect(find(result.document, 'ordered_list')[0]?.attrs.start).toBe(3);
    expect(find(result.document, 'table_header')[0]?.attrs.colspan).toBe(2);
    expect(find(result.document, 'table')[0]?.attrs.preferredWidth).toEqual({ unit: 'pt', value: 139.5 });
    expect(find(result.document, 'table')[0]?.attrs.layout).toBe('fixed');
    const [image] = labImages(result.document);
    expect(image?.alt).toBe('Discharge rose over five readings');
    const bytes = unzipSync(source);
    const picture = Object.keys(bytes).find(name => name.startsWith('Pictures/') && name.endsWith('.png'))!;
    expect(Buffer.from(image!.source.split(',')[1]!, 'base64')).toEqual(Buffer.from(bytes[picture]!));
    const word = importLab(exportLab(result.document, 'docx').bytes, 'docx').document;
    expect(word.textContent).toContain('The readings are ready for review.');
    expect(find(word, 'ordered_list')[0]?.attrs.start).toBe(3);
    expect(find(word, 'table_header')[0]?.attrs.colspan).toBe(2);
    expect(find(word, 'table')[0]?.attrs.preferredWidth).toMatchObject({ unit: 'pt', value: 139.5 });
    expect(find(word, 'text').find(node => node.text === '2')?.marks.map(mark => mark.type.name)).toContain('superscript');
    expect(labImages(word)[0]?.alt).toBe(image?.alt);
  });

  it('reads namespace-qualified text and refuses encrypted, unsafe and oversized ODT content', () => {
    const result = importODT(testODT('<t:p>A<t:s t:c="2"/>B<t:line-break/>C</t:p><t:p><g:frame><g:image x:href="https://example.invalid/no.png"/></g:frame></t:p>'), labSchema);
    expect(result.document.textContent).toContain('A  B');
    expect(find(result.document, 'hard_break')).toHaveLength(1);
    expect(labImages(result.document)).toHaveLength(0);
    expect(result.issues.map(issue => issue.code)).toContain('odt-media-omitted');
    expect(() => importODT(testODT('<t:p>Text</t:p>', '<m:file-entry m:full-path="styles.xml"><m:encryption-data/></m:file-entry>'), labSchema)).toThrow('Encrypted ODT');
    expect(() => importODT(testODT('<t:p>A<t:s t:c="4294967295"/>B</t:p>'), labSchema)).toThrow('repetition');
    const { mimetype, ...parts } = unzipSync(testODT('<t:p>Text</t:p>'));
    expect(() => importODT(zipSync({ mimetype: [mimetype!, { level: 0 }], ...parts, '../outside.xml': strToU8('unsafe') }), labSchema)).toThrow('archive path');
  });
});
