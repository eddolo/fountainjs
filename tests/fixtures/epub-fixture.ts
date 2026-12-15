import { crc32, deflateSync } from 'node:zlib';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export const chartAlt = 'Five bars showing rising creek discharge';
export const imagePath = 'OEBPS/Images/discharge chart.png';
export const firstChapter = 'OEBPS/Text/observations.xhtml';
export const secondChapter = 'OEBPS/Text/method.xhtml';
export const nativeMath = `<p>Normalize the samples by <math xmlns="http://www.w3.org/1998/Math/MathML"><msqrt><mi>n</mi></msqrt></math> before averaging.</p>
  <p><math xmlns="http://www.w3.org/1998/Math/MathML" display="block" alttext="Normalized depth formula">
    <mfrac><msup><mi>d</mi><mn>2</mn></msup><mn>2</mn></mfrac>
  </math></p>`;

export const nativeNotes = `<section xmlns:ops="http://www.idpf.org/2007/ops">
  <p>The east station uses a second sensor.<sup><a id="east-marker" ops:type="noteref" href="observations.xhtml#east%2Dnote">7</a></sup></p>
  <p>The same sensor is checked twice. <a ops:type="noteref" href="#east-note">[7]</a></p>
  <aside ops:type="footnote" id="east-note"><p><a ops:type="noteref" href="#east-marker">7.</a> The sensor was calibrated on Monday.</p></aside>
  <p><a href="#east-note">Calibration details</a></p>
  <p>Custom symbol <a id="symbol-marker" ops:type="noteref" role="doc-noteref" href="#symbol-note">†</a></p>
  <aside ops:type="footnote" role="doc-footnote" id="symbol-note"><p><a role="doc-backlink" href="#symbol-marker">†</a> Manual annotation.</p></aside>
</section>`;

export const crossChapterNotes = {
  extraMarkup: `<p>The calibration readings are annotated.<sup id="first-note-marker"><a
    epub:type="noteref" href="./method.xhtml#cross%2Dnote">9</a></sup></p>
    <p>Compare the second set. <a id="second-note-marker" role="doc-noteref" href="method.xhtml#cross-note">[9]</a></p>`,
  extraMethodMarkup: `<aside role="doc-footnote" id="cross-note">
    <p><a role="doc-backlink" href="observations.xhtml#first-note-marker">Return to the first reading</a></p>
    <p>The reference gauge was checked before recording.</p>
    <p>See the <a href="observations.xhtml#first-note-marker">original reading</a> for context.</p>
    <p><a epub:type="backlink" href="./observations.xhtml#second-note-marker">Return to the second reading</a></p>
  </aside>`,
};

export function pngChunk(name: string, bytes: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  const content = Buffer.concat([Buffer.from(name), bytes]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(content));
  return Buffer.concat([length, content, checksum]);
}

function makeDischargeChart(): Buffer {
  const width = 320, height = 120;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);
  const row = 1 + width * 3;
  const pixels = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const bar = Math.floor((x - 36) / 51);
      const inBar = bar >= 0 && bar < 5 && (x - 36) % 51 < 32 && y < 102
        && y >= 102 - [22, 40, 35, 65, 82][bar]!;
      const axis = (x === 28 && y >= 12 && y <= 102) || (y === 102 && x >= 28 && x < 301);
      const grid = x > 28 && x < 301 && [22, 42, 62, 82].includes(y);
      pixels.set(inBar ? [48, 111, 107] : axis ? [64, 81, 93] : grid ? [216, 228, 232] : [246, 250, 251],
        y * row + 1 + x * 3);
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)), pngChunk('IEND', new Uint8Array())]);
}

export const chapterSource = {
  [firstChapter]: `<h1>Creek discharge observations</h1>
    <p>Five readings show <strong>rising discharge</strong> after the rain.</p>
    <figure><img src="../Images/discharge%20chart.png" alt="${chartAlt}" width="320" height="120"/>
    <figcaption>Creek discharge across five readings.</figcaption></figure>
    <p>Read the <a href="method.xhtml#procedure">sampling method</a> or see the
    <a href="https://www.usgs.gov/">USGS reference</a>.</p>`,
  [secondChapter]: `<h2 id="procedure">Sampling method</h2>
    <ol><li>Record the water depth.</li><li>Check the upstream gauge.</li></ol>
    <p>The readings are ready for review.</p>`,
};

export function makeEPUB({
  layout = '', extraMarkup = '', extraMethodMarkup = '', encrypted = false, firstImage = makeDischargeChart(),
  contents = '<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="Text/observations.xhtml">Observations</a></li><li><a href="Text/method.xhtml">Sampling method</a></li></ol></nav>',
  mime = 'application/epub+zip',
}: { layout?: string; extraMarkup?: string; extraMethodMarkup?: string; encrypted?: boolean; firstImage?: Uint8Array; contents?: string; mime?: string } = {}): Uint8Array {
  const xhtml = (title: string, body: string) => strToU8(`<?xml version="1.0" encoding="UTF-8"?>
    <!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
    <head><title>${title}</title></head><body>${body}</body></html>`);
  return zipSync({
    mimetype: [strToU8(mime), { level: 0 }],
    'META-INF/container.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
      <container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">
        <rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles>
      </container>`),
    'OEBPS/book.opf': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
      <package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:identifier id="book-id">urn:uuid:287bd87d-bee3-4d7f-9766-f91728d73cca</dc:identifier>
          <dc:title>Creek discharge field report</dc:title><dc:language>en</dc:language>
          <meta property="dcterms:modified">2026-11-29T00:00:00Z</meta>${layout}
        </metadata>
        <manifest>
          <item id="method" href="Text/method.xhtml" media-type="application/xhtml+xml"/>
          <item id="observations" href="Text/observations.xhtml" media-type="application/xhtml+xml"${extraMarkup.includes('<math') ? ' properties="mathml"' : ''}/>
          <item id="chart" href="Images/discharge%20chart.png" media-type="image/png"/>
          <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
        </manifest>
        <spine><itemref idref="observations"/><itemref idref="method"/></spine>
      </package>`),
    [firstChapter]: xhtml('Observations', chapterSource[firstChapter] + extraMarkup),
    [secondChapter]: xhtml('Method', chapterSource[secondChapter] + extraMethodMarkup),
    [imagePath]: firstImage,
    'OEBPS/nav.xhtml': xhtml('Contents', contents),
    ...(encrypted ? { 'META-INF/encryption.xml': strToU8('<encryption/>') } : {}),
  });
}

