// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { labImages, labSchema, detectLabFormat, exportLab, importLab } from '../examples/react-app/src/conversion-lab';
import { exportEPUB, importEPUB } from 'fountainjs-editor/epub';
import { chartAlt, firstChapter, imagePath, makeEPUB, nativeMath, secondChapter } from './fixtures/epub-fixture';

describe('reflowable EPUB import', () => {
  it('reads a complete book in spine order in pure Node and preserves packaged image bytes', () => {
    expect(typeof globalThis.document).toBe('undefined');
    const input = makeEPUB();
    const result = importEPUB(input, labSchema);
    expect(result.metadata).toEqual({ title: 'Creek discharge field report', language: 'en', identifier: 'urn:uuid:287bd87d-bee3-4d7f-9766-f91728d73cca' });
    expect(result.chapters).toEqual([firstChapter, secondChapter]);
    expect(result.document.child(0).textContent).toBe('Creek discharge observations');
    expect(result.document.textContent.indexOf('Creek discharge observations'))
      .toBeLessThan(result.document.textContent.indexOf('Sampling method'));
    expect(result.document.textContent).toContain('Read the sampling method or see the USGS reference.');
    const [image] = labImages(result.document);
    expect(image?.alt).toBe(chartAlt);
    expect(Buffer.from(image!.source.split(',')[1]!, 'base64')).toEqual(Buffer.from(unzipSync(input)[imagePath]!));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'epub-package-link-omitted', sourcePart: firstChapter }));
    expect(detectLabFormat('field-report.EPUB')).toBe('epub');
    const html = exportLab(result.document, 'html').bytes;
    const reopened = importLab(html, 'html').document;
    expect(reopened.textContent).toBe(result.document.textContent);
    expect(labImages(reopened)).toEqual([image]);
    expect(new TextDecoder().decode(html)).toContain('href="https://www.usgs.gov/"');
    expect(new TextDecoder().decode(html)).not.toContain('method.xhtml');
  });

  it('keeps alternate text and reports missing, remote and mismatched resources without executing them', () => {
    const result = importEPUB(makeEPUB({
      firstImage: new TextEncoder().encode('<svg/>'),
      extraMarkup: '<p><img src="https://example.invalid/image.png" alt="Remote image description"/>'
        + '<img src="../Images/missing.png" alt="Missing image description"/></p>'
        + '<p>Formula: <math xmlns="http://www.w3.org/1998/Math/MathML"><mphantom><mi>v</mi></mphantom><mo>=</mo><mn>4</mn></math></p>'
        + '<pre>Raw   spacing\n  remains.</pre>'
        + '<script>alert(document.domain)</script><p onclick="alert(1)">Text stays.</p>',
    }), labSchema);
    expect(labImages(result.document)).toEqual([]);
    expect(result.document.textContent).toContain(chartAlt);
    expect(result.document.textContent).toContain('Remote image description');
    expect(result.document.textContent).toContain('Missing image description');
    expect(result.document.textContent).toContain('Text stays.');
    expect(result.document.textContent).toContain('Formula: v = 4');
    expect(result.document.textContent).toContain('Raw   spacing\n  remains.');
    expect(result.document.textContent).not.toContain('alert');
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining([
      'epub-image-omitted', 'epub-resource-omitted', 'epub-event-handler-omitted', 'epub-math-omitted',
    ]));
  });

  it('rejects bad containers, unsafe paths, encrypted resources and fixed layouts', () => {
    expect(() => importEPUB(makeEPUB({ mime: 'application/zip' }), labSchema)).toThrow(/mimetype/);
    expect(() => importEPUB(makeEPUB({ encrypted: true }), labSchema)).toThrow(/Encrypted/);
    expect(() => importEPUB(makeEPUB({ layout: '<meta property="rendition:layout"> pre-paginated </meta>' }), labSchema)).toThrow(/Fixed-layout/);
    const { mimetype, ...parts } = unzipSync(makeEPUB());
    const invalid = zipSync({ mimetype: [mimetype!, { level: 0 }], ...parts, '../outside.txt': new Uint8Array([65]) });
    expect(() => importEPUB(invalid, labSchema)).toThrow(/unsafe or duplicate archive path/);
    expect(() => importEPUB(new Uint8Array(8_388_609), labSchema)).toThrow(/8 MiB archive limit/);
  });
});

