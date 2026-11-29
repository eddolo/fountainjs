// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { labImages, labSchema, detectLabFormat, exportLab, importLab } from '../examples/react-app/src/conversion-lab';
import { exportEPUB, importEPUB } from 'fountainjs-editor/epub';
import { chartAlt, firstChapter, imagePath, makeEPUB, secondChapter } from './fixtures/epub-fixture';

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
        + '<p>Formula: <math xmlns="http://www.w3.org/1998/Math/MathML"><mi>v</mi><mo>=</mo><mn>4</mn></math></p>'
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
