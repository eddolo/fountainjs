// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { labImages, labSchema, detectLabFormat, exportLab, importLab } from '../examples/react-app/src/conversion-lab';
import { importEPUB } from 'fountainjs-editor/epub';
import { chartAlt, firstChapter, imagePath, makeEPUB, secondChapter } from './fixtures/epub-fixture';

describe('reflowable EPUB import', () => {
  it('reads a complete book in spine order in pure Node and preserves packaged image bytes', () => {
    expect(typeof globalThis.document).toBe('undefined');
    const input = makeEPUB();
    const result = importEPUB(input, labSchema);
    expect(result.metadata).toEqual({ title: 'Creek discharge field report', language: 'en' });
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