describe('reflowable EPUB export', () => {
  it('imports native MathML and keeps inline, block, and exact annotated TeX through EPUB and back', () => {
    const annotatedSource = String.raw` \frac{z}{8} `;
    const annotated = `<math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mfrac><mi>z</mi><mn>8</mn></mfrac><annotation encoding="application/x-tex">${annotatedSource}</annotation></semantics></math>`;
    const imported = importEPUB(makeEPUB({ extraMarkup: nativeMath + `<p>Threshold ${annotated} is fixed.</p>` }), labSchema);
    const formulas = (doc: typeof imported.document) => {
      const result: { kind: string; latex: unknown; label: unknown; expression: unknown }[] = [];
      doc.descendants(node => {
        if (node.type.name === 'math_block' || node.type.name === 'inline_math') result.push({ kind: node.type.name,
          latex: node.attrs.latex, label: node.attrs.ariaLabel, expression: node.attrs.expression });
      });
      return result;
    };
    expect(formulas(imported.document)).toMatchObject([
      { kind: 'inline_math', latex: String.raw`\sqrt{n}`, expression: { type: 'radical' } },
      { kind: 'math_block', latex: String.raw`\frac{{d}^{2}}{2}`, label: 'Normalized depth formula',
        expression: { type: 'fraction', numerator: { type: 'script' } } },
      { kind: 'inline_math', latex: annotatedSource, expression: { type: 'fraction' } },
    ]);
    const exported = exportEPUB(imported.document, imported.metadata);
    const parts = unzipSync(exported.bytes);
    expect(strFromU8(parts['EPUB/package.opf']!)).toContain('properties="mathml"');
    expect(strFromU8(parts['EPUB/book.xhtml']!)).toContain('<mfrac><msup><mi>d</mi><mn>2</mn></msup><mn>2</mn></mfrac>');
    expect(formulas(importEPUB(exported.bytes, labSchema).document)).toEqual(formulas(imported.document));
    expect(exported.issues.map(issue => issue.code)).not.toContain('epub-math-as-source');
  });

  it('retains usable source and reports unsupported presentation and host compiler failures', () => {
    const book = makeEPUB({ extraMarkup: '<p><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><menclose><mi>x</mi></menclose>'
      + '<annotation encoding="application/x-tex">x</annotation></semantics></math></p>' });
    const imported = importEPUB(book, labSchema);
    expect(imported.issues.map(issue => issue.code)).toContain('epub-math-presentation-omitted');
    const output = exportEPUB(imported.document, { ...imported.metadata, resolveMath() { throw new Error('Unsupported'); } });
    expect(output.issues.map(issue => issue.code)).toContain('epub-math-as-source');
    expect(strFromU8(unzipSync(output.bytes)['EPUB/book.xhtml']!)).toContain('<code>x</code>');
  });

  it('keeps structured limits and rectangular matrices in the native reading copy', () => {
    const book = makeEPUB({ extraMarkup: '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mrow>'
      + '<munder><mi mathvariant="normal">lim</mi><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></munder>'
      + '<mtable><mtr><mtd><mn>1</mn></mtd><mtd><mi>x</mi></mtd></mtr>'
      + '<mtr><mtd><mn>0</mn></mtd><mtd><mn>1</mn></mtd></mtr></mtable></mrow></math>' });
    const imported = importEPUB(book, labSchema);
    const equation = imported.document.content.find(node => node.type.name === 'math_block');
    expect(equation?.attrs.expression).toMatchObject({ type: 'row', content: [
      { type: 'limit', position: 'lower' },
      { type: 'matrix', rows: [[{ value: '1' }, { value: 'x' }], [{ value: '0' }, { value: '1' }]] },
    ] });
    const result = exportEPUB(imported.document, imported.metadata);
    const xhtml = strFromU8(unzipSync(result.bytes)['EPUB/book.xhtml']!);
    expect(xhtml).toContain('<munder><mi mathvariant="normal">lim</mi>');
    expect(xhtml).toContain('<mtable><mtr><mtd><mn>1</mn></mtd><mtd><mi>x</mi></mtd>');
  });

  it('writes a package with metadata, a linked table of contents and original raster bytes', () => {
    const source = makeEPUB();
    const imported = importLab(source, 'epub');
    const result = exportLab(imported.document, 'epub', undefined, undefined, {
      epubMetadata: { ...imported.epubMetadata, modified: new Date('2026-11-29T23:55:00.000Z') },
    });
    expect(result.mime).toBe('application/epub+zip');
    const opened = importEPUB(result.bytes, labSchema);
    expect(opened.metadata).toEqual(imported.epubMetadata);
    expect(opened.document.textContent).toBe(imported.document.textContent);
    const parts = unzipSync(result.bytes);
    expect(parts['EPUB/images/image-1.png']).toEqual(unzipSync(source)[imagePath]);
    expect(strFromU8(parts['EPUB/package.opf']!)).toContain('2026-11-29T23:55:00Z');
    expect(strFromU8(parts['EPUB/nav.xhtml']!)).toContain('<a href="book.xhtml#heading-2">Sampling method</a>');
    expect(strFromU8(parts['EPUB/book.xhtml']!)).toContain('<h2 id="heading-2">Sampling method</h2>');
  });

  it('keeps reader content and records omissions without external resources or active form controls', () => {
    const { document } = importLab(new TextEncoder().encode(
      '<h1>Résumé &amp; methods</h1><p><img src="https://example.invalid/chart.png" alt="Quarterly chart">'
      + '<a href="/account">Account link</a><br>Check the conditions.</p>'
      + '<pre><code>x &lt; 2\n  return x;</code></pre><ul data-type="task-list"><li data-type="task-item" data-checked="true">'
      + '<input type="checkbox" checked disabled><p>Reviewed</p></li></ul>',
    ), 'html');
    const result = exportEPUB(document, { language: 'fr', identifier: 'urn:example:resume' });
    const parts = unzipSync(result.bytes);
    const body = strFromU8(parts['EPUB/book.xhtml']!);
    const includes = ['Résumé &amp; methods', 'Quarterly chart', 'Account link', '<br/>', 'x &lt; 2\n  return x;', '<input ', 'disabled=""'];
    for (const text of includes) expect(body).toContain(text);
    expect(body).not.toMatch(/https:\/\/example\.invalid|href="\/account"/);
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['epub-image-omitted', 'epub-link-omitted']));
    expect(importEPUB(result.bytes, labSchema).document.textContent).toContain('Quarterly chart');
  });
});
