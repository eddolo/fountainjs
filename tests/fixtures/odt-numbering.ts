import { strToU8, zipSync } from 'fflate';

const mime = 'application/vnd.oasis.opendocument.text';
const ns = 'urn:oasis:names:tc:opendocument:xmlns:';
const paragraph = (text: string) => `<text:p>${text}</text:p>`;
const item = (text: string, start?: number) => `<text:list-item${start === undefined ? '' : ` text:start-value="${start}"`}>${paragraph(text)}</text:list-item>`;
const list = (attributes: string, content: string) => `<text:list text:style-name="Steps" ${attributes}>${content}</text:list>`;

const numberingBody = [
  list('xml:id="preparation"', '<text:list-header>' + paragraph('Sampling checklist') + '</text:list-header>'
    + item('Check the meter.') + item('Record the temperature.')),
  paragraph('After equipment preparation.'),
  list('xml:id="sampling" text:continue-numbering="true"', item('Rinse the bottle.') + item('Collect the sample.')),
  paragraph('Independent equipment note.'),
  list('', item('Label the spare bottle.')),
  paragraph('Resume sampling.'),
  list('xml:id="storage" text:continue-list="sampling"', item('Seal the bottle.') + item('Store the sample.', 12) + item('Record the time.')),
  paragraph('Before leaving the site.'),
  list('text:continue-list="storage"', item('Clean the work area.')),
].join('');

export function makeWriterNumberingODT(body = numberingBody): Uint8Array {
  return zipSync({
    mimetype: [strToU8(mime), { level: 0 }],
    'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="${ns}office:1.0" xmlns:text="${ns}text:1.0" xmlns:style="${ns}style:1.0"
    xmlns:table="${ns}table:1.0" office:version="1.3">
  <office:automatic-styles><text:list-style style:name="Steps">
    <text:list-level-style-number text:level="1" text:start-value="3" style:num-format="1" style:num-suffix=".">
      <style:list-level-properties text:space-before="0in" text:min-label-width="0.25in"/>
    </text:list-level-style-number>
    <text:list-level-style-number text:level="2" text:start-value="1" style:num-format="1" style:num-suffix=".">
      <style:list-level-properties text:space-before="0.25in" text:min-label-width="0.25in"/>
    </text:list-level-style-number>
  </text:list-style></office:automatic-styles>
  <office:body><office:text>${body}</office:text></office:body>
</office:document-content>`),
    'META-INF/manifest.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="${ns}manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="${mime}" manifest:version="1.3"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`),
  });
}