export function makeScopedStyleEPUB() {
  const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup: `
    <section id="opening">
      <blockquote class="epigraph">
        <p class="line" style="text-align:right">The river leaves a record.</p>
        <div class="epigraph"><p class="line">The record belongs to everyone.</p></div>
      </blockquote>
      <p class="line" style="text-align:justify">Here the field notes begin.</p>
    </section>
    <p class="line">Ordinary text outside the opening.</p>` }));
  files['OEBPS/book.opf'] = strToU8(strFromU8(files['OEBPS/book.opf']!).replace('</manifest>',
    '<item id="opening-style" href="opening.css" media-type="text/css"/></manifest>'));
  files['OEBPS/opening.css'] = strToU8(`
    html body .line { text-align:left; }
    #opening > .epigraph p { text-align:center !important; font-style:italic; }
    .epigraph > p { margin-left:18pt; }
    .epigraph > div > p { margin-left:0; }
    #opening > blockquote > p { margin-left:22pt; }
    #opening > blockquote > p { margin-left:24pt; }
    #opening .line { text-align:center; }
    #opening + p.line { text-align:right; }
  `);
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>', '<link rel="stylesheet" href="../opening.css"/></head>'));
  return zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
}

export function makeInheritedTypographyEPUB() {
  const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup: `
    <blockquote class="reading" style="margin-left:28pt">
      <p>The river leaves a record.</p>
      <div><p style="line-height:inherit">The record belongs to everyone.</p></div>
      <p style="line-height:normal;text-indent:0">Only this line resets the spacing.</p>
    </blockquote>
    <p>Here the field notes begin.</p>` }));
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!)
    .replace('<html ', '<html style="line-height:22pt" ')
    .replace('<body>', '<body style="text-indent:15pt">')
    .replace('</head>', '<style>.reading{line-height:1.25;text-align:center}</style></head>'));
  return zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
}

export const legacyContentsPath = 'OEBPS/Navigation/index.ncx';
export const legacyNCXSource = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ncx PUBLIC "-//NISO//DTD ncx 2005-1//EN" "http://www.daisy.org/z3986/2005/ncx-2005-1.dtd">
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="urn:uuid:287bd87d-bee3-4d7f-9766-f91728d73cca"/>
  <meta name="dtb:depth" content="2"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
  <docTitle><text>Creek discharge field report</text></docTitle>
  <navMap>
    <navPoint id="observations" playOrder="1"><navLabel><text>Field observations</text></navLabel>
      <content src="../Text/observations.xhtml#observations"/>
      <navPoint id="readings" playOrder="2"><navLabel><text>Readings &amp; trend</text></navLabel>
        <content src="../Text/observations.xhtml#readings"/></navPoint>
    </navPoint>
    <navPoint id="method" playOrder="3"><navLabel><text>Field procedure</text></navLabel>
      <content src="../Text/method.xhtml#pr%6Fcedure"/></navPoint>
  </navMap>
</ncx>`;

export function makeLegacyEPUB({ ncx = legacyNCXSource, modern = false, contents }: { ncx?: string; modern?: boolean; contents?: string } = {}) {
  const { mimetype, ...files } = unzipSync(makeEPUB({ contents, extraMarkup: '<h2 id="readings">Readings and trend</h2><p>Review these readings.</p>' }));
  let opf = strFromU8(files['OEBPS/book.opf']!)
    .replace('</manifest>', '<item id="legacy-contents" href="Navigation/index.ncx" media-type="application/x-dtbncx+xml"/></manifest>')
    .replace('<spine>', '<spine toc="legacy-contents">')
    .replace('</metadata>', '<dc:creator>Field team</dc:creator></metadata>');
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('<h1>', '<h1 id="observations">'));
  if (!modern) {
    delete files['OEBPS/nav.xhtml'];
    opf = opf.replace('version="3.0"', 'version="2.0"').replace(/<item id="nav"[^>]+\/>/u, '')
      .replace(/<meta property="dcterms:modified">[^<]*<\/meta>/u, '');
    for (const path of [firstChapter, secondChapter]) {
      files[path] = strToU8(strFromU8(files[path]!).replace('<!DOCTYPE html>',
        '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">')
        .replace(/<figure>([\s\S]*?)<figcaption>([^<]*)<\/figcaption><\/figure>/u, '<p>$1</p><p>$2</p>'));
    }
  }
  files['OEBPS/book.opf'] = strToU8(opf);
  files[legacyContentsPath] = strToU8(ncx);
  return zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
}

export const pairedContents = '<nav epub:type="toc"><h1>Contents</h1><ol>' +
  '<li><a href="Text/observations.xhtml#observations">Field observations</a><ol>' +
  '<li><a href="Text/observations.xhtml#readings"><em>Readings &amp; trend</em></a></li></ol></li>' +
  '<li><a href="Text/method.xhtml#procedure">Field procedure</a></li></ol></nav>';
