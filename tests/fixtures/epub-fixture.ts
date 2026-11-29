import { crc32, deflateSync } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';

export const chartAlt = 'Five bars showing rising creek discharge';
export const imagePath = 'OEBPS/Images/discharge chart.png';
export const firstChapter = 'OEBPS/Text/observations.xhtml';
export const secondChapter = 'OEBPS/Text/method.xhtml';
export const nativeMath = `<p>Normalize the samples by <math xmlns="http://www.w3.org/1998/Math/MathML"><msqrt><mi>n</mi></msqrt></math> before averaging.</p>
  <p><math xmlns="http://www.w3.org/1998/Math/MathML" display="block" alttext="Normalized depth formula">
    <mfrac><msup><mi>d</mi><mn>2</mn></msup><mn>2</mn></mfrac>
  </math></p>`;

function pngChunk(name: string, bytes: Uint8Array): Buffer {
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
